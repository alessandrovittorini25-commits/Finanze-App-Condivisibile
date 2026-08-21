import { aggiungiPeriodi } from "./cadenze.ts";

/**
 * I conti della **scala di obbligazioni**: quanto puoi mettere a rendere senza
 * restare a secco, come dividerlo su più scadenze e quanto ti resta in mano
 * dopo tasse, bollo e commissioni.
 *
 * Sta in un file a parte — come `cadenze.ts` — perché serve anche al componente
 * che gira nel browser, e quello non può importare niente che apra il database.
 *
 * Qui non si compra e non si vende niente: si fanno solo previsioni su numeri
 * che decidi tu. Il rendimento vero lo sai il giorno dell'acquisto.
 */

/** Imposta sugli interessi dei titoli di Stato italiani (art. 1 D.Lgs. 239/96). */
export const IMPOSTA_TITOLI_STATO = 12.5;

/** Imposta sugli interessi di conti deposito e obbligazioni di banche e aziende. */
export const IMPOSTA_ALTRI = 26;

/** Bollo annuo sul deposito titoli: 0,20% di quanto ci tieni dentro. */
export const BOLLO_TITOLI = 0.2;

/** Bollo annuo sul conto corrente, se la giacenza media supera i 5.000 €. */
export const BOLLO_CONTO_EUR = 34.2;

/** BOT e BTP si comprano a multipli di 1.000 €: sotto quella cifra non si entra. */
export const LOTTO_MINIMO_CENTS = 100_000;

/**
 * Le scadenze lunghe di solito rendono un po' di più delle corte. Non avendo
 * la curva vera, si aggiunge questo per ogni anno oltre il primo: serve solo a
 * non mostrare gradini tutti identici. Il numero giusto è quello del tuo broker.
 */
const PREMIO_DURATA_PCT = 0.15;

export type Piano = {
  /** Quanti mesi di spese lasciare sul conto come cuscinetto. */
  mesiCuscinetto: number;
  /** Cuscinetto deciso a mano, in centesimi. `null` = calcolato dalle spese. */
  cuscinettoCents: number | null;
  /** Altri soldi da non toccare: la macchina nuova, le vacanze, l'imprevisto. */
  daParteCents: number;
  /**
   * Conti che non contano fra i soldi fermi: il deposito titoli dove i soldi
   * sono già impegnati, il conto di qualcun altro che tieni d'occhio. Senza,
   * appena compri e registri il giroconto l'app continuerebbe a dirti di
   * comprare gli stessi soldi una seconda volta.
   */
  escludiConti: number[];
  /** Quanti gradini ha la scala. */
  gradini: number;
  /** Quanti mesi passano fra un gradino e il successivo. */
  passoMesi: number;
  /** Rendimento lordo annuo che ti aspetti sulla scadenza a 12 mesi. */
  rendimentoPct: number;
  /** Quanto ti prende il broker per comprare, in percentuale dell'importo. */
  commissioniPct: number;
  /** Quanto ti rende oggi il conto dove i soldi stanno fermi (spesso zero). */
  contoPct: number;
};

/**
 * Valori di partenza. Il rendimento è quello che rendevano i titoli di Stato a
 * un anno all'inizio del 2026 (poco sopra il 2% lordo): è un'ipotesi, va
 * cambiata con quella che vedi sul tuo broker o sul sito del MEF.
 */
export const PIANO_DEFAULT: Piano = {
  mesiCuscinetto: 6,
  cuscinettoCents: null,
  daParteCents: 0,
  escludiConti: [],
  gradini: 4,
  passoMesi: 6,
  rendimentoPct: 2.1,
  commissioniPct: 0.15,
  contoPct: 0,
};

/**
 * Rimette in riga un piano arrivato da fuori — dal database o da un form —
 * tenendo ogni valore dentro limiti sensati. Un rendimento del 90% o un
 * cuscinetto negativo non sono un piano: sono un errore di battitura.
 */
export function normalizzaPiano(raw: unknown): Piano {
  const p = (raw ?? {}) as Record<string, unknown>;

  const intero = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const percentuale = (v: unknown, max: number, fallback: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(0, Math.round(n * 100) / 100));
  };

  const cuscinetto = p.cuscinettoCents;
  return {
    mesiCuscinetto: intero(p.mesiCuscinetto, 0, 24, PIANO_DEFAULT.mesiCuscinetto),
    cuscinettoCents:
      cuscinetto === null || cuscinetto === undefined || cuscinetto === ""
        ? null
        : intero(cuscinetto, 0, 100_000_000, 0),
    daParteCents: intero(p.daParteCents, 0, 100_000_000, 0),
    escludiConti: Array.isArray(p.escludiConti)
      ? [...new Set(p.escludiConti.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : [],
    gradini: intero(p.gradini, 1, 8, PIANO_DEFAULT.gradini),
    passoMesi: intero(p.passoMesi, 1, 24, PIANO_DEFAULT.passoMesi),
    rendimentoPct: percentuale(p.rendimentoPct, 20, PIANO_DEFAULT.rendimentoPct),
    commissioniPct: percentuale(p.commissioniPct, 5, PIANO_DEFAULT.commissioniPct),
    contoPct: percentuale(p.contoPct, 20, PIANO_DEFAULT.contoPct),
  };
}

/* --------------------------------------------------------- soldi disponibili */

export type Disponibilita = {
  /** Quanto tenere fermo per i mesi difficili. */
  cuscinettoCents: number;
  /** Quanto puoi mettere a rendere: liquidità meno cuscinetto e accantonamenti. */
  investibileCents: number;
};

/**
 * Il cuscinetto si misura in mesi di spesa vera, non a occhio: chi spende 1.500 €
 * al mese ha bisogno di un salvagente diverso da chi ne spende 3.000.
 */
export function calcolaDisponibilita(
  liquiditaCents: number,
  spesaMediaCents: number,
  piano: Piano,
): Disponibilita {
  const cuscinettoCents =
    piano.cuscinettoCents ?? Math.round(Math.max(0, spesaMediaCents) * piano.mesiCuscinetto);
  const investibileCents = Math.max(
    0,
    liquiditaCents - cuscinettoCents - Math.max(0, piano.daParteCents),
  );
  return { cuscinettoCents, investibileCents };
}

/* ------------------------------------------------------------------- scala */

export type Gradino = {
  /** Fra quanti mesi scade. */
  mesi: number;
  /** Il giorno in cui i soldi tornano sul conto (ISO). */
  scadenza: string;
  capitaleCents: number;
  /** Rendimento lordo annuo ipotizzato per questa scadenza. */
  rendimentoPct: number;
  interessiLordiCents: number;
  impostaCents: number;
  bolloCents: number;
  commissioniCents: number;
  /** Quello che ti resta in mano: interessi meno imposta, bollo e commissioni. */
  nettoCents: number;
  /** Il netto riportato a un anno, per confrontare scadenze diverse. */
  nettoAnnuoPct: number;
};

export type Scala = {
  gradini: Gradino[];
  /** Quanto finisce davvero in obbligazioni. */
  investitoCents: number;
  /** Quello che avanza sotto il taglio minimo e resta sul conto. */
  restoCents: number;
  /** Guadagno netto di tutta la scala, portata a scadenza. */
  nettoCents: number;
  /** Lo stesso guadagno se i soldi restassero fermi sul conto. */
  nettoContoCents: number;
  /** Quanto ci guadagni rispetto a lasciarli lì. */
  differenzaCents: number;
  /** Guadagno netto medio per ogni anno della scala. */
  nettoAnnuoCents: number;
};

/** Rendimento ipotizzato per una certa durata: più è lunga, più rende. */
export function rendimentoDellaScadenza(piano: Piano, mesi: number): number {
  const anni = mesi / 12;
  const stimato = piano.rendimentoPct + (anni - 1) * PREMIO_DURATA_PCT;
  return Math.max(0, Math.round(stimato * 100) / 100);
}

/**
 * Divide il capitale in gradini che scadono uno dopo l'altro.
 *
 * Serve a non legare tutto alla stessa data: ogni pochi mesi una parte torna
 * disponibile, e se nel frattempo i tassi sono cambiati la reinvesti a quelli
 * nuovi. Gli importi si arrotondano ai 1.000 € perché i titoli di Stato si
 * comprano così; quello che avanza resta liquido.
 */
export function costruisciScala(
  investibileCents: number,
  piano: Piano,
  oggi: string,
): Scala {
  const lottiTotali = Math.floor(Math.max(0, investibileCents) / LOTTO_MINIMO_CENTS);
  const quanti = Math.max(1, Math.min(piano.gradini, lottiTotali));
  const passo = Math.max(1, piano.passoMesi);

  const gradini: Gradino[] = [];
  if (lottiTotali > 0) {
    const perGradino = Math.floor(lottiTotali / quanti);
    // I lotti che non si dividono in parti uguali vanno ai gradini più vicini:
    // sono quelli che rientrano prima, quindi impegnano i soldi per meno tempo.
    const avanzo = lottiTotali % quanti;

    for (let i = 0; i < quanti; i++) {
      const lotti = perGradino + (i < avanzo ? 1 : 0);
      if (lotti === 0) continue;
      gradini.push(
        calcolaGradino(lotti * LOTTO_MINIMO_CENTS, (i + 1) * passo, piano, oggi),
      );
    }
  }

  const investitoCents = gradini.reduce((s, g) => s + g.capitaleCents, 0);
  const nettoCents = gradini.reduce((s, g) => s + g.nettoCents, 0);
  const restoCents = Math.max(0, investibileCents) - investitoCents;

  // Il confronto è a parità di soldi e di tempo: gli stessi importi lasciati
  // sul conto, ognuno per la durata del suo gradino.
  const nettoContoCents = gradini.reduce(
    (s, g) => s + interessiConto(g.capitaleCents, g.mesi, piano.contoPct),
    0,
  );

  const anniMedi =
    investitoCents > 0
      ? gradini.reduce((s, g) => s + (g.capitaleCents * g.mesi) / 12, 0) / investitoCents
      : 0;

  return {
    gradini,
    investitoCents,
    restoCents,
    nettoCents,
    nettoContoCents,
    differenzaCents: nettoCents - nettoContoCents,
    nettoAnnuoCents: anniMedi > 0 ? Math.round(nettoCents / anniMedi) : 0,
  };
}

function calcolaGradino(
  capitaleCents: number,
  mesi: number,
  piano: Piano,
  oggi: string,
): Gradino {
  const anni = mesi / 12;
  const rendimentoPct = rendimentoDellaScadenza(piano, mesi);

  const interessiLordiCents = Math.round((capitaleCents * rendimentoPct * anni) / 100);
  const impostaCents = Math.round((interessiLordiCents * IMPOSTA_TITOLI_STATO) / 100);
  const bolloCents = Math.round((capitaleCents * BOLLO_TITOLI * anni) / 100);
  // Le commissioni si pagano una volta sola, il giorno dell'acquisto.
  const commissioniCents = Math.round(
    (capitaleCents * Math.max(0, piano.commissioniPct)) / 100,
  );
  const nettoCents = interessiLordiCents - impostaCents - bolloCents - commissioniCents;

  return {
    mesi,
    scadenza: aggiungiPeriodi(oggi, mesi, "month"),
    capitaleCents,
    rendimentoPct,
    interessiLordiCents,
    impostaCents,
    bolloCents,
    commissioniCents,
    nettoCents,
    nettoAnnuoPct:
      capitaleCents > 0 && anni > 0 ? (nettoCents / capitaleCents / anni) * 100 : 0,
  };
}

/** Quanto rendono gli stessi soldi lasciati sul conto, al netto del 26%. */
export function interessiConto(capitaleCents: number, mesi: number, tassoPct: number): number {
  const lordi = (capitaleCents * Math.max(0, tassoPct) * (mesi / 12)) / 100;
  return Math.round(lordi * (1 - IMPOSTA_ALTRI / 100));
}

/**
 * Quanto renderebbero in un anno i soldi fermi, al netto di tutto: è il numero
 * dell'avviso nel Riepilogo, quello che dice quanto costa non decidere.
 */
export function stimaAnnuale(investibileCents: number, piano: Piano): number {
  const lotti = Math.floor(Math.max(0, investibileCents) / LOTTO_MINIMO_CENTS);
  if (lotti === 0) return 0;
  const capitale = lotti * LOTTO_MINIMO_CENTS;
  // La data non serve: di questo gradino finto interessa solo quanto rende.
  const g = calcolaGradino(capitale, 12, piano, "2000-01-01");
  return g.nettoCents - interessiConto(capitale, 12, piano.contoPct);
}

/* ------------------------------------------------------------------ parole */

/** "6 mesi", "1 anno", "1 anno e mezzo", "2 anni". */
export function descriviMesi(mesi: number): string {
  if (mesi < 12) return `${mesi} ${mesi === 1 ? "mese" : "mesi"}`;
  const anni = Math.floor(mesi / 12);
  const resto = mesi % 12;
  const testoAnni = anni === 1 ? "1 anno" : `${anni} anni`;
  if (resto === 0) return testoAnni;
  if (resto === 6) return `${testoAnni} e mezzo`;
  return `${testoAnni} e ${resto} ${resto === 1 ? "mese" : "mesi"}`;
}

/** Il netto di un gradino può essere negativo: commissioni alte su scadenze corte. */
export function tono(cents: number): "up" | "down" | "" {
  return cents > 0 ? "up" : cents < 0 ? "down" : "";
}

/** "6 mesi di spese", per spiegare il cuscinetto in parole. */
export function descriviCuscinetto(piano: Piano): string {
  if (piano.cuscinettoCents !== null) return "importo deciso da te";
  const m = piano.mesiCuscinetto;
  return `${m} ${m === 1 ? "mese" : "mesi"} di spese`;
}
