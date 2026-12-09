import { all, getDb, one } from "./db";
import { type Movimento, GIORNI_PER_UN_RESO, abbinaRimborsi, chiaveNegozio } from "./rimborsi";

/**
 * I rimborsi e gli acquisti nel database: cercarli, collegarli, scollegarli.
 * Le regole su cosa va con cosa stanno in `lib/rimborsi.ts`.
 */

/**
 * Cos'è un rimborso: un'entrata in «Rimborsi», o un «Refund from…» della banca.
 * Le restituzioni di una categoria abbinata restano fuori: quelle le compensa
 * già la coppia (vedi `lib/accoppiate.ts`).
 */
const E_RIMBORSO = `t.kind = 'income' AND (
  t.category_id IN (SELECT id FROM categories WHERE lower(name) LIKE 'rimbors%')
  OR lower(t.note) LIKE 'refund from%'
)`;

/** Movimenti che non sono consumi non si collegano: un giroconto non si «rende». */
const E_ACQUISTO = `t.kind = 'expense' AND t.transfer_id IS NULL AND t.investment_trade_id IS NULL`;

function inMovimento(r: { id: number; account_id: number | null; date: string; amount_cents: number; note: string }): Movimento {
  return {
    id: r.id,
    conto: r.account_id,
    data: r.date,
    centesimi: r.amount_cents,
    chiave: chiaveNegozio(r.note),
  };
}

/**
 * Collega da soli i rimborsi che hanno una risposta sola.
 *
 * Si guarda solo quello che non è ancora collegato e che non hai liberato tu:
 * un rimborso scollegato a mano resta scollegato, e un acquisto già coperto
 * non si ricopre.
 */
export function collegaRimborsiAutomatici(): number {
  const rimborsi = all<{ id: number; account_id: number | null; date: string; amount_cents: number; note: string }>(
    `SELECT t.id, t.account_id, t.date, t.amount_cents, t.note FROM transactions t
      WHERE ${E_RIMBORSO}
        AND NOT EXISTS (SELECT 1 FROM rimborsi_collegati rc WHERE rc.rimborso_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM rimborsi_liberi rl WHERE rl.rimborso_id = t.id)`,
  );
  if (rimborsi.length === 0) return 0;

  const piuVecchio = rimborsi.map((r) => r.date).sort()[0];
  const da = new Date(Date.parse(`${piuVecchio}T00:00:00Z`) - GIORNI_PER_UN_RESO * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const acquisti = all<{ id: number; account_id: number | null; date: string; amount_cents: number; note: string }>(
    `SELECT t.id, t.account_id, t.date, t.amount_cents, t.note FROM transactions t
      WHERE ${E_ACQUISTO} AND t.date >= ?
        AND NOT EXISTS (SELECT 1 FROM rimborsi_collegati rc WHERE rc.acquisto_id = t.id)`,
    da,
  );

  const collegamenti = abbinaRimborsi(rimborsi.map(inMovimento), acquisti.map(inMovimento));
  if (collegamenti.length === 0) return 0;

  const db = getDb();
  const ins = db.prepare(
    "INSERT OR IGNORE INTO rimborsi_collegati (rimborso_id, acquisto_id, automatico) VALUES (?, ?, 1)",
  );
  db.exec("BEGIN");
  try {
    for (const c of collegamenti) for (const a of c.acquisti) ins.run(c.rimborso, a);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return collegamenti.length;
}

export type AcquistoCandidato = {
  id: number;
  date: string;
  amount_cents: number;
  note: string;
  category_name: string | null;
  /** Stesso negozio del rimborso: questi vengono per primi. */
  stessoNegozio: boolean;
  collegato: boolean;
};

export type StatoRimborso = {
  eRimborso: boolean;
  candidati: AcquistoCandidato[];
  automatico: boolean;
  libero: boolean;
};

/**
 * Gli acquisti fra cui scegliere a mano: stesso conto, nei tre mesi prima del
 * rimborso. Quelli dello stesso negozio in cima, e quelli già collegati segnati.
 */
export function statoRimborso(rimborsoId: number): StatoRimborso | null {
  const r = one<{ id: number; kind: string; account_id: number | null; date: string; note: string }>(
    "SELECT id, kind, account_id, date, note FROM transactions WHERE id = ?",
    rimborsoId,
  );
  if (!r || r.kind !== "income") return null;

  const chiave = chiaveNegozio(r.note);
  const da = new Date(Date.parse(`${r.date}T00:00:00Z`) - GIORNI_PER_UN_RESO * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const collegati = new Set(
    all<{ acquisto_id: number }>(
      "SELECT acquisto_id FROM rimborsi_collegati WHERE rimborso_id = ?",
      rimborsoId,
    ).map((x) => x.acquisto_id),
  );
  const righe = all<{ id: number; date: string; amount_cents: number; note: string; category_name: string | null }>(
    `SELECT t.id, t.date, t.amount_cents, t.note, c.name AS category_name
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
      WHERE ${E_ACQUISTO} AND t.date >= ? AND t.date <= ?
        AND (t.account_id IS ? OR t.account_id = ?)
      ORDER BY t.date DESC
      LIMIT 200`,
    da,
    r.date,
    r.account_id,
    r.account_id,
  );

  const candidati = righe
    .map((x) => ({
      ...x,
      stessoNegozio: chiave !== "" && chiaveNegozio(x.note) === chiave,
      collegato: collegati.has(x.id),
    }))
    // Già collegati, poi lo stesso negozio, poi tutto il resto per data.
    .sort(
      (a, b) =>
        Number(b.collegato) - Number(a.collegato) ||
        Number(b.stessoNegozio) - Number(a.stessoNegozio) ||
        b.date.localeCompare(a.date),
    );

  const auto = one<{ n: number }>(
    "SELECT COUNT(*) AS n FROM rimborsi_collegati WHERE rimborso_id = ? AND automatico = 1",
    rimborsoId,
  );
  const libero = one<{ n: number }>(
    "SELECT COUNT(*) AS n FROM rimborsi_liberi WHERE rimborso_id = ?",
    rimborsoId,
  );
  return {
    eRimborso: true,
    candidati,
    automatico: (auto?.n ?? 0) > 0,
    libero: (libero?.n ?? 0) > 0,
  };
}

/**
 * Collega a mano un rimborso agli acquisti scelti, sostituendo quello che
 * c'era. Un rimborso più grande degli acquisti non si accetta: vorrebbe dire
 * che manca qualcosa, e nasconderlo in silenzio è peggio che dirlo.
 */
export function collegaRimborso(rimborsoId: number, acquistiIds: number[]): void {
  const r = one<{ kind: string; amount_cents: number }>(
    "SELECT kind, amount_cents FROM transactions WHERE id = ?",
    rimborsoId,
  );
  if (!r || r.kind !== "income") throw new Error("Questo movimento non è un'entrata.");

  const ids = [...new Set(acquistiIds.filter((n) => Number.isInteger(n) && n !== rimborsoId))];
  if (ids.length === 0) throw new Error("Scegli almeno un acquisto.");

  const segnaposto = ids.map(() => "?").join(",");
  const acquisti = all<{ id: number; amount_cents: number }>(
    `SELECT t.id, t.amount_cents FROM transactions t WHERE t.id IN (${segnaposto}) AND ${E_ACQUISTO}`,
    ...ids,
  );
  if (acquisti.length !== ids.length) throw new Error("Uno degli acquisti scelti non è più valido.");

  const totale = acquisti.reduce((s, a) => s + a.amount_cents, 0);
  if (r.amount_cents > totale) {
    throw new Error(
      "Il rimborso è più grande degli acquisti scelti: ne manca qualcuno, oppure non è un reso.",
    );
  }

  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM rimborsi_collegati WHERE rimborso_id = ?").run(rimborsoId);
    db.prepare("DELETE FROM rimborsi_liberi WHERE rimborso_id = ?").run(rimborsoId);
    const ins = db.prepare(
      "INSERT INTO rimborsi_collegati (rimborso_id, acquisto_id, automatico) VALUES (?, ?, 0)",
    );
    for (const id of ids) ins.run(rimborsoId, id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Scollega un rimborso e lo segna come libero: torna a contare come entrata, e
 * l'app non lo ricollegherà da sola. Si usa per i rimborsi veri — soldi che ti
 * restituisce una persona — o quando l'abbinamento trovato era sbagliato.
 */
export function scollegaRimborso(rimborsoId: number): void {
  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM rimborsi_collegati WHERE rimborso_id = ?").run(rimborsoId);
    db.prepare("INSERT OR IGNORE INTO rimborsi_liberi (rimborso_id) VALUES (?)").run(rimborsoId);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
