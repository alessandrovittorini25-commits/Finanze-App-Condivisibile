import { registraSicuri, sincronizzaBanche, sincronizzaTelegram } from "./actions";
import { mandaAvvisi } from "./avvisi";
import { compattaRegistro } from "./db";
import { todayIso } from "./money";
import { collegaRimborsiAutomatici } from "./collega-rimborsi";
import { importaDaKraken } from "./kraken";
import { getPortfolio } from "./portfolio";
import { getLiquidityCents, recordSnapshot } from "./queries";
import { type StatoAscolto, pausaDopo } from "./ascolto";
import { applicaRicorrenze } from "./ricorrenze";

/**
 * Il motore di sottofondo: quello che fa andare avanti l'app **anche quando
 * non la stai guardando**.
 *
 * Prima, ogni cosa partiva dall'apertura di una pagina: le spese scritte al bot
 * entravano solo aprendo *Movimenti*, la banca si controllava solo aprendo
 * l'app. A Mac acceso e app chiusa non succedeva niente, e i movimenti li
 * trovavi solo perché eri andato a cercarli.
 *
 * Adesso gira qui dentro, nello stesso processo del server che launchd tiene
 * già in piedi: nessun servizio nuovo da installare, nessuna porta in più
 * aperta, e quando spegni il Mac si ferma tutto insieme.
 */

/** Quanto si aspetta prima del primo giro: il server deve finire di alzarsi. */
const PRIMA_ATTESA = 20_000;

/** Ogni quanto si ripassa. Le singole operazioni hanno i loro freni. */
const INTERVALLO = 5 * 60_000;

let acceso = false;
let primoGiroFatto = false;
let compattatoIl = "";

/**
 * Quanti movimenti aspettavano una conferma al giro precedente.
 *
 * «In attesa 2» era vero a ogni passata, quindi finiva nel log ogni cinque
 * minuti: in due settimane oltre mille righe identiche, 137 KB di file dove un
 * errore vero non si trovava più. Un numero che non cambia non è una notizia.
 */
let inAttesaPrima = -1;

/**
 * Quando si è fatta l'ultima foto del patrimonio. La scattava solo il
 * Riepilogo, quando lo aprivi: i giorni in cui non apri l'app restavano buchi
 * nel grafico del guadagno — cinque, nei primi tre mesi. Ora la scatta anche il
 * motore, una volta l'ora; l'ultima del giorno vince.
 */
let fotoAlle = 0;
const OGNI_QUANTO_LA_FOTO = 60 * 60_000;

/**
 * Quanto resta in ascolto su Telegram a ogni passata.
 *
 * Venticinque secondi: la richiesta si chiude nell'istante in cui arriva un
 * messaggio, quindi i comandi hanno risposta **subito** invece di aspettare
 * il giro del motore. A vuoto costa due richieste al minuto, meno di quanto
 * costerebbe chiedere di continuo.
 */
const ASCOLTO_TELEGRAM = 25;

export function avviaMotore() {
  // `register()` di Next può essere chiamata più di una volta nello stesso
  // processo (ricariche in sviluppo): due motori accesi farebbero il doppio
  // delle chiamate alle banche, che sono contate.
  if (acceso) return;
  acceso = true;

  console.log("[motore] acceso: primo giro fra 20 secondi, poi ogni 5 minuti");
  programma(PRIMA_ATTESA);
  ascoltaTelegram();
}

/**
 * Il filo che resta in ascolto del bot, separato dal giro del motore.
 *
 * Il motore passa ogni cinque minuti, che va benissimo per le banche ma non
 * per un comando appena scritto: `/apri` con cinque minuti di attesa è
 * indistinguibile da un bot rotto. Questo invece torna appena arriva qualcosa.
 */
async function ascoltaTelegram() {
  for (;;) {
    const inizio = Date.now();
    let stato: StatoAscolto = "errore";
    try {
      const esito = await sincronizzaTelegram(ASCOLTO_TELEGRAM);
      stato = esito.stato;
      if (esito.nuovi > 0) console.log(`[motore] telegram +${esito.nuovi}`);
    } catch (e) {
      console.error("[motore] ascolto telegram:", e instanceof Error ? e.message : e);
    }
    // Sempre una pausa vera, anche di zero: è un `setTimeout`, quindi lascia
    // passare tutto il resto — pagine, banca, Kraken — prima del giro dopo.
    // Senza, un giro che torna subito non mollava mai la presa.
    const pausa = pausaDopo(stato, Date.now() - inizio);
    await new Promise((r) => setTimeout(r, pausa).unref?.());
  }
}

function programma(fra: number) {
  const t = setTimeout(giro, fra);
  // Un timer non deve tenere in vita il processo da solo: se il server si
  // sta spegnendo, deve poterlo fare senza aspettare il prossimo giro.
  t.unref?.();
}

async function giro() {
  try {
    await unGiro();
  } catch (e) {
    // Qualunque cosa vada storta qui dentro non deve portarsi giù il server:
    // l'app deve restare aperta e usabile anche se la banca è irraggiungibile.
    console.error("[motore] giro fallito:", e instanceof Error ? e.message : e);
  }
  programma(INTERVALLO);
}

async function unGiro() {
  // Le scadenze arrivate diventano movimenti: è solo database, non fallisce.
  applicaRicorrenze();

  // Telegram non si chiede qui: ci pensa `ascoltaTelegram`, che resta in
  // ascolto e risponde ai comandi senza far aspettare cinque minuti.

  // Ha dentro il suo freno: non richiama davvero le banche prima di sei ore.
  const banche = await sincronizzaBanche().catch(() => null);

  // Solo dopo aver scaricato: si registrano i movimenti su cui non c'è
  // niente da decidere, e restano in attesa quelli che vuoi vedere tu.
  const auto = await registraSicuri().catch(() => null);

  // Solo database, e veloce: i resi appena arrivati trovano il loro acquisto.
  let rimborsi = 0;
  try {
    rimborsi = collegaRimborsiAutomatici();
  } catch (e) {
    console.error("[motore] rimborsi:", e instanceof Error ? e.message : e);
  }

  // Ha il suo freno di mezz'ora. Se Kraken non è collegato non fa niente.
  const kraken = await importaDaKraken().catch(() => null);

  const avvisi = await mandaAvvisi().catch(() => 0);

  // Ha bisogno dei prezzi, quindi va dopo tutto il resto: se la rete è lenta,
  // banca e Kraken sono già fatti.
  if (Date.now() - fotoAlle >= OGNI_QUANTO_LA_FOTO) {
    try {
      const p = await getPortfolio();
      recordSnapshot(todayIso(), p.invested, p.marketValue, getLiquidityCents());
      fotoAlle = Date.now();
    } catch (e) {
      console.error("[motore] foto del patrimonio:", e instanceof Error ? e.message : e);
    }
  }

  // Una volta al giorno si travasa il registro di scrittura dentro il file
  // principale. Non serve al funzionamento: serve a chi si fa un backup
  // copiando `finanze.db`, che altrimenti si porterebbe via una copia a metà.
  let compattato = false;
  if (compattatoIl !== todayIso()) {
    compattato = compattaRegistro().fatto;
    if (compattato) compattatoIl = todayIso();
  }

  const fatto = [
    banche?.nuovi ? `banca +${banche.nuovi}` : "",
    banche?.abbinati ? `abbinati ${banche.abbinati}` : "",
    banche?.spezzati ? `pezzi riconosciuti ${banche.spezzati}` : "",
    banche?.giroconti ? `giroconti ${banche.giroconti}` : "",
    kraken?.importati ? `kraken +${kraken.importati}` : "",
    rimborsi ? `rimborsi collegati ${rimborsi}` : "",
    kraken?.commissioni ? `kraken commissioni di rete ${kraken.commissioni}` : "",
    kraken?.giroconti ? `depositi Kraken riconosciuti ${kraken.giroconti}` : "",
    banche?.corretti?.length ? `corretti ${banche.corretti.length}` : "",
    auto?.registrati ? `registrati ${auto.registrati}` : "",
    banche?.ritoccati?.length ? `rivisti in attesa ${banche.ritoccati.length}` : "",
    // Solo quando cambia: è il cambiamento che vale una riga di log.
    auto && auto.restano !== inAttesaPrima ? `in attesa ${auto.restano}` : "",
    avvisi ? `avvisi ${avvisi}` : "",
    compattato ? "registro compattato" : "",
  ].filter(Boolean);

  // Un giro in cui non è successo niente non merita una riga di log: il file
  // si riempirebbe di «niente da fare» e nasconderebbe quello che conta. Il
  // primo dopo un riavvio però si scrive comunque, altrimenti non c'è modo di
  // distinguere «ha girato e non c'era nulla» da «non è mai partito».
  if (fatto.length > 0) console.log(`[motore] ${fatto.join(" · ")}`);
  else if (!primoGiroFatto) console.log("[motore] primo giro fatto, niente da fare");

  if (auto) inAttesaPrima = auto.restano;
  primoGiroFatto = true;
}
