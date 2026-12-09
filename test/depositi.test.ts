import assert from "node:assert/strict";
import { test } from "node:test";
import { bonificoDelDeposito } from "../lib/depositi.ts";
import { depositiEuro } from "../lib/kraken-regole.ts";

const deposito = { data: "2026-12-05", centesimi: 150000 };

test("il bonifico da 1.500 € pubblicato due giorni dopo si riconosce", () => {
  // Il caso vero: partito il 5, Buddybank lo scrive il 7.
  assert.equal(
    bonificoDelDeposito(deposito, [
      { chiave: "t496", data: "2026-12-07", centesimi: 150000 },
      { chiave: "t480", data: "2026-12-05", centesimi: 499 },
    ]),
    "t496",
  );
});

test("cifra diversa o troppo lontano: niente", () => {
  assert.equal(bonificoDelDeposito(deposito, [{ chiave: "a", data: "2026-12-05", centesimi: 149900 }]), null);
  assert.equal(bonificoDelDeposito(deposito, [{ chiave: "a", data: "2026-12-15", centesimi: 150000 }]), null);
});

test("due bonifici uguali: nel dubbio non si sceglie", () => {
  assert.equal(
    bonificoDelDeposito(deposito, [
      { chiave: "a", data: "2026-12-05", centesimi: 150000 },
      { chiave: "b", data: "2026-12-06", centesimi: 150000 },
    ]),
    null,
  );
});

test("dal registro di Kraken si prendono solo i bonifici in euro in entrata", () => {
  const t = Date.parse("2026-12-05T03:10:00Z") / 1000;
  assert.deepEqual(
    depositiEuro([
      { refid: "D1", time: t, type: "deposit", asset: "ZEUR", amount: "1500.0000", fee: "0" },
      { refid: "D2", time: t, type: "deposit", asset: "XXBT", amount: "0.01", fee: "0" },
      { refid: "T1", time: t, type: "trade", asset: "ZEUR", amount: "-705.0000", fee: "0" },
    ]),
    [{ rif: "kraken:D1", data: "2026-12-05", centesimi: 150000 }],
  );
});
