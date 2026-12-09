import assert from "node:assert/strict";
import { test } from "node:test";
import { GIRO_MINIMO, PAUSA_DOPO_ERRORE, PAUSA_SENZA_BOT, pausaDopo } from "../lib/ascolto.ts";

test("bot scollegato: non si gira a vuoto, si ricontrolla ogni tanto", () => {
  // Era il guasto: il giro tornava in 0 ms e ripartiva subito, per sempre.
  assert.equal(pausaDopo("spento", 0), PAUSA_SENZA_BOT);
});

test("dopo un errore si rallenta", () => {
  assert.equal(pausaDopo("errore", 3), PAUSA_DOPO_ERRORE);
});

test("un ascolto vero di 25 secondi riparte subito", () => {
  assert.equal(pausaDopo("ascoltato", 25_000), 0);
});

test("un giro tornato subito con un messaggio aspetta il minimo, non di più", () => {
  // Un comando come /apri fa tornare il giro in pochi millisecondi: deve
  // ripartire presto, ma mai più di una volta al secondo.
  assert.equal(pausaDopo("ascoltato", 200), GIRO_MINIMO - 200);
  assert.equal(pausaDopo("ascoltato", 0), GIRO_MINIMO);
  assert.equal(pausaDopo("ascoltato", -5), GIRO_MINIMO);
});
