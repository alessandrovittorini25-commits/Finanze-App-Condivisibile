import assert from "node:assert/strict";
import { test } from "node:test";
import { MESSAGGIO_AIUTO, interpretaComando, messaggioApri } from "../lib/comandi.ts";

test("riconosce il comando per aprire, in tutti i modi in cui lo scriveresti", () => {
  for (const t of ["/apri", "/app", "/link", "/sito", "  /apri  "]) {
    assert.equal(interpretaComando(t), "apri", t);
  }
});

test("la maiuscola della tastiera del telefono non lo blocca", () => {
  // iOS mette la maiuscola a inizio messaggio: senza questo, metà dei
  // comandi scritti dal telefono non verrebbero riconosciuti.
  assert.equal(interpretaComando("/Apri"), "apri");
  assert.equal(interpretaComando("/START"), "aiuto");
});

test("il nome del bot appiccicato al comando non lo blocca", () => {
  assert.equal(interpretaComando("/apri@finanze_vitto_bot"), "apri");
});

test("/start e /aiuto danno la spiegazione", () => {
  for (const t of ["/start", "/aiuto", "/help"]) assert.equal(interpretaComando(t), "aiuto");
});

test("una spesa normale non è un comando", () => {
  // Fondamentale: queste devono continuare a finire fra le spese.
  for (const t of ["12 spesa", "caffè 1,20", "35 benzina revolut", "+200 rimborso"]) {
    assert.equal(interpretaComando(t), null, t);
  }
});

test("un comando che non conosco non viene scambiato per una spesa", () => {
  assert.equal(interpretaComando("/boh"), null);
});

test("il messaggio dà il nome stabile per primo e il numero come riserva", () => {
  const m = messaggioApri({ nome: "mac-di-casa.local", numero: "192.168.1.13", porta: 4400 });
  assert.ok(m.indexOf("http://mac-di-casa.local:4400") < m.indexOf("http://192.168.1.13:4400"));
  assert.ok(m.includes("schermata Home"), "spiega come non doverlo più chiedere");
});

test("con un indirizzo solo non promette un secondo che non c'è", () => {
  const m = messaggioApri({ nome: null, numero: "192.168.1.13", porta: 4400 });
  assert.ok(m.includes("192.168.1.13"));
  assert.ok(!m.includes("usa il secondo"));
});

test("senza nessun indirizzo lo dice invece di mandare un link rotto", () => {
  const m = messaggioApri({ nome: null, numero: null, porta: 4400 });
  assert.ok(!m.includes("http://"));
  assert.ok(MESSAGGIO_AIUTO.includes("/apri"));
});
