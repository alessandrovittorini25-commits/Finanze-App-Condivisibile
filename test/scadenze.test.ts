import assert from "node:assert/strict";
import { test } from "node:test";
import { permessiInScadenza } from "../lib/scadenze.ts";

const oggi = "2026-11-24";

test("un permesso lontano non si nomina", () => {
  assert.deepEqual(permessiInScadenza([{ banca: "Fineco", validoFino: "2027-02-02" }], oggi), []);
});

test("entro due settimane si avvisa, coi giorni che mancano", () => {
  assert.deepEqual(permessiInScadenza([{ banca: "Fineco", validoFino: "2026-12-08" }], oggi), [
    { banca: "Fineco", validoFino: "2026-12-08", giorni: 14 },
  ]);
  assert.deepEqual(permessiInScadenza([{ banca: "Fineco", validoFino: "2026-12-09" }], oggi), []);
});

test("uno già scaduto si dice ancora, ed è il primo", () => {
  const r = permessiInScadenza(
    [
      { banca: "Fineco", validoFino: "2026-12-01" },
      { banca: "Buddy Bank", validoFino: "2026-11-20" },
    ],
    oggi,
  );
  assert.deepEqual(r.map((x) => [x.banca, x.giorni]), [["Buddy Bank", -4], ["Fineco", 7]]);
});

test("la stessa banca con due conti e lo stesso permesso compare una volta", () => {
  const r = permessiInScadenza(
    [
      { banca: "Revolut", validoFino: "2026-12-01" },
      { banca: "Revolut", validoFino: "2026-12-01" },
    ],
    oggi,
  );
  assert.equal(r.length, 1);
});

test("una data mancante o storta non fa partire niente", () => {
  assert.deepEqual(
    permessiInScadenza([{ banca: "X", validoFino: "" }, { banca: "Y", validoFino: "boh" }], oggi),
    [],
  );
});
