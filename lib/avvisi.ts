import { all, getSetting, one, setSetting } from "./db";
import { getSoldiFermi } from "./liquidita";
import { currentMonth, fmtCents, fmtDate, todayIso } from "./money";
import { type Permesso, permessiInScadenza } from "./scadenze";
import { getBudgets, getScostamenti } from "./queries";
import { type Detto, daRipetere } from "./promemoria";
import { dorme } from "./dormienti";
import { leggiConfig, scrivi } from "./telegram";

/**
 * Gli avvisi che il bot manda quando c'è qualcosa da guardare.
 *
 * La regola che conta è **non diventare rumore**: un bot che scrive tutti i
 * giorni la stessa cosa smette di essere letto dopo tre giorni, e allora tanto
 * vale non averlo. Quindi un avviso parte quando la situazione **cambia**; se
 * resta identica torna una volta a settimana, per non farla dimenticare.
 */

const CHIAVE = "avvisi_mandati";

type Registro = Record<string, Detto | string>;

function registro(): Registro {
  try {
    const v = JSON.parse(getSetting(CHIAVE) || "{}");
    return v && typeof v === "object" ? (v as Registro) : {};
  } catch {
    return {};
  }
}

function daDire(tipo: string, firma: string): boolean {
  return daRipetere(registro()[tipo], firma, todayIso());
}

function segna(tipo: string, firma: string) {
  const r = registro();
  r[tipo] = { firma, il: todayIso() };
  setSetting(CHIAVE, JSON.stringify(r));
}

export type Avviso = { tipo: string; firma: string; testo: string };

/** Cosa c'è da dire adesso, senza guardare se è già stato detto. */
export function avvisiDaMandare(): Avviso[] {
  const fuori: Avviso[] = [];

  /* --- movimenti che aspettano una tua decisione --- */
  const inArrivo = one<{ n: number; totale: number }>(
    "SELECT COUNT(*) AS n, COALESCE(SUM(centesimi), 0) AS totale FROM bank_inbox",
  );
  const attesa = inArrivo?.n ?? 0;
  if (attesa > 0) {
    fuori.push({
      tipo: "attesa",
      // Anche il totale, non solo quanti sono: un sospeso che la banca rivede
      // mentre aspetta — 262,44 € diventati 119,49 € — cambia la cifra senza
      // cambiare il conteggio, e quello vale un avviso.
      firma: `${attesa}·${Math.round((inArrivo?.totale ?? 0) / 100)}`,
      testo: [
        attesa === 1
          ? "C'è 1 movimento della banca che aspetta una tua conferma."
          : `Ci sono ${attesa} movimenti della banca che aspettano una tua conferma.`,
        // Il numero da solo non diceva la cosa importante: quei soldi la carta
        // li ha già persi, l'app no, quindi i totali sono più alti del vero.
        inArrivo && inArrivo.totale < 0
          ? `Finché restano lì, l'app mostra ${fmtCents(-inArrivo.totale)} più di quanti ce ne siano davvero sulle carte.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    });
  }

  /* --- la banca ha rivisto un movimento che avevi già confermato --- */
  const corretti = getSetting("banca_corretti");
  if (corretti) {
    fuori.push({
      tipo: "corretti",
      firma: corretti.slice(0, 60),
      testo: [
        "Ho corretto dei movimenti che la banca ha rivisto dopo che li avevi confermati:",
        ...corretti.split("\n").map((r) => `· ${r}`),
        "Capita con le carte: l'importo bloccato all'inizio non è quello finale.",
      ].join("\n"),
    });
  }

  /* --- conti che non tornano col saldo vero della banca --- */
  // Lo scarto spiegato dai movimenti in attesa lo racconta già l'avviso qui
  // sopra, con la cifra: ripeterlo sarebbe il rumore che questi avvisi evitano.
  // Qui resta quello che non si spiega, che è un problema di altra natura.
  const storti = getScostamenti().filter((s) => Math.abs(s.nonSpiegato) >= 1);
  if (storti.length > 0) {
    const righe = storti.map((s) => {
      const base = `· ${s.conto}: l'app dice ${fmtCents(s.calcolato)}, la banca ${fmtCents(s.vero)}`;
      // Senza questo pezzo l'avviso dava la colpa a un movimento mancante
      // mentre i movimenti erano in elenco ad aspettare un tocco.
      return s.inAttesa === 0
        ? `${base} — ${fmtCents(s.nonSpiegato, { sign: true })} senza spiegazione`
        : `${base} — di cui ${fmtCents(s.inAttesa, { sign: true })} in attesa di conferma, ` +
          `restano ${fmtCents(s.nonSpiegato, { sign: true })} senza spiegazione`;
    });
    fuori.push({
      tipo: "quadratura",
      // A scaglioni da 10 €, non al centesimo: uno scarto che si sposta di
      // qualche euro è lo stesso problema di ieri, non una notizia nuova.
      firma: storti.map((s) => `${s.conto}:${Math.round(s.nonSpiegato / 1_000)}`).join("|"),
      // riga sotto: il testo spiega che la parte in attesa è già contata
      testo: [
        storti.length === 1 ? "Un conto non quadra:" : `${storti.length} conti non quadrano:`,
        ...righe,
        "Spesso è la banca che ha già scalato il pagamento dal saldo ma non l'ha ancora pubblicato. Se sai qual è, scrivilo nell'app: quando arriverà lo riconosco e non lo conto due volte.",
      ].join("\n"),
    });
  }

  /* --- il permesso di leggere una banca sta per scadere --- */
  // Scaduto quello, l'app smette di vedere i movimenti di quel conto: meglio
  // saperlo prima, quando rinnovarlo è un minuto.
  const scadenze = permessiInScadenza(
    all<Permesso>(
      `SELECT bl.banca AS banca, bl.valido_fino AS validoFino
         FROM bank_links bl
        WHERE EXISTS (SELECT 1 FROM bank_accounts ba WHERE ba.link_id = bl.id AND ba.account_id IS NOT NULL)`,
    ),
    todayIso(),
  );
  if (scadenze.length > 0) {
    fuori.push({
      tipo: "permessi",
      // Scaduto o no cambia la firma: «scade fra poco» e «è scaduto» sono due
      // notizie diverse, e la seconda va detta anche se la prima è partita ieri.
      firma: scadenze.map((s) => `${s.banca}:${s.validoFino}:${s.giorni < 0 ? "x" : "s"}`).join("|"),
      testo: [
        "Il permesso di leggere i conti sta per scadere:",
        ...scadenze.map((s) =>
          s.giorni < 0
            ? `· ${s.banca}: scaduto il ${fmtDate(s.validoFino, true)}, i movimenti non arrivano più`
            : s.giorni === 0
              ? `· ${s.banca}: scade oggi`
              : `· ${s.banca}: scade il ${fmtDate(s.validoFino, true)}, fra ${s.giorni} ${s.giorni === 1 ? "giorno" : "giorni"}`,
        ),
        "Per rinnovarlo: Impostazioni → Banche → collega di nuovo la stessa banca. I movimenti già registrati restano dove sono.",
      ].join("\n"),
    });
  }

  /* --- il fondo emergenze è sceso sotto quello che hai deciso --- */
  const soldi = getSoldiFermi();
  const liquidita = soldi.liquiditaCents - soldi.esclusiCents;
  // Il fondo emergenze vive nel riquadro del riparto: in pausa quello, tace anche
  // l'avviso. Una sezione messa via non deve continuare a farsi sentire.
  if (!dorme("allocazione") && soldi.cuscinettoCents > 0 && liquidita < soldi.cuscinettoCents) {
    const manca = soldi.cuscinettoCents - liquidita;
    fuori.push({
      tipo: "fondo",
      // A scaglioni da 50 €: senza, ogni caffè farebbe ripartire l'avviso.
      firma: String(Math.round(manca / 5_000)),
      testo:
        `Il fondo emergenze è sotto: hai ${fmtCents(liquidita)} sui conti e ne volevi ` +
        `tenere ${fmtCents(soldi.cuscinettoCents)}. Mancano ${fmtCents(manca)}.`,
    });
  }

  /* --- budget del mese sforati --- */
  // Una sezione in pausa non deve parlare su Telegram: sarebbe l'unica parte
  // dell'app che continua a farsi sentire dopo che l'hai messa via.
  const sforati = dorme("budget")
    ? []
    : getBudgets(currentMonth()).filter((b) => b.total > b.budget);
  if (sforati.length > 0) {
    const righe = sforati.map(
      (b) => `· ${b.name}: ${fmtCents(b.total)} su ${fmtCents(b.budget)}`,
    );
    fuori.push({
      tipo: "budget",
      firma: sforati.map((b) => `${b.id}:${Math.round(b.total / 1000)}`).join("|"),
      testo: [
        sforati.length === 1 ? "Budget sforato questo mese:" : "Budget sforati questo mese:",
        ...righe,
      ].join("\n"),
    });
  }

  return fuori;
}

/**
 * Manda quello che c'è da mandare. Torna quanti ne ha spediti.
 *
 * Se Telegram non è collegato non fa niente e non si lamenta: è una comodità in
 * più, non un pezzo che deve funzionare per forza.
 */
export async function mandaAvvisi(): Promise<number> {
  if (!leggiConfig()) return 0;

  let mandati = 0;
  for (const a of avvisiDaMandare()) {
    if (!daDire(a.tipo, a.firma)) continue;
    try {
      await scrivi(a.testo);
      // Si segna **dopo** l'invio riuscito: se Telegram non risponde, domani
      // ci riprova invece di dare per detto qualcosa che non è mai partito.
      segna(a.tipo, a.firma);
      // Le correzioni sono un fatto avvenuto una volta, non uno stato: dette
      // quelle, si svuota la lista. Altrimenti l'avviso tornerebbe domani a
      // raccontare la stessa cosa già sistemata.
      if (a.tipo === "corretti") setSetting("banca_corretti", "");
      mandati++;
    } catch {
      /* rete giù o bot revocato: si riprova al giro dopo */
    }
  }
  return mandati;
}
