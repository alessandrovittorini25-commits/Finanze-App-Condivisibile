import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { stessoMovimento } from "../lib/autoconferma.ts";
import {
  controvaloreAcquistoCents,
  eliminaOperazioneInvestimento,
  eliminaTitoloConMovimenti,
  salvaOperazioneInvestimento,
  type OperazioneInvestimentoInput,
} from "../lib/investimenti-conti.ts";
import { condizioneConsumi, eConsumo } from "../lib/movimenti-patrimoniali.ts";

test("il database riconosce il movimento collegato a un investimento", () => {
  const source = readFileSync(new URL("../lib/db.ts", import.meta.url), "utf8");
  assert.match(source, /investment_trade_id\s+INTEGER/);
  assert.match(source, /CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_investment_trade/);
});

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT, archived INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE bank_links (
      id INTEGER PRIMARY KEY, banca TEXT NOT NULL, session_id TEXT NOT NULL
    );
    CREATE TABLE bank_accounts (
      id INTEGER PRIMARY KEY, link_id INTEGER NOT NULL, uid TEXT NOT NULL,
      valuta TEXT NOT NULL, account_id INTEGER
    );
    CREATE TABLE assets (id INTEGER PRIMARY KEY, symbol TEXT NOT NULL);
    CREATE TABLE trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE, side TEXT NOT NULL,
      quantity REAL NOT NULL, unit_price REAL NOT NULL, fee REAL NOT NULL, date TEXT NOT NULL,
      note TEXT NOT NULL
    );
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, amount_cents INTEGER NOT NULL,
      date TEXT NOT NULL, category_id INTEGER, account_id INTEGER, note TEXT NOT NULL,
      recurring_id INTEGER, transfer_id INTEGER, bank_ref TEXT NOT NULL DEFAULT '',
      investment_trade_id INTEGER
    );
    CREATE UNIQUE INDEX idx_tx_investment_trade ON transactions(investment_trade_id);
    INSERT INTO accounts (id, name, archived) VALUES (3, 'Fineco', 0);
    INSERT INTO assets (id, symbol) VALUES (4, 'SWDA.MI');
  `);
  return db;
}

function acquisto(
  overrides: Partial<OperazioneInvestimentoInput> = {},
): OperazioneInvestimentoInput {
  return {
    id: null,
    assetId: 4,
    side: "buy",
    quantity: 5,
    unitPrice: 125.98,
    fee: 0,
    date: "2026-08-21",
    note: "Acquisto Fineco",
    accountId: 3,
    ...overrides,
  };
}

test("il controvalore comprende commissioni e centesimi", () => {
  assert.equal(controvaloreAcquistoCents(6, 126, 2.95), 75895);
});

test("un acquisto pagato da Fineco crea una sola uscita collegata", () => {
  const db = database();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  const movement = db
    .prepare(
      `SELECT kind, amount_cents, date, account_id, note, bank_ref, investment_trade_id
         FROM transactions WHERE investment_trade_id = ?`,
    )
    .get(tradeId) as Record<string, string | number | null>;

  assert.equal(movement.kind, "expense");
  assert.equal(movement.amount_cents, 62990);
  assert.equal(movement.date, "2026-08-21");
  assert.equal(movement.account_id, 3);
  assert.equal(movement.note, "Acquisto SWDA.MI");
  assert.equal(movement.bank_ref, "");
  assert.equal(movement.investment_trade_id, tradeId);
});

test("modificare l'acquisto aggiorna l'uscita senza perdere il riferimento bancario", () => {
  const db = database();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  db.prepare("INSERT INTO accounts (id, name, archived) VALUES (4, 'Conto secondario', 0)").run();
  db.prepare(
    "UPDATE transactions SET bank_ref = 'fineco-ordine-1' WHERE investment_trade_id = ?",
  ).run(tradeId);
  salvaOperazioneInvestimento(
    db,
    acquisto({
      id: tradeId,
      quantity: 6,
      unitPrice: 126,
      fee: 2.95,
      date: "2026-08-22",
      accountId: 4,
    }),
  );
  const rows = db
    .prepare(
      `SELECT amount_cents, date, account_id, note, bank_ref
         FROM transactions WHERE investment_trade_id = ?`,
    )
    .all(tradeId) as Array<{
    amount_cents: number;
    date: string;
    account_id: number;
    note: string;
    bank_ref: string;
  }>;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount_cents, 75895);
  assert.equal(rows[0].date, "2026-08-22");
  assert.equal(rows[0].account_id, 4);
  assert.equal(rows[0].note, "Acquisto SWDA.MI");
  assert.equal(rows[0].bank_ref, "fineco-ordine-1");
});

test("un acquisto senza conto resta un'operazione di portafoglio valida", () => {
  const db = database();
  salvaOperazioneInvestimento(db, acquisto({ accountId: null }));
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM trades").get() as { n: number }).n, 1);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n, 0);
});

test("una vendita non crea movimenti di conto automatici", () => {
  const db = database();
  salvaOperazioneInvestimento(db, acquisto({ side: "sell" }));
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM trades").get() as { n: number }).n, 1);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n, 0);
});

test("un conto non valido annulla anche la creazione dell'acquisto", () => {
  const db = database();
  assert.throws(
    () => salvaOperazioneInvestimento(db, acquisto({ accountId: 999 })),
    /conto scelto non è disponibile/i,
  );
  db.prepare("INSERT INTO accounts (id, name, archived) VALUES (5, 'Archiviato', 1)").run();
  assert.throws(
    () => salvaOperazioneInvestimento(db, acquisto({ accountId: 5 })),
    /conto scelto non è disponibile/i,
  );
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM trades").get() as { n: number }).n, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n, 0);
});

test("togliere il conto elimina l'uscita collegata", () => {
  const db = database();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  salvaOperazioneInvestimento(db, acquisto({ id: tradeId, accountId: null }));
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n, 0);
});

test("cancellare l'acquisto cancella anche il suo movimento", () => {
  const db = database();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  eliminaOperazioneInvestimento(db, tradeId);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM trades").get() as { n: number }).n, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n, 0);
});

test("cancellare il titolo non lascia movimenti di conto orfani", () => {
  const db = database();
  salvaOperazioneInvestimento(db, acquisto());
  eliminaTitoloConMovimenti(db, 4);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM assets").get() as { n: number }).n, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM trades").get() as { n: number }).n, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n, 0);
});

test("quando arriva dalla banca si abbina senza perdere il collegamento all'acquisto", () => {
  const db = database();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  const candidate = db
    .prepare(
      `SELECT id, kind, amount_cents, date
         FROM transactions WHERE account_id = 3 AND bank_ref = ''`,
    )
    .all() as Array<{ id: number; kind: string; amount_cents: number; date: string }>;
  const transactionId = stessoMovimento(
    { centesimi: -62990, data: "2026-08-22" },
    candidate,
  );
  assert.notEqual(transactionId, null);

  db.prepare("UPDATE transactions SET bank_ref = ?, date = ? WHERE id = ?").run(
    "fineco-ordine-1",
    "2026-08-22",
    transactionId,
  );
  const movement = db
    .prepare("SELECT bank_ref, investment_trade_id FROM transactions WHERE id = ?")
    .get(transactionId!) as { bank_ref: string; investment_trade_id: number | null };
  assert.equal(movement.bank_ref, "fineco-ordine-1");
  assert.equal(movement.investment_trade_id, tradeId);
});

test("le Server Action delegano al dominio e proteggono il movimento collegato", () => {
  const source = readFileSync(new URL("../lib/actions.ts", import.meta.url), "utf8");
  assert.match(source, /salvaOperazioneInvestimento\(getDb\(\),/);
  assert.match(source, /eliminaOperazioneInvestimento\(getDb\(\), id\)/);
  assert.match(source, /eliminaTitoloConMovimenti\(getDb\(\), id\)/);
  assert.match(
    source,
    /Questo movimento si modifica dalla relativa operazione in Investimenti\./,
  );
});

test("il ripristino conserva il collegamento investimento-conto", async () => {
  // Prima si controllava leggendo il testo del codice di ripristino. Ora si
  // prova davvero: backup, si svuota, si ripristina, e il collegamento c'è.
  const { esportaTutto, ripristinaTutto } = await import("../lib/backup.ts");
  const db = database();
  db.prepare(
    `INSERT INTO transactions (kind, amount_cents, date, account_id, note, investment_trade_id)
     VALUES ('expense', 62990, '2026-08-21', 3, 'Acquisto SWDA.MI', 74)`,
  ).run();
  const copia = JSON.parse(JSON.stringify(esportaTutto(db)));
  db.exec("DELETE FROM transactions");
  ripristinaTutto(db, copia);
  const r = db
    .prepare("SELECT investment_trade_id FROM transactions WHERE note = 'Acquisto SWDA.MI'")
    .get() as { investment_trade_id: number } | undefined;
  assert.equal(r?.investment_trade_id, 74);
});

test("l'investimento riduce il conto ma non conta come consumo", () => {
  const db = database();
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, category_id, account_id, note, transfer_id, investment_trade_id)
     VALUES
       ('expense', 1000, '2026-08-15', NULL, 3, 'Spesa vera', NULL, NULL),
       ('expense', 62990, '2026-08-21', NULL, 3, 'Acquisto SWDA.MI', NULL, 74)`,
  ).run();

  const consumo = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS totale
         FROM transactions
        WHERE kind = 'expense' AND ${condizioneConsumi()}`,
    )
    .get() as { totale: number };
  const flussoConto = db
    .prepare(
      `SELECT COALESCE(
                SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE -amount_cents END),
                0
              ) AS totale
         FROM transactions`,
    )
    .get() as { totale: number };

  assert.equal(consumo.totale, 1000);
  assert.equal(flussoConto.totale, -63990);
  assert.equal(eConsumo({ transfer_id: null, investment_trade_id: null }), true);
  assert.equal(eConsumo({ transfer_id: null, investment_trade_id: 74 }), false);
});

test("tutte le viste di consumo usano la stessa regola patrimoniale", () => {
  const queries = readFileSync(new URL("../lib/queries.ts", import.meta.url), "utf8");
  const liquidita = readFileSync(new URL("../lib/liquidita.ts", import.meta.url), "utf8");
  const movimenti = readFileSync(new URL("../app/movimenti/page.tsx", import.meta.url), "utf8");

  assert.ok((queries.match(/condizioneConsumi\(/g) ?? []).length >= 4);
  assert.ok((liquidita.match(/condizioneConsumi\(/g) ?? []).length >= 2);
  // Movimenti non somma più per conto suo: usa la stessa query delle altre
  // somme. Una somma fatta in pagina è come si erano persi i resi.
  assert.match(movimenti, /getTotaliMovimenti\(/);
  assert.doesNotMatch(movimenti, /\.reduce\(\(s, t\) => s \+ t\.amount_cents/);
  assert.match(queries, /export function getTotaliMovimenti[\s\S]*?FROM \$\{CONSUMI\}/);
  assert.doesNotMatch(queries, /NO_GIROCONTI/);
});

test("preseleziona il conto soltanto con un unico collegamento Fineco", async () => {
  const db = database();
  db.prepare("INSERT INTO bank_links (id, banca, session_id) VALUES (1, 'FinecoBank', 'sessione')").run();
  db.prepare(
    `INSERT INTO bank_accounts (id, link_id, uid, valuta, account_id)
     VALUES (3, 1, 'fineco-eur', 'EUR', 3)`,
  ).run();
  const modulo = await import("../lib/investimenti-conti.ts");
  assert.equal("contoFinecoUnivoco" in modulo, true);
  const trovaFineco = (modulo as typeof modulo & {
    contoFinecoUnivoco(database: DatabaseSync): number | null;
  }).contoFinecoUnivoco;
  assert.equal(trovaFineco(db), 3);

  db.prepare("INSERT INTO accounts (id, name, archived) VALUES (4, 'Fineco 2', 0)").run();
  db.prepare(
    `INSERT INTO bank_accounts (id, link_id, uid, valuta, account_id)
     VALUES (4, 1, 'fineco-eur-2', 'EUR', 4)`,
  ).run();
  assert.equal(trovaFineco(db), null);
});

test("i movimenti espongono il titolo dell'investimento collegato", () => {
  const source = readFileSync(new URL("../lib/queries.ts", import.meta.url), "utf8");
  assert.match(source, /it\.asset_id AS investment_asset_id/);
  assert.match(source, /ia\.symbol AS investment_symbol/);
  assert.match(source, /LEFT JOIN trades it ON it\.id = t\.investment_trade_id/);
  assert.match(source, /LEFT JOIN assets ia ON ia\.id = it\.asset_id/);
});
