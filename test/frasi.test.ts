import assert from "node:assert/strict";
import { test } from "node:test";
import { interpreta } from "../lib/frasi.ts";

const CONTI = [
  { id: 1, name: "Buddybank" },
  { id: 2, name: "Contanti" },
  { id: 3, name: "Fineco" },
  { id: 4, name: "Revolut" },
  { id: 5, name: "Revolut 2" },
];

test("legge l'importo davanti o dietro alla descrizione", () => {
  assert.equal(interpreta("12 spesa").centesimi, -1200);
  assert.equal(interpreta("spesa 12").centesimi, -1200);
  assert.equal(interpreta("caffè 1,20").centesimi, -120);
  assert.equal(interpreta("pizza 12.50").centesimi, -1250);
});

test("il «+» dichiara un'entrata, le parole la fanno intuire", () => {
  assert.equal(interpreta("+200 rimborso").centesimi, 20000);
  assert.equal(interpreta("stipendio 1800").centesimi, 180000);
  assert.equal(interpreta("35 benzina").centesimi, -3500);
});

test("«regalo» resta un'uscita: quasi sempre è un regalo che compri", () => {
  assert.equal(interpreta("20 regalo compleanno").centesimi, -2000);
});

test("con più numeri vince quello con i decimali", () => {
  const r = interpreta("benzina 95 ottani 40,20");
  assert.equal(r.centesimi, -4020);
  assert.equal(r.descrizione, "benzina 95 ottani");
});

test("senza importo non inventa niente", () => {
  const r = interpreta("birra");
  assert.equal(r.centesimi, null);
  assert.equal(r.descrizione, "birra");
});

test("riconosce il conto e lo toglie dalla descrizione", () => {
  const r = interpreta("35 benzina revolut", CONTI);
  assert.equal(r.contoId, 4);
  assert.equal(r.descrizione, "benzina");
});

test("«Revolut 2» non viene scambiato per «Revolut»", () => {
  assert.equal(interpreta("50 cena revolut 2", CONTI).contoId, 5);
  assert.equal(interpreta("50 cena revolut", CONTI).contoId, 4);
});

test("il nome del conto deve essere una parola intera", () => {
  // «revolution» conteneva «revolut»: senza i confini finiva sul conto sbagliato.
  const r = interpreta("30 revolution farmacia", CONTI);
  assert.equal(r.contoId, null);
  assert.equal(r.descrizione, "revolution farmacia");
});

test("maiuscole e accenti non contano", () => {
  assert.equal(interpreta("18 taxi REVOLUT", CONTI).contoId, 4);
  assert.equal(interpreta("caffè 1,20 contanti", CONTI).descrizione, "caffè");
});

test("senza conto nominato non ne indovina uno", () => {
  assert.equal(interpreta("12 spesa", CONTI).contoId, null);
});

test("il simbolo dell'euro sparisce, in qualsiasi forma", () => {
  assert.equal(interpreta("€ 8 pranzo").centesimi, -800);
  assert.equal(interpreta("20 euro regalo").centesimi, -2000);
  assert.equal(interpreta("€ 8 pranzo").descrizione, "pranzo");
});
