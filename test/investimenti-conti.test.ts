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
    CREATE TABLE bank_inbox (
      riferimento TEXT PRIMARY KEY, bank_account_id INTEGER NOT NULL,
      data TEXT NOT NULL, descrizione TEXT NOT NULL DEFAULT '', centesimi INTEGER NOT NULL,
      categoria_id INTEGER, sospeso INTEGER NOT NULL DEFAULT 0,
      duplicato INTEGER NOT NULL DEFAULT 0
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

test("modificare il trade conserva nota e categoria del movimento Fineco", () => {
  const db = database();
  db.prepare("INSERT INTO accounts (id, name, archived) VALUES (4, 'Conto secondario', 0)").run();
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, category_id, account_id, note, bank_ref, investment_trade_id)
     VALUES
       ('expense', 62990, '2026-08-22', 9, 3, 'Ordine titoli Fineco',
        'fineco-dettagli-1', NULL)`,
  ).run();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());

  salvaOperazioneInvestimento(
    db,
    acquisto({
      id: tradeId,
      quantity: 6,
      unitPrice: 126,
      fee: 2.95,
      date: "2026-08-23",
      accountId: 4,
    }),
  );
  const movimento = db
    .prepare(
      `SELECT amount_cents, date, account_id, note, category_id, bank_ref
         FROM transactions WHERE investment_trade_id = ?`,
    )
    .get(tradeId) as {
    amount_cents: number;
    date: string;
    account_id: number;
    note: string;
    category_id: number | null;
    bank_ref: string;
  };

  assert.equal(movimento.amount_cents, 75895);
  assert.equal(movimento.date, "2026-08-23");
  assert.equal(movimento.account_id, 4);
  assert.equal(movimento.note, "Ordine titoli Fineco");
  assert.equal(movimento.category_id, 9);
  assert.equal(movimento.bank_ref, "fineco-dettagli-1");
});

test("modificare il trade ripristina i dettagli generici del movimento sintetico", () => {
  const db = database();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  db.prepare(
    `UPDATE transactions
        SET note = 'Dettaglio provvisorio', category_id = 9
      WHERE investment_trade_id = ?`,
  ).run(tradeId);

  salvaOperazioneInvestimento(
    db,
    acquisto({ id: tradeId, quantity: 6, unitPrice: 126, fee: 2.95 }),
  );
  const movimento = db
    .prepare("SELECT note, category_id, bank_ref FROM transactions WHERE investment_trade_id = ?")
    .get(tradeId) as { note: string; category_id: number | null; bank_ref: string };

  assert.equal(movimento.note, "Acquisto SWDA.MI");
  assert.equal(movimento.category_id, null);
  assert.equal(movimento.bank_ref, "");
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

test("una banca confermata prima dell'acquisto diventa la sua unica uscita", () => {
  const db = database();
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, category_id, account_id, note, bank_ref, investment_trade_id)
     VALUES ('expense', 62990, '2026-08-22', NULL, 3, 'Addebito Fineco', 'fineco-prima-1', NULL)`,
  ).run();

  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  const righe = db
    .prepare(
      `SELECT bank_ref, investment_trade_id
         FROM transactions WHERE account_id = 3 AND amount_cents = 62990`,
    )
    .all() as Array<{ bank_ref: string; investment_trade_id: number | null }>;

  assert.equal(righe.length, 1);
  assert.equal(righe[0].bank_ref, "fineco-prima-1");
  assert.equal(righe[0].investment_trade_id, tradeId);
});

test("cancellare un acquisto non cancella l'addebito arrivato dalla banca", () => {
  const db = database();
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, account_id, note, bank_ref, investment_trade_id)
     VALUES ('expense', 62990, '2026-08-22', 3, 'Addebito Fineco', 'fineco-da-conservare-1', NULL)`,
  ).run();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());

  eliminaOperazioneInvestimento(db, tradeId);
  const movimento = db
    .prepare("SELECT bank_ref, investment_trade_id FROM transactions")
    .get() as { bank_ref: string; investment_trade_id: number | null } | undefined;

  assert.ok(movimento, "l'addebito bancario deve restare nell'archivio");
  assert.equal(movimento.bank_ref, "fineco-da-conservare-1");
  assert.equal(movimento.investment_trade_id, null);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM trades").get() as { n: number }).n, 0);
});

test("trasformare l'acquisto in vendita sgancia senza cancellare l'addebito bancario", () => {
  const db = database();
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, account_id, note, bank_ref, investment_trade_id)
     VALUES ('expense', 62990, '2026-08-22', 3, 'Addebito Fineco', 'fineco-da-conservare-2', NULL)`,
  ).run();
  const tradeId = salvaOperazioneInvestimento(db, acquisto());

  salvaOperazioneInvestimento(db, acquisto({ id: tradeId, side: "sell", accountId: null }));
  const movimento = db
    .prepare("SELECT bank_ref, investment_trade_id FROM transactions")
    .get() as { bank_ref: string; investment_trade_id: number | null } | undefined;

  assert.ok(movimento, "il cambio lato non deve cancellare l'addebito bancario");
  assert.equal(movimento.bank_ref, "fineco-da-conservare-2");
  assert.equal(movimento.investment_trade_id, null);
});

test("cancellare il titolo sgancia gli addebiti bancari ma elimina quelli sintetici", () => {
  const db = database();
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, account_id, note, bank_ref, investment_trade_id)
     VALUES ('expense', 62990, '2026-08-22', 3, 'Addebito Fineco', 'fineco-da-conservare-3', NULL)`,
  ).run();
  salvaOperazioneInvestimento(db, acquisto());

  eliminaTitoloConMovimenti(db, 4);
  const movimento = db
    .prepare("SELECT bank_ref, investment_trade_id FROM transactions")
    .get() as { bank_ref: string; investment_trade_id: number | null } | undefined;

  assert.ok(movimento, "l'eliminazione del titolo non deve cancellare l'addebito bancario");
  assert.equal(movimento.bank_ref, "fineco-da-conservare-3");
  assert.equal(movimento.investment_trade_id, null);
});

test("un addebito Fineco ancora in inbox viene riconciliato dall'acquisto", () => {
  const db = database();
  db.prepare("INSERT INTO bank_links (id, banca, session_id) VALUES (1, 'FinecoBank', 'sessione')").run();
  db.prepare(
    `INSERT INTO bank_accounts (id, link_id, uid, valuta, account_id)
     VALUES (30, 1, 'fineco-eur', 'EUR', 3)`,
  ).run();
  db.prepare(
    `INSERT INTO bank_inbox
       (riferimento, bank_account_id, data, descrizione, centesimi, sospeso, duplicato)
     VALUES ('fineco-inbox-1', 30, '2026-08-22', 'Acquisto titoli', -62990, 0, 0)`,
  ).run();

  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  const movimento = db
    .prepare("SELECT bank_ref, investment_trade_id FROM transactions")
    .get() as { bank_ref: string; investment_trade_id: number | null };

  assert.equal(movimento.bank_ref, "fineco-inbox-1");
  assert.equal(movimento.investment_trade_id, tradeId);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM bank_inbox").get() as { n: number }).n, 0);
});

test("due addebiti bancari plausibili non vengono scelti automaticamente", () => {
  const db = database();
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, account_id, note, bank_ref, investment_trade_id)
     VALUES
       ('expense', 62990, '2026-08-20', 3, 'Primo addebito', 'fineco-ambiguo-1', NULL),
       ('expense', 62990, '2026-08-22', 3, 'Secondo addebito', 'fineco-ambiguo-2', NULL)`,
  ).run();

  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  const bancari = db
    .prepare("SELECT investment_trade_id FROM transactions WHERE bank_ref <> '' ORDER BY id")
    .all() as Array<{ investment_trade_id: number | null }>;
  const collegato = db
    .prepare("SELECT bank_ref FROM transactions WHERE investment_trade_id = ?")
    .get(tradeId) as { bank_ref: string };

  assert.deepEqual(bancari.map((riga) => riga.investment_trade_id), [null, null]);
  assert.equal(collegato.bank_ref, "");
});

test("conto importo o data non corrispondenti non vengono collegati", () => {
  const db = database();
  db.prepare("INSERT INTO accounts (id, name, archived) VALUES (4, 'Altro conto', 0)").run();
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, account_id, note, bank_ref, investment_trade_id)
     VALUES
       ('expense', 62990, '2026-08-21', 4, 'Conto diverso', 'fineco-altro-conto', NULL),
       ('expense', 60000, '2026-08-21', 3, 'Importo diverso', 'fineco-altro-importo', NULL),
       ('expense', 62990, '2026-07-01', 3, 'Data diversa', 'fineco-altra-data', NULL)`,
  ).run();

  const tradeId = salvaOperazioneInvestimento(db, acquisto());
  const collegato = db
    .prepare("SELECT bank_ref FROM transactions WHERE investment_trade_id = ?")
    .get(tradeId) as { bank_ref: string };
  const bancariCollegati = db.prepare(
    "SELECT COUNT(*) AS n FROM transactions WHERE bank_ref <> '' AND investment_trade_id IS NOT NULL",
  ).get() as { n: number };

  assert.equal(collegato.bank_ref, "");
  assert.equal(bancariCollegati.n, 0);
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

test("il ripristino conserva il collegamento investimento-conto", () => {
  const source = readFileSync(new URL("../lib/actions.ts", import.meta.url), "utf8");
  assert.match(
    source,
    /INSERT INTO transactions \(id, kind, amount_cents, date, category_id, account_id, note,\s*recurring_id, transfer_id, bank_ref, investment_trade_id\)/s,
  );
  assert.match(
    source,
    /t\.investment_trade_id == null \? null : Number\(t\.investment_trade_id\)/,
  );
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
  assert.ok((movimenti.match(/eConsumo\(/g) ?? []).length >= 2);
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
