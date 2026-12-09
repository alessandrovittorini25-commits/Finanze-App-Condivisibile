import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { riprendiConti, togliCollegamentiVuoti } from "../lib/ricollega.ts";

/** Fineco com'è davvero: un IBAN, quattro valute, solo l'euro abbinato. */
function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE bank_links (id INTEGER PRIMARY KEY, banca TEXT, session_id TEXT NOT NULL DEFAULT '', valido_fino TEXT);
    CREATE TABLE bank_accounts (
      id INTEGER PRIMARY KEY, link_id INTEGER NOT NULL REFERENCES bank_links(id) ON DELETE CASCADE,
      uid TEXT NOT NULL UNIQUE, iban TEXT NOT NULL DEFAULT '', valuta TEXT NOT NULL DEFAULT 'EUR',
      account_id INTEGER, dal TEXT NOT NULL DEFAULT '', ultimo_sync TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE bank_inbox (riferimento TEXT PRIMARY KEY,
      bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE);
    INSERT INTO bank_links VALUES (5, 'FinecoBank', 'vecchia', '2027-02-02'), (9, 'FinecoBank', 'nuova', '2027-08-01');
    INSERT INTO bank_accounts VALUES
      (2, 5, 'u-chf', 'IT01', 'CHF', NULL, '', ''),
      (3, 5, 'u-eur', 'IT01', 'EUR', 3, '2026-09-15', '2026-11-24'),
      (4, 5, 'u-gbp', 'IT01', 'GBP', NULL, '', '');
    INSERT INTO bank_inbox VALUES ('r1', 3);
  `);
  return db;
}

const riga = (db: DatabaseSync, id: number) =>
  ({ ...(db.prepare("SELECT * FROM bank_accounts WHERE id = ?").get(id) as object) }) as Record<string, unknown>;

test("rinnovando, il conto vecchio prende il codice nuovo e tiene tutto il resto", () => {
  const db = database();
  const n = riprendiConti(db, 9, [
    { uid: 'n-eur', iban: 'IT01', valuta: 'EUR' },
    { uid: 'n-chf', iban: 'IT01', valuta: 'CHF' },
  ]);
  assert.equal(n, 2);
  assert.deepEqual(riga(db, 3), {
    id: 3, link_id: 9, uid: "n-eur", iban: "IT01", valuta: "EUR",
    account_id: 3, dal: "2026-09-15", ultimo_sync: "2026-11-24",
  });
  // Lo stesso IBAN in un'altra valuta resta un altro conto.
  assert.equal(riga(db, 2).uid, "n-chf");
  // Il movimento in attesa resta attaccato al conto.
  assert.equal((db.prepare("SELECT bank_account_id b FROM bank_inbox").get() as { b: number }).b, 3);

  // La sessione vecchia ha ancora la sterlina: non si tocca.
  togliCollegamentiVuoti(db, 9);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM bank_links").get() as { n: number }).n, 2);
  // Ricollegata anche quella, la sessione vecchia è vuota e se ne va.
  riprendiConti(db, 9, [{ uid: "n-gbp", iban: "IT01", valuta: "GBP" }]);
  togliCollegamentiVuoti(db, 9);
  assert.deepEqual(
    (db.prepare("SELECT id FROM bank_links").all() as Array<{ id: number }>).map((r) => r.id),
    [9],
  );
  assert.equal((db.prepare("SELECT COUNT(*) n FROM bank_inbox").get() as { n: number }).n, 1);
});

test("se la banca ridà lo stesso codice non cambia niente", () => {
  const db = database();
  assert.equal(riprendiConti(db, 9, [{ uid: "u-eur", iban: "IT01", valuta: "EUR" }]), 0);
  assert.equal(riga(db, 3).link_id, 5);
});

test("nel dubbio non si sceglie", () => {
  const db = database();
  // Due conti nuovi con lo stesso IBAN e la stessa valuta: quale sia quale non si sa.
  assert.equal(
    riprendiConti(db, 9, [
      { uid: "a", iban: "IT01", valuta: "EUR" },
      { uid: "b", iban: "IT01", valuta: "EUR" },
    ]),
    0,
  );
  // E senza IBAN non c'è niente su cui riconoscerlo.
  assert.equal(riprendiConti(db, 9, [{ uid: "c", iban: "", valuta: "EUR" }]), 0);
  assert.equal(riga(db, 3).uid, "u-eur");
});
