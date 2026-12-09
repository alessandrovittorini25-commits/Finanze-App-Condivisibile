import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { esportaTutto, ripristinaTutto, tabelleDelBackup } from "../lib/backup.ts";

/** Un pezzo dello schema vero: quanto basta per avere collegamenti fra tabelle. */
function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, iban TEXT NOT NULL DEFAULT '');
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, amount_cents INTEGER NOT NULL,
      account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      bloccato INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE rimborsi_collegati (
      rimborso_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      acquisto_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      PRIMARY KEY (rimborso_id, acquisto_id)
    );
    CREATE TABLE wallets (id INTEGER PRIMARY KEY, address TEXT NOT NULL);
    CREATE TABLE quote_cache (key TEXT PRIMARY KEY, price_eur REAL);

    INSERT INTO accounts VALUES (1, 'Fineco', 'IT00'), (2, 'Kraken', 'DE10');
    INSERT INTO categories VALUES (5, 'Shopping'), (6, 'Rimborsi');
    INSERT INTO transactions VALUES (10, 'expense', 9599, 1, 5, 1), (11, 'income', 9599, 1, 6, 0);
    INSERT INTO rimborsi_collegati VALUES (11, 10);
    INSERT INTO wallets VALUES (1, 'bc1qxyz');
    INSERT INTO quote_cache VALUES ('crypto:bitcoin', 58000);
  `);
  return db;
}

const tutto = (db: DatabaseSync, t: string) =>
  (db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all() as object[]).map((r) => ({ ...r }));

test("il backup contiene tutte le tabelle, tranne la cache dei prezzi", () => {
  const b = esportaTutto(database());
  assert.deepEqual(Object.keys(b.tabelle).sort(), [
    "accounts",
    "categories",
    "rimborsi_collegati",
    "transactions",
    "wallets",
  ]);
  assert.equal(b.versione, 2);
});

test("andata e ritorno: dopo il ripristino il database è identico", () => {
  const db = database();
  const prima = esportaTutto(db);
  db.exec("DELETE FROM rimborsi_collegati; UPDATE transactions SET bloccato = 0; DELETE FROM wallets;");
  db.exec("INSERT INTO accounts VALUES (3, 'Nuovo', '')");

  const esito = ripristinaTutto(db, JSON.parse(JSON.stringify(prima)));
  assert.equal(esito.tabelle, 5);
  for (const t of Object.keys(prima.tabelle)) assert.deepEqual(tutto(db, t), prima.tabelle[t], t);
  // Quello che oggi si perdeva: il collegamento del reso, il lucchetto, l'IBAN.
  assert.deepEqual(tutto(db, "rimborsi_collegati"), [{ rimborso_id: 11, acquisto_id: 10 }]);
  assert.equal((tutto(db, "transactions")[0] as { bloccato: number }).bloccato, 1);
});

test("un backup di prima, con le tabelle in cima al file, si legge ancora", () => {
  const db = database();
  const vecchio = {
    app: "finanze",
    versione: 1,
    accounts: [{ id: 1, name: "Fineco" }],
    categories: [{ id: 5, name: "Shopping" }],
    transactions: [{ id: 10, kind: "expense", amount_cents: 1000, account_id: 1, category_id: 5 }],
  };
  ripristinaTutto(db, vecchio);
  assert.deepEqual(tutto(db, "accounts"), [{ id: 1, name: "Fineco", iban: "" }]);
  // Le tabelle che il backup vecchio non conosceva restano come sono.
  assert.deepEqual(tutto(db, "wallets"), [{ id: 1, address: "bc1qxyz" }]);
});

test("una colonna che oggi non c'è più si ignora, una che manca prende il valore di partenza", () => {
  const db = database();
  ripristinaTutto(db, {
    tabelle: {
      accounts: [{ id: 1, name: "Fineco", colonna_sparita: "x" }],
      categories: [],
      transactions: [],
    },
  });
  assert.deepEqual(tutto(db, "accounts"), [{ id: 1, name: "Fineco", iban: "" }]);
});

test("un backup incoerente non entra, e i dati di prima restano", () => {
  const db = database();
  const prima = esportaTutto(db);
  assert.throws(() =>
    ripristinaTutto(db, {
      tabelle: {
        accounts: [{ id: 1, name: "Fineco" }],
        categories: [],
        // Un movimento su un conto che non c'è: al controllo finale salta tutto.
        transactions: [{ id: 10, kind: "expense", amount_cents: 1000, account_id: 99 }],
      },
    }),
  );
  for (const t of Object.keys(prima.tabelle)) assert.deepEqual(tutto(db, t), prima.tabelle[t], t);
});

test("un file qualunque non è un backup", () => {
  assert.equal(tabelleDelBackup(null), null);
  assert.equal(tabelleDelBackup({ ciao: 1 }), null);
  assert.equal(tabelleDelBackup({ tabelle: { accounts: [] } }), null);
  assert.throws(() => ripristinaTutto(database(), { ciao: 1 }), /non sembra un backup/);
});

test("il PIN non esce nel backup e un ripristino non lo cambia", () => {
  const db = database();
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO settings VALUES ('pin_hash', 'mio'), ('pin_sessione', 's1'), ('banca_esito', 'ok');`);
  const b = esportaTutto(db);
  assert.deepEqual(b.tabelle.settings, [{ key: "banca_esito", value: "ok" }]);

  // Un backup (vecchio o manomesso) che si porta dietro un altro PIN.
  b.tabelle.settings.push({ key: "pin_hash", value: "altro" }, { key: "pin_sessione", value: "s2" });
  ripristinaTutto(db, JSON.parse(JSON.stringify(b)));
  assert.deepEqual(tutto(db, "settings"), [
    { key: "banca_esito", value: "ok" },
    { key: "pin_hash", value: "mio" },
    { key: "pin_sessione", value: "s1" },
  ]);
});
