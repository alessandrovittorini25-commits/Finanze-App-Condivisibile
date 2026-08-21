import { getSetting, one, setSetting } from "./db";
import { getSoldiFermi } from "./liquidita";
import { currentMonth, fmtCents, todayIso } from "./money";
import { getBudgets, getScostamenti } from "./queries";
import { leggiConfig, scrivi } from "./telegram";

/**
 * Gli avvisi che il bot manda quando c'è qualcosa da guardare.
 *
 * La regola che conta è **non diventare rumore**: un bot che scrive tutti i
 * giorni la stessa cosa smette di essere letto dopo tre giorni, e allora tanto
 * vale non averlo. Quindi ogni tipo di avviso parte al massimo una volta al
 * giorno, e solo se la situazione è cambiata da quando l'ha già detta.
 */

const CHIAVE = "avvisi_mandati";

type Registro = Record<string, string>;

function registro(): Registro {
  try {
    const v = JSON.parse(getSetting(CHIAVE) || "{}");
    return v && typeof v === "object" ? (v as Registro) : {};
  } catch {
    return {};
  }
}

/**
 * Un avviso passa se non l'abbiamo già detto **con lo stesso contenuto** oggi.
 *
 * La firma include i numeri, non solo il tipo: se i movimenti in attesa passano
 * da 2 a 5 vale la pena dirlo di nuovo, se restano 2 no.
 */
function daDire(tipo: string, firma: string): boolean {
  return registro()[tipo] !== `${todayIso()}·${firma}`;
}

function segna(tipo: string, firma: string) {
  const r = registro();
  r[tipo] = `${todayIso()}·${firma}`;
  setSetting(CHIAVE, JSON.stringify(r));
}

export type Avviso = { tipo: string; firma: string; testo: string };

/** Cosa c'è da dire adesso, senza guardare se è già stato detto. */
export function avvisiDaMandare(): Avviso[] {
  const fuori: Avviso[] = [];

  /* --- movimenti che aspettano una tua decisione --- */
  const attesa =
    one<{ n: number }>("SELECT COUNT(*) AS n FROM bank_inbox")?.n ?? 0;
  if (attesa > 0) {
    fuori.push({
      tipo: "attesa",
      firma: String(attesa),
      testo:
        attesa === 1
          ? "C'è 1 movimento della banca che aspetta una tua conferma."
          : `Ci sono ${attesa} movimenti della banca che aspettano una tua conferma.`,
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
  const storti = getScostamenti();
  if (storti.length > 0) {
    const righe = storti.map(
      (s) => `· ${s.conto}: l'app dice ${fmtCents(s.calcolato)}, la banca ${fmtCents(s.vero)}`,
    );
    fuori.push({
      tipo: "quadratura",
      firma: storti.map((s) => `${s.conto}:${s.differenza}`).join("|"),
      testo: [
        storti.length === 1 ? "Un conto non quadra:" : `${storti.length} conti non quadrano:`,
        ...righe,
        "Spesso è la banca che ha già scalato il pagamento dal saldo ma non l'ha ancora pubblicato. Se sai qual è, scrivilo nell'app: quando arriverà lo riconosco e non lo conto due volte.",
      ].join("\n"),
    });
  }

  /* --- il fondo emergenze è sceso sotto quello che hai deciso --- */
  const soldi = getSoldiFermi();
  const liquidita = soldi.liquiditaCents - soldi.esclusiCents;
  if (soldi.cuscinettoCents > 0 && liquidita < soldi.cuscinettoCents) {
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
  const sforati = getBudgets(currentMonth()).filter((b) => b.total > b.budget);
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
