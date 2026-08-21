// L'estensione è esplicita di proposito: `node --test` esegue questo file così
// com'è, e senza `.ts` non troverebbe il modulo. Gli altri file del progetto se
// la cavano senza perché da qui importano solo tipi, che a runtime non esistono.
import { calcolaDisponibilita, descriviMesi, type Piano } from "./obbligazioni.ts";

/**
 * Il **riparto**: quanto vale oggi ogni fetta del portafoglio, quanto dovrebbe
 * valere secondo le percentuali che hai deciso tu, e quanto comprare questo
 * mese per avvicinarti — comprando soltanto, senza vendere niente.
 *
 * Comprare invece di vendere non è un dettaglio di stile: vendere realizza la
 * plusvalenza e ci paghi il 26% subito. Riequilibrare con i versamenti nuovi
 * arriva allo stesso posto senza passare dal fisco.
 *
 * Sta in un file a parte — come `obbligazioni.ts` — perché gli stessi conti
 * girano nel browser mentre sposti i numeri, e lì il database non si apre.
 *
 * **Qui dentro non c'è nessun consiglio.** Le percentuali le scegli tu: questo
 * file fa solo moltiplicazioni, sottrazioni e divisioni su quelle.
 */

export const CLASSI = ["azioni", "obbligazioni", "crypto"] as const;
export type Classe = (typeof CLASSI)[number];

export const NOMI: Record<Classe, string> = {
  azioni: "Azioni ed ETF",
  obbligazioni: "Obbligazioni",
  crypto: "Crypto",
};

export const COLORI: Record<Classe, string> = {
  azioni: "#6366f1",
  obbligazioni: "#10b981",
  crypto: "#f59e0b",
};

/**
 * A che fetta appartiene un titolo.
 *
 * `classe` vuota significa «ricavala dal tipo»: è così per tutti i titoli
 * inseriti prima che questo campo esistesse, e resta il comportamento giusto
 * per la stragrande maggioranza. Va scelta a mano solo per le obbligazioni,
 * che nel database sono titoli come gli altri.
 */
export function classeDi(a: { kind: string; classe?: string }): Classe {
  const scelta = (a.classe ?? "") as Classe;
  if (CLASSI.includes(scelta)) return scelta;
  return a.kind === "crypto" ? "crypto" : "azioni";
}

/**
 * A che cosa si applicano le percentuali. Sono due domande diverse, e la
 * risposta giusta dipende da cosa vuoi sapere:
 *
 * `mese`  — «i 300 € di questo mese come li divido?». Immediato: fai quello e
 *           basta. Non guarda quello che hai già.
 * `tutto` — «dove voglio arrivare con tutto il mio capitale?». Ti dice quanto
 *           manca a ogni fetta e in quanti mesi ci arrivi, ma su un patrimonio
 *           molto sbilanciato produce orizzonti lunghi e poco maneggevoli.
 */
export type Modo = "mese" | "tutto";

export type Bersaglio = {
  /** Le percentuali che vuoi raggiungere, una per classe. */
  quote: Record<Classe, number>;
  /** Quanto pensi di versare ogni mese, in centesimi. */
  versamentoCents: number;
  modo: Modo;
};

/** La chiave in `settings`: la usano sia la pagina che la server action. */
export const CHIAVE_ALLOCAZIONE = "allocazione";

export const BERSAGLIO_VUOTO: Bersaglio = {
  quote: { azioni: 0, obbligazioni: 0, crypto: 0 },
  versamentoCents: 0,
  // Si parte dal più semplice: dice cosa fare questo mese senza tirare in
  // ballo tutto il patrimonio, che è la domanda più difficile delle due.
  modo: "mese",
};

/**
 * Ripulisce quello che arriva dal browser o dalle impostazioni salvate.
 *
 * Non forza la somma a 100: mentre scrivi «60» nella prima casella la somma fa
 * 60, e un riparto che si riscrivesse da solo sotto le dita sarebbe illeggibile.
 * Ci pensa `calcolaRiparto`, che tratta le quote come **pesi relativi**.
 */
export function normalizzaBersaglio(raw: unknown): Bersaglio {
  const o = (raw ?? {}) as Partial<Bersaglio>;
  const q = (o.quote ?? {}) as Partial<Record<Classe, unknown>>;
  const quote = {} as Record<Classe, number>;
  for (const c of CLASSI) quote[c] = pulisciQuota(q[c]);
  return {
    quote,
    versamentoCents: Math.max(0, intero(o.versamentoCents)),
    modo: o.modo === "tutto" ? "tutto" : "mese",
  };
}

/** Legge il bersaglio dalle impostazioni: se è illeggibile si riparte da zero. */
export function leggiBersaglio(salvato: string): Bersaglio {
  if (!salvato) return BERSAGLIO_VUOTO;
  try {
    return normalizzaBersaglio(JSON.parse(salvato));
  } catch {
    return BERSAGLIO_VUOTO;
  }
}

function pulisciQuota(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // Mezzo punto percentuale è già più fine di quanto serva a un portafoglio.
  return Math.min(100, Math.round(n * 10) / 10);
}

function intero(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/* ------------------------------------------------------------------ riparto */

export type Fetta = {
  classe: Classe;
  nome: string;
  colore: string;
  /** Quanto vale oggi, ai prezzi di adesso. */
  attualeCents: number;
  /** Che percentuale è oggi del portafoglio da ripartire. */
  quotaAttuale: number;
  /** Quanto varrebbe a bersaglio raggiunto. */
  obiettivoCents: number;
  /** La percentuale che hai chiesto, riportata su base 100. */
  quotaObiettivo: number;
  /** Obiettivo meno attuale: se è negativo sei **sopra** il bersaglio. */
  scartoCents: number;
  /** Quanto di questo mese va qui. */
  comprareCents: number;
};

export type Riparto = {
  fette: Fetta[];
  /** Il portafoglio a cui si applicano le percentuali: investito + investibile. */
  baseCents: number;
  /** Quanto hai già investito, ai prezzi di adesso. */
  investitoCents: number;
  /** Liquidità libera: quella oltre il fondo emergenze e gli accantonamenti. */
  daInvestireCents: number;
  /** Somma di tutto ciò che manca, cioè quanto resta da comprare in totale. */
  mancanteCents: number;
  versamentoCents: number;
  /** Quanti mesi di versamenti per chiudere il divario, a prezzi fermi. */
  mesiPerArrivare: number | null;
  /** Per quanti mesi la liquidità libera regge i versamenti. */
  mesiDiLiquidita: number | null;
  /** La somma delle percentuali che hai scritto: serve solo ad avvisarti. */
  sommaQuote: number;
  /** true se una classe è sopra il bersaglio: lì non si compra. */
  qualcunaSopra: boolean;
  modo: Modo;
};

export type Posizioni = Record<Classe, number>;

/**
 * Il conto vero e proprio.
 *
 * Le quote valgono come **pesi**: 60/30/10 e 6/3/1 danno lo stesso riparto, e
 * anche una somma di 110 funziona (si divide in proporzione). Così nessuna
 * combinazione di numeri produce un risultato senza senso mentre stai scrivendo.
 */
export function calcolaRiparto(
  attuali: Posizioni,
  daInvestireCents: number,
  bersaglio: Bersaglio,
): Riparto {
  const investitoCents = CLASSI.reduce((s, c) => s + Math.max(0, attuali[c] ?? 0), 0);
  const libera = Math.max(0, daInvestireCents);
  const baseCents = investitoCents + libera;

  const pesi = CLASSI.map((c) => bersaglio.quote[c]);
  const sommaQuote = pesi.reduce((s, p) => s + p, 0);

  // Obiettivi in centesimi, spartiti in modo che tornino esatti a `baseCents`.
  const obiettivi = ripartisci(baseCents, pesi);
  const scarti = CLASSI.map((c, i) => obiettivi[i] - Math.max(0, attuali[c] ?? 0));

  // Si compra solo dove manca qualcosa: le classi già sopra il bersaglio
  // restano ferme e rientrano da sole man mano che le altre crescono.
  const mancanze = scarti.map((s) => Math.max(0, s));
  const mancanteCents = mancanze.reduce((s, m) => s + m, 0);
  const versamento = Math.max(0, bersaglio.versamentoCents);

  const soloMese = bersaglio.modo === "mese";

  let acquisti: number[];
  if (versamento <= 0 || sommaQuote <= 0) {
    acquisti = CLASSI.map(() => 0);
  } else if (soloMese) {
    // Il versamento si divide **secondo le percentuali e basta**, senza
    // guardare quanto hai già: è il senso di «dividi i soldi del mese».
    acquisti = ripartisci(versamento, pesi);
  } else if (versamento >= mancanteCents) {
    // Il versamento copre tutti i divari: prima li si chiude, poi l'avanzo si
    // divide secondo le percentuali, che è già la proporzione giusta.
    const avanzo = versamento - mancanteCents;
    const extra = ripartisci(avanzo, pesi);
    acquisti = mancanze.map((m, i) => m + extra[i]);
  } else {
    acquisti = ripartisci(versamento, mancanze);
  }

  const fette: Fetta[] = CLASSI.map((classe, i) => ({
    classe,
    nome: NOMI[classe],
    colore: COLORI[classe],
    attualeCents: Math.max(0, attuali[classe] ?? 0),
    quotaAttuale: baseCents > 0 ? (Math.max(0, attuali[classe] ?? 0) / baseCents) * 100 : 0,
    obiettivoCents: obiettivi[i],
    quotaObiettivo: sommaQuote > 0 ? (bersaglio.quote[classe] / sommaQuote) * 100 : 0,
    scartoCents: scarti[i],
    comprareCents: acquisti[i],
  }));

  return {
    fette,
    baseCents,
    investitoCents,
    daInvestireCents: libera,
    mancanteCents,
    versamentoCents: versamento,
    // A «solo questo mese» non si promette nessun traguardo: dividere i
    // versamenti secondo le percentuali non porta da nessuna parte in
    // particolare, e dare una data sarebbe inventarsela.
    mesiPerArrivare:
      !soloMese && versamento > 0 && mancanteCents > 0
        ? Math.ceil(mancanteCents / versamento)
        : null,
    mesiDiLiquidita: !soloMese && versamento > 0 ? Math.floor(libera / versamento) : null,
    sommaQuote,
    qualcunaSopra: !soloMese && scarti.some((s) => s < 0),
    modo: bersaglio.modo,
  };
}

/**
 * Divide `totale` fra più voci in proporzione ai pesi, **senza perdere centesimi**.
 *
 * I centesimi avanzati dall'arrotondamento vanno a chi ha la frazione più
 * grande: senza questo passaggio la somma delle righe non tornerebbe mai al
 * totale, e in una pagina di conti è la prima cosa che si nota.
 */
function ripartisci(totale: number, pesi: number[]): number[] {
  const somma = pesi.reduce((s, p) => s + Math.max(0, p), 0);
  if (somma <= 0 || totale <= 0) return pesi.map(() => 0);

  const esatti = pesi.map((p) => (totale * Math.max(0, p)) / somma);
  const interi = esatti.map((e) => Math.floor(e));
  let resto = totale - interi.reduce((s, n) => s + n, 0);

  const ordine = esatti
    .map((e, i) => ({ i, frazione: e - Math.floor(e) }))
    .sort((a, b) => b.frazione - a.frazione);
  for (const { i } of ordine) {
    if (resto <= 0) break;
    interi[i] += 1;
    resto -= 1;
  }
  return interi;
}

/* ----------------------------------------------------------- fondo emergenze */

export type Fondo = {
  /** Quanto dovrebbe essere: mesi di spesa vera, o l'importo che hai fissato tu. */
  obiettivoCents: number;
  /** La liquidità che ci può stare dentro. */
  liquiditaCents: number;
  /** Quanto ci manca (0 se è già coperto). */
  mancaCents: number;
  /** Quanto è coperto, da 0 a 100 (si ferma a 100 anche se avanza). */
  coperturaPct: number;
  copertoPct: number;
  /** Quanti mesi di spese copre la liquidità che hai. */
  mesiCoperti: number | null;
  /** Quanto resta libero dopo il fondo e gli accantonamenti. */
  investibileCents: number;
  spesaMediaCents: number;
  /** Su quanti mesi chiusi è stata fatta la media. */
  mesiUsati: number;
  /** true se la media poggia su troppi pochi mesi per fidarsi. */
  provvisorio: boolean;
  /** "6 mesi di spese", oppure "importo deciso da te". */
  regola: string;
};

/**
 * Il fondo emergenze si misura in **mesi di spesa vera**, non a occhio.
 *
 * Usa la stessa regola del cuscinetto della sezione Obbligazioni — anzi, la
 * stessa funzione — perché due schermate che chiamano «fondo emergenze» due
 * cifre diverse sarebbero peggio di non averlo affatto.
 */
export function calcolaFondo(
  liquiditaCents: number,
  spesaMediaCents: number,
  mesiUsati: number,
  piano: Piano,
): Fondo {
  const { cuscinettoCents, investibileCents } = calcolaDisponibilita(
    liquiditaCents,
    spesaMediaCents,
    piano,
  );
  const manca = Math.max(0, cuscinettoCents - Math.max(0, liquiditaCents));
  const copertoPct =
    cuscinettoCents > 0 ? (Math.max(0, liquiditaCents) / cuscinettoCents) * 100 : 100;

  return {
    obiettivoCents: cuscinettoCents,
    liquiditaCents,
    mancaCents: manca,
    coperturaPct: Math.min(100, copertoPct),
    copertoPct,
    mesiCoperti: spesaMediaCents > 0 ? liquiditaCents / spesaMediaCents : null,
    investibileCents,
    spesaMediaCents,
    mesiUsati,
    // Con meno di tre mesi chiusi la media è un campione, non una media: due
    // settimane di vacanza sballerebbero il fondo per tutto l'anno.
    provvisorio: mesiUsati < 3,
    regola:
      piano.cuscinettoCents !== null
        ? "importo deciso da te"
        : `${descriviMesi(piano.mesiCuscinetto)} di spese`,
  };
}
