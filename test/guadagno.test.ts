import assert from "node:assert/strict";
import { test } from "node:test";
import { puntiGuadagno, quotaZero, riassuntoGuadagno } from "../lib/guadagno.ts";

const f = (date: string, invested: number, market_value: number) => ({ date, invested, market_value });

test("il guadagno di un giorno è valore meno costo", () => {
  const p = puntiGuadagno([f("2026-09-22", 6000, 7443)]);
  assert.equal(p[0].v, 1443);
  assert.equal(p[0].costato, 6000);
});

test("il giorno con l'app vuota non è un guadagno di zero", () => {
  assert.equal(puntiGuadagno([f("2026-08-03", 0, 0), f("2026-08-04", 6287.75, 5865.18)]).length, 1);
});

test("i punti escono in ordine di data anche se arrivano mescolati", () => {
  const p = puntiGuadagno([f("2026-11-18", 100, 90), f("2026-08-10", 100, 110)]);
  assert.deepEqual(p.map((x) => x.data), ["2026-08-10", "2026-11-18"]);
});

test("oggi, un mese fa, il punto più alto e il più basso", () => {
  const p = puntiGuadagno([
    f("2026-08-10", 6000, 5501),
    f("2026-09-22", 6000, 7443),
    f("2026-10-17", 8000, 9102),
    f("2026-10-20", 8000, 9050),
    f("2026-11-18", 8384, 8256),
  ]);
  const r = riassuntoGuadagno(p)!;
  assert.equal(r.oggi.data, "2026-11-18");
  // Il 18 ottobre non c'è: si prende il giorno prima più vicino.
  assert.equal(r.unMeseFa?.data, "2026-10-17");
  assert.equal(r.massimo.data, "2026-09-22");
  assert.equal(r.minimo.data, "2026-08-10");
});

test("con meno di un mese di storia, «un mese fa» non si inventa", () => {
  const p = puntiGuadagno([f("2026-11-10", 100, 110), f("2026-11-18", 100, 90)]);
  assert.equal(riassuntoGuadagno(p)?.unMeseFa, null);
  assert.equal(riassuntoGuadagno([]), null);
});

test("lo zero del grafico cade dove deve, per cambiare colore", () => {
  const sopraESotto = puntiGuadagno([f("2026-11-01", 100, 300), f("2026-11-02", 100, 0)]);
  // da +200 a −100: lo zero sta a due terzi dall'alto
  assert.ok(Math.abs(quotaZero(sopraESotto) - 2 / 3) < 1e-9);
  assert.equal(quotaZero(puntiGuadagno([f("2026-11-01", 100, 150)])), 1);
  assert.equal(quotaZero(puntiGuadagno([f("2026-11-01", 100, 50)])), 0);
});
