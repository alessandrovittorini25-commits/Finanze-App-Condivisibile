import { all, getSetting, one, setSetting } from "./db";
import { currentMonth, lastMonths, todayIso } from "./money";
import { CONSUMI, condizioneConsumi } from "./movimenti-patrimoniali";
import { calcolaDisponibilita, normalizzaPiano, type Piano } from "./obbligazioni";
import { getAccountBalances, getLiquidityCents } from "./queries";

/**
 * Quanti soldi ti dormono sul conto.
 *
 * La liquidità da sola non dice niente: 20.000 € sono tanti per chi spende 800 €
 * al mese e pochi per chi ne spende 3.000. Qui si toglie il cuscinetto — misurato
 * in mesi di spesa vera — e quello che hai chiesto di lasciare da parte: il resto
 * è la cifra che può stare ferma qualche mese senza farti danni.
 */

const CHIAVE_PIANO = "piano_obbligazioni";
const CHIAVE_RIMANDA = "obbligazioni_rimanda";

export function leggiPiano(): Piano {
  const salvato = getSetting(CHIAVE_PIANO);
  if (!salvato) return normalizzaPiano(null);
  try {
    return normalizzaPiano(JSON.parse(salvato));
  } catch {
    // Un piano illeggibile non deve rompere la pagina: si riparte dai valori base.
    return normalizzaPiano(null);
  }
}

export function salvaPiano(piano: Piano) {
  setSetting(CHIAVE_PIANO, JSON.stringify(normalizzaPiano(piano)));
}

/** Fino a quando l'avviso nel Riepilogo resta zitto (ISO, vuoto = mai rimandato). */
export function avvisoRimandatoFino(): string {
  return getSetting(CHIAVE_RIMANDA);
}

export function rimandaAvviso(fino: string) {
  setSetting(CHIAVE_RIMANDA, fino);
}

export type ContoLiquido = { id: number; name: string; balanceCents: number };

export type SoldiFermi = {
  /** Tutta la liquidità, come nel Riepilogo. */
  liquiditaCents: number;
  /** Quella sui conti che hai escluso: soldi già impegnati, non più fermi. */
  esclusiCents: number;
  /** I conti fra cui scegliere quelli da non contare. */
  conti: ContoLiquido[];
  /** Spesa media di un mese, calcolata sui mesi già chiusi. */
  spesaMediaCents: number;
  /** Su quanti mesi è stata calcolata: con pochi mesi la media vale poco. */
  mesiUsati: number;
  /** true se c'è solo il mese in corso, quindi la media è ancora provvisoria. */
  storicoCorto: boolean;
  cuscinettoCents: number;
  investibileCents: number;
  /** Quanti mesi di spesa copre tutta la liquidità (null se non spendi nulla). */
  mesiCoperti: number | null;
  piano: Piano;
};

/**
 * La spesa media di un mese, giroconti esclusi (spostare soldi fra conti propri
 * non è una spesa). Si guardano i **mesi già chiusi**: il mese in corso è quasi
 * sempre a metà e farebbe sembrare che spendi molto meno di quanto spendi.
 */
export function spesaMediaMensile(): { cents: number; mesi: number; corto: boolean } {
  const finestra = lastMonths(7);
  const corrente = currentMonth();

  // `date < corrente-01` tiene fuori sia il mese in corso sia le date future:
  // una spesa segnata in avanti non è un mese vissuto e falserebbe la media.
  const righe = all<{ ym: string; tot: number }>(
    `SELECT substr(date, 1, 7) AS ym, SUM(amount_cents) AS tot
       FROM ${CONSUMI}
      WHERE kind = 'expense' AND ${condizioneConsumi()} AND date >= ? AND date < ?
      GROUP BY ym`,
    `${finestra[0]}-01`,
    `${corrente}-01`,
  );

  if (righe.length === 0) {
    // App appena nata: c'è solo il mese in corso, per forza incompleto. Meglio
    // una media provvisoria che nessuna, purché si dica che è provvisoria.
    const inCorso =
      one<{ tot: number | null }>(
        `SELECT SUM(amount_cents) AS tot FROM ${CONSUMI}
          WHERE kind = 'expense' AND ${condizioneConsumi()} AND date LIKE ?`,
        `${corrente}-%`,
      )?.tot ?? 0;
    return { cents: inCorso, mesi: inCorso > 0 ? 1 : 0, corto: true };
  }

  // Si divide per i mesi **vissuti**, non per quelli in cui hai registrato
  // qualcosa: un mese senza spese segnate è un mese da zero euro, e contarlo
  // fuori dalla media gonfierebbe quanto spendi (5 mesi su 6 sono già +20%).
  const primo = righe.reduce((min, r) => (r.ym < min ? r.ym : min), righe[0].ym);
  const mesi = finestra.filter((m) => m >= primo && m < corrente).length || 1;
  const totale = righe.reduce((s, r) => s + r.tot, 0);

  return { cents: Math.round(totale / mesi), mesi, corto: mesi < 3 };
}

export function getSoldiFermi(piano = leggiPiano()): SoldiFermi {
  const liquiditaCents = getLiquidityCents();
  const conti: ContoLiquido[] = getAccountBalances().map((c) => ({
    id: c.id,
    name: c.name,
    balanceCents: c.balance_cents,
  }));

  // I conti esclusi (tipicamente il deposito titoli) escono dal conteggio:
  // quei soldi sono già al lavoro, non stanno fermi.
  const esclusiCents = conti
    .filter((c) => piano.escludiConti.includes(c.id))
    .reduce((s, c) => s + c.balanceCents, 0);

  const spesa = spesaMediaMensile();
  const { cuscinettoCents, investibileCents } = calcolaDisponibilita(
    liquiditaCents - esclusiCents,
    spesa.cents,
    piano,
  );

  return {
    liquiditaCents,
    esclusiCents,
    conti,
    spesaMediaCents: spesa.cents,
    mesiUsati: spesa.mesi,
    storicoCorto: spesa.corto,
    cuscinettoCents,
    investibileCents,
    mesiCoperti: spesa.cents > 0 ? liquiditaCents / spesa.cents : null,
    piano,
  };
}

/** true se oggi l'avviso nel Riepilogo può farsi vedere. */
export function avvisoDaMostrare(oggi = todayIso()): boolean {
  const fino = avvisoRimandatoFino();
  return !fino || fino <= oggi;
}
