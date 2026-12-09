import assert from "node:assert/strict";
import { test } from "node:test";
import { daRipetere } from "../lib/promemoria.ts";

const OGGI = "2026-10-09";

test("un avviso mai dato parte", () => {
  assert.equal(daRipetere(undefined, "Revolut:-2", OGGI), true);
});

test("la stessa situazione nello stesso giorno non si ripete", () => {
  assert.equal(daRipetere({ firma: "Revolut:-2", il: OGGI }, "Revolut:-2", OGGI), false);
});

test("la stessa situazione IERI non si ripete oggi", () => {
  // È il difetto che ha prodotto 195 messaggi in due mesi: prima la firma
  // includeva la data, quindi ogni nuovo giorno faceva ripartire tutto.
  assert.equal(daRipetere({ firma: "Revolut:-2", il: "2026-10-08" }, "Revolut:-2", OGGI), false);
});

test("se la situazione cambia si dice subito, anche lo stesso giorno", () => {
  assert.equal(daRipetere({ firma: "Revolut:-2", il: OGGI }, "Revolut:-9", OGGI), true);
});

test("dopo una settimana immobile torna, per non farla dimenticare", () => {
  const sei = { firma: "x", il: "2026-10-03" };
  const sette = { firma: "x", il: "2026-10-02" };
  assert.equal(daRipetere(sei, "x", OGGI), false, "a 6 giorni tace");
  assert.equal(daRipetere(sette, "x", OGGI), true, "a 7 giorni ricorda");
});

test("il registro nel formato vecchio «data·firma» si legge ancora", () => {
  // Chi aggiorna l'app ha nel database le righe scritte dalla versione prima:
  // leggerle male vorrebbe dire un'ultima raffica di avvisi a vuoto.
  assert.equal(daRipetere("2026-10-09·Revolut:-2", "Revolut:-2", OGGI), false);
  assert.equal(daRipetere("2026-10-09·Revolut:-2", "Revolut:-9", OGGI), true);
});

test("una firma che contiene «·» non si spezza", () => {
  // Le firme dei budget sono tipo «3:12|7:40»: se si spezzassero sul separatore
  // l'avviso ripartirebbe a ogni giro.
  assert.equal(daRipetere("2026-10-09·a·b·c", "a·b·c", OGGI), false);
});

test("una data illeggibile non blocca l'avviso per sempre", () => {
  assert.equal(daRipetere({ firma: "x", il: "non-una-data" }, "x", OGGI), true);
});
