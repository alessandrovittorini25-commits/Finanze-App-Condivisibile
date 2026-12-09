import { uniscoAccoppiate, type Netto } from "./accoppiate";
import { all, one } from "./db";
import { currentMonth, shiftMonth } from "./money";
import { CONSUMI, condizioneConsumi } from "./movimenti-patrimoniali";
import { getCategoryBreakdown, getLiquidityCents } from "./queries";

/**
 * «Come stanno andando i tuoi soldi»: misura, non consiglia.
 *
 * Qui non c'è nessuna raccomandazione e non ce ne dev'essere mai una: su cosa
 * comprare serve un consulente iscritto all'albo. Questo file guarda **quello
 * che hai già fatto** e lo mette in fila, perché prima di chiedersi come far
 * rendere di più i soldi conviene sapere quanti ne entrano, quanti ne escono e
 * quanti stanno fermi — che di solito pesano più della scelta dello strumento.
 */

/** Quanti mesi chiusi guardare. Un anno è abbastanza per vedere le stagioni. */
const MESI = 12;

export type Mese = { ym: string; entrate: number; uscite: number; risparmio: number };

/**
 * Entrate e uscite dei **mesi già chiusi**.
 *
 * Il mese in corso resta fuori: è quasi sempre a metà, e farebbe sembrare che
 * risparmi molto più di quanto risparmi davvero.
 */
export function mesiChiusi(): Mese[] {
  const corrente = currentMonth();
  const da = shiftMonth(corrente, -MESI);
  return all<{ ym: string; entrate: number; uscite: number }>(
    `SELECT substr(date, 1, 7) AS ym,
            SUM(CASE WHEN kind = 'income'  THEN amount_cents ELSE 0 END) AS entrate,
            SUM(CASE WHEN kind = 'expense' THEN amount_cents ELSE 0 END) AS uscite
       FROM ${CONSUMI}
      WHERE ${condizioneConsumi()} AND date >= ? AND date < ?
      GROUP BY ym ORDER BY ym`,
    `${da}-01`,
    `${corrente}-01`,
  ).map((r) => ({ ...r, risparmio: r.entrate - r.uscite }));
}

export type Risparmio = {
  mesi: Mese[];
  entrateMedie: number;
  usciteMedie: number;
  risparmioMedio: number;
  /** Quanta parte di quello che entra resta, da 0 a 100. */
  tassoPct: number | null;
  /** Il risparmio medio moltiplicato per dodici: un ordine di grandezza. */
  allAnno: number;
  /** Con pochi mesi chiusi la media vale poco, e va detto. */
  provvisorio: boolean;
};

export function risparmio(): Risparmio {
  const mesi = mesiChiusi();
  const n = mesi.length;
  if (n === 0) {
    return {
      mesi, entrateMedie: 0, usciteMedie: 0, risparmioMedio: 0,
      tassoPct: null, allAnno: 0, provvisorio: true,
    };
  }
  const somma = (f: (m: Mese) => number) => mesi.reduce((s, m) => s + f(m), 0);
  const entrateMedie = Math.round(somma((m) => m.entrate) / n);
  const usciteMedie = Math.round(somma((m) => m.uscite) / n);
  const risparmioMedio = entrateMedie - usciteMedie;
  return {
    mesi,
    entrateMedie,
    usciteMedie,
    risparmioMedio,
    tassoPct: entrateMedie > 0 ? (risparmioMedio / entrateMedie) * 100 : null,
    allAnno: risparmioMedio * 12,
    provvisorio: n < 3,
  };
}

export type Fermi = {
  liquiditaCents: number;
  investitoCents: number;
  totaleCents: number;
  /** Quanta parte del patrimonio sta ferma sui conti, da 0 a 100. */
  quotaFermaPct: number;
};

export function fermi(investitoCents: number): Fermi {
  const liquiditaCents = getLiquidityCents();
  const totaleCents = liquiditaCents + investitoCents;
  return {
    liquiditaCents,
    investitoCents,
    totaleCents,
    quotaFermaPct: totaleCents > 0 ? (liquiditaCents / totaleCents) * 100 : 0,
  };
}

/**
 * Dove vanno i soldi sui mesi chiusi, con le categorie abbinate già nette.
 * Senza l'abbinamento un'uscita risulterebbe al lordo di quello che torna.
 */
export function doveVanno(): { voci: Netto[]; mesi: number } {
  const mesi = mesiChiusi();
  if (mesi.length === 0) return { voci: [], mesi: 0 };
  // `getCategoryBreakdown("")` guarda tutto lo storico: qui serve la stessa
  // finestra del risparmio, altrimenti i due blocchi raccontano periodi diversi.
  const da = `${mesi[0].ym}-01`;
  const a = `${currentMonth()}-01`;
  const perVerso = (kind: "income" | "expense") =>
    all<{
      id: number | null; name: string; icon: string; color: string;
      oppostaId: number | null; total: number; count: number;
    }>(
      `SELECT c.id AS id, COALESCE(c.name, 'Senza categoria') AS name,
              COALESCE(c.icon, '❔') AS icon, COALESCE(c.color, '#94a3b8') AS color,
              c.opposta_id AS oppostaId, SUM(t.amount_cents) AS total, COUNT(*) AS count
         FROM ${CONSUMI} t LEFT JOIN categories c ON c.id = t.category_id
        WHERE t.kind = ? AND ${condizioneConsumi("t")} AND t.date >= ? AND t.date < ?
        GROUP BY c.id ORDER BY total DESC`,
      kind, da, a,
    );
  return { voci: uniscoAccoppiate(perVerso("expense"), perVerso("income")).nette, mesi: mesi.length };
}

/** Quante volte il risparmio di un anno vale più di un punto di rendimento. */
export function confronto(liquiditaCents: number, risparmioAnnuo: number) {
  const punto = (pct: number) => Math.round((liquiditaCents * pct) / 100);
  return {
    uno: punto(1),
    due: punto(2),
    tre: punto(3),
    risparmioAnnuo,
    /** Quante volte il risparmio supera un 3% in più sulla liquidità. */
    volte: punto(3) > 0 ? risparmioAnnuo / punto(3) : null,
  };
}

/** Giusto per non ripetere la query: serve al blocco delle categorie. */
export function totaleUsciteChiuse(): number {
  const mesi = mesiChiusi();
  return mesi.reduce((s, m) => s + m.uscite, 0);
}

export function senzaCategoria(): { n: number; cents: number } {
  const r = one<{ n: number; s: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents), 0) AS s FROM ${CONSUMI}
      WHERE kind = 'expense' AND category_id IS NULL AND ${condizioneConsumi()}`,
  );
  return { n: r?.n ?? 0, cents: r?.s ?? 0 };
}

export { getCategoryBreakdown };
