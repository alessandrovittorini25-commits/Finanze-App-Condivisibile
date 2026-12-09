import assert from "node:assert/strict";
import { test } from "node:test";
import { INIZIALI, SEZIONI, normalizza, sezioneDi, titoloDi } from "../lib/sezioni.ts";

/* Solo la parte che non tocca il database: il resto si prova sull'app vera. */

test("i nomi che non esistono vengono buttati", () => {
  // Arrivano da un'impostazione scritta a mano o da una versione vecchia: una
  // riga storta non deve far sparire una sezione che esiste, né tenerne in
  // vita una che non c'è più.
  assert.deepEqual(normalizza(["budget", "inventata", "ricorrenze"]), ["budget", "ricorrenze"]);
  assert.deepEqual(normalizza([""]), []);
  assert.deepEqual(normalizza(["  budget  "]), ["budget"]);
});

test("i doppioni si contano una volta", () => {
  assert.deepEqual(normalizza(["budget", "budget"]), ["budget"]);
});

test("le sezioni di partenza esistono tutte", () => {
  // Se un nome qui dentro si scrivesse male, quella sezione resterebbe
  // visibile per sempre senza che nessuno se ne accorga.
  assert.deepEqual(normalizza(INIZIALI), INIZIALI);
  assert.equal(INIZIALI.length, 4);
});

test("ogni sezione dice a cosa serve e dove si vedeva", () => {
  // Sono le due cose che servono per decidere se riaccenderla: senza, l'elenco
  // delle sezioni in pausa è una lista di nomi che non dicono niente.
  for (const s of SEZIONI) {
    assert.ok(s.titolo.length > 0, `${s.nome} senza titolo`);
    assert.ok(s.dove.length > 0, `${s.nome} non dice dove si vedeva`);
    assert.ok(s.aCosaServe.length > 20, `${s.nome} non spiega a cosa serve`);
  }
});

test("i nomi delle sezioni sono tutti diversi", () => {
  const nomi = SEZIONI.map((s) => s.nome);
  assert.equal(new Set(nomi).size, nomi.length);
});

test("si risale alla sezione dal nome, e un nome inventato non inventa niente", () => {
  assert.equal(sezioneDi("budget")?.titolo, "Budget per categoria");
  assert.equal(sezioneDi("pippo"), null);
  assert.equal(titoloDi("pippo"), "pippo");
});
