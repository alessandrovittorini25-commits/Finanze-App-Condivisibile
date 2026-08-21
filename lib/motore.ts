import { registraSicuri, sincronizzaBanche, sincronizzaTelegram } from "./actions";
import { mandaAvvisi } from "./avvisi";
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

export function avviaMotore() {
  // `register()` di Next può essere chiamata più di una volta nello stesso
  // processo (ricariche in sviluppo): due motori accesi farebbero il doppio
  // delle chiamate alle banche, che sono contate.
  if (acceso) return;
  acceso = true;

  console.log("[motore] acceso: primo giro fra 20 secondi, poi ogni 5 minuti");
  programma(PRIMA_ATTESA);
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

  // Telegram consegna ogni messaggio **una volta sola**: se non lo si legge,
  // si perde. È la prima cosa da fare, e la più economica.
  const telegram = await sincronizzaTelegram().catch(() => 0);

  // Ha dentro il suo freno: non richiama davvero le banche prima di sei ore.
  const banche = await sincronizzaBanche().catch(() => null);

  // Solo dopo aver scaricato: si registrano i movimenti su cui non c'è
  // niente da decidere, e restano in attesa quelli che vuoi vedere tu.
  const auto = await registraSicuri().catch(() => null);

  const avvisi = await mandaAvvisi().catch(() => 0);

  const fatto = [
    telegram ? `telegram +${telegram}` : "",
    banche?.nuovi ? `banca +${banche.nuovi}` : "",
    banche?.abbinati ? `abbinati ${banche.abbinati}` : "",
    banche?.corretti?.length ? `corretti ${banche.corretti.length}` : "",
    auto?.registrati ? `registrati ${auto.registrati}` : "",
    auto?.restano ? `in attesa ${auto.restano}` : "",
    avvisi ? `avvisi ${avvisi}` : "",
  ].filter(Boolean);

  // Un giro in cui non è successo niente non merita una riga di log: il file
  // si riempirebbe di «niente da fare» e nasconderebbe quello che conta. Il
  // primo dopo un riavvio però si scrive comunque, altrimenti non c'è modo di
  // distinguere «ha girato e non c'era nulla» da «non è mai partito».
  if (fatto.length > 0) console.log(`[motore] ${fatto.join(" · ")}`);
  else if (!primoGiroFatto) console.log("[motore] primo giro fatto, niente da fare");

  primoGiroFatto = true;
}
