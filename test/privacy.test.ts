import assert from "node:assert/strict";
import { test } from "node:test";
import { problemiPrivacy } from "../lib/privacy.ts";

test("blocca file e percorsi che possono contenere dati personali", () => {
  const percorsoMac = ["/", "Users", "utente", "segreto"].join("/");
  const problemi = problemiPrivacy([
    { path: "data/finanze.db", content: null },
    { path: ".env.local", content: "" },
    { path: "config/app.txt", content: percorsoMac },
  ]);
  assert.deepEqual(
    problemi.map((p) => p.type),
    ["file-dati", "configurazione-locale", "percorso-personale"],
  );
});

test("blocca firme di credenziali senza restituirne il valore", () => {
  const token = "gh" + "p_" + "a".repeat(36);
  const problemi = problemiPrivacy([{ path: "config.txt", content: token }]);
  assert.equal(problemi.length, 1);
  assert.equal(problemi[0].type, "credenziale");
  assert.equal(JSON.stringify(problemi).includes(token), false);
});

test("blocca file certificato con tutte le estensioni comuni", () => {
  const problemi = problemiPrivacy([
    { path: "segreti/server.crt", content: null },
    { path: "segreti/server.cer", content: null },
    { path: "segreti/server.cert", content: null },
  ]);
  assert.deepEqual(problemi.map((problema) => problema.type), [
    "file-dati",
    "file-dati",
    "file-dati",
  ]);
});

test("blocca credenziali GitHub fine-grained senza restituirne il valore", () => {
  const token = "github_pat_" + "a".repeat(82);
  const problemi = problemiPrivacy([{ path: "config.txt", content: token }]);
  assert.equal(problemi.length, 1);
  assert.equal(problemi[0].type, "credenziale");
  assert.equal(JSON.stringify(problemi).includes(token), false);
});

test("accetta una sorgente applicativa generica", () => {
  assert.deepEqual(
    problemiPrivacy([{ path: "app/page.tsx", content: "export default function Page() {}" }]),
    [],
  );
});

test("applica una denylist personale passata soltanto durante la pubblicazione", () => {
  const problemi = problemiPrivacy(
    [{ path: "test/esempio.ts", content: "CLIENTE REALE" }],
    ["CLIENTE REALE"],
  );
  assert.deepEqual(problemi.map((p) => p.type), ["termine-personale"]);
});

test("l'IBAN di esempio delle guide passa, un IBAN qualunque no", () => {
  const esempio = "IT60X0542811101000000123456";
  const altro = "IT" + "48X0306909606100000063019";
  assert.deepEqual(problemiPrivacy([{ path: "a.ts", content: esempio }]), []);
  assert.deepEqual(
    problemiPrivacy([{ path: "b.ts", content: `${esempio} ${altro}` }]).map((p) => p.type),
    ["iban"],
  );
});
