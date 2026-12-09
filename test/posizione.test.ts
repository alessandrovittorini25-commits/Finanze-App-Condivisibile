import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPosition } from "../lib/posizione.ts";
import type { Trade } from "../lib/types.ts";

let n = 0;
const op = (o: Partial<Trade>): Trade => ({
  id: ++n, asset_id: 2, side: "buy", quantity: 0, unit_price: 0, fee: 0,
  date: "2026-11-01", note: "", escluso_fisco: 0, ricompensa: 0, created_at: "", ...o,
});

test("il costo medio di sempre non cambia", () => {
  const p = buildPosition([
    op({ quantity: 1, unit_price: 100 }),
    op({ quantity: 1, unit_price: 200, date: "2026-11-02" }),
    op({ side: "sell", quantity: 1, unit_price: 300, date: "2026-11-03" }),
  ]);
  assert.equal(p.quantity, 1);
  assert.equal(p.invested, 150);
  assert.equal(p.realized, 150);
  assert.equal(p.regalato, 0);
});

test("una ricompensa fa parte del costo, ma si sa che è un regalo", () => {
  const p = buildPosition([
    op({ quantity: 0.004, unit_price: 50000, fee: 1 }),
    op({ quantity: 0.001, unit_price: 50000, ricompensa: 1, date: "2026-11-18" }),
  ]);
  assert.equal(p.invested, 251);
  assert.equal(p.regalato, 50);
});

test("vendendo, la parte regalata scende in proporzione come il resto", () => {
  // Metà dei bitcoin venduti: se ne va metà del costo, e metà del regalo.
  const p = buildPosition([
    op({ quantity: 0.003, unit_price: 50000 }),
    op({ quantity: 0.001, unit_price: 50000, ricompensa: 1, date: "2026-11-02" }),
    op({ side: "sell", quantity: 0.002, unit_price: 60000, date: "2026-11-03" }),
  ]);
  assert.ok(Math.abs(p.invested - 100) < 1e-9);
  assert.ok(Math.abs(p.regalato - 25) < 1e-9);
});

test("una commissione di rete a prezzo zero toglie un pezzetto anche del regalo", () => {
  const p = buildPosition([
    op({ quantity: 0.001, unit_price: 50000, ricompensa: 1 }),
    op({ side: "sell", quantity: 0.0001, unit_price: 0, escluso_fisco: 1, date: "2026-11-02" }),
  ]);
  assert.ok(Math.abs(p.regalato - 45) < 1e-9);
  assert.ok(Math.abs(p.invested - 45) < 1e-9);
});

test("venduto tutto, non resta né costo né regalo", () => {
  const p = buildPosition([
    op({ quantity: 0.001, unit_price: 50000, ricompensa: 1 }),
    op({ side: "sell", quantity: 0.001, unit_price: 60000, date: "2026-11-02" }),
  ]);
  assert.equal(p.quantity, 0);
  assert.equal(p.invested, 0);
  assert.equal(p.regalato, 0);
});
