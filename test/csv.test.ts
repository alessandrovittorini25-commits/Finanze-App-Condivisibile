import assert from "node:assert/strict";
import { test } from "node:test";
import { cellaCsv } from "../lib/csv.ts";

test("una descrizione che sembra una formula resta testo", () => {
  assert.equal(cellaCsv("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
  assert.equal(cellaCsv("+39 333"), "'+39 333");
  assert.equal(cellaCsv("@negozio"), "'@negozio");
});

test("numeri e testi normali restano come sono", () => {
  assert.equal(cellaCsv("-12,50"), "-12,50");
  assert.equal(cellaCsv(-3), "-3");
  assert.equal(cellaCsv("Esselunga; Milano"), '"Esselunga; Milano"');
  assert.equal(cellaCsv("Bar"), "Bar");
});
