import assert from "node:assert/strict";
import { test } from "node:test";
import { aggiungiPeriodi, alMese, prossimaScadenza } from "../lib/cadenze.ts";
import { indovinaCategoria, leggiData, leggiImporto } from "../lib/importa.ts";
import { parseAmount, prossimoMese, toCents } from "../lib/money.ts";

/* --------------------------------------------------------------- importi */

test("legge gli importi scritti all'italiana e all'inglese", () => {
  assert.equal(leggiImporto("1.234,56"), 123456);
  assert.equal(leggiImporto("1,234.56"), 123456);
  assert.equal(leggiImporto("12,50"), 1250);
  assert.equal(leggiImporto("-45,30"), -4530);
});

test("il meno in coda e le parentesi valgono come segno meno", () => {
  // Alcune banche scrivono così: se non le si riconosce, un'uscita
  // diventa un'entrata e il saldo va a farsi benedire.
  assert.equal(leggiImporto("45,30-"), -4530);
  assert.equal(leggiImporto("(45,30)"), -4530);
});

test("toCents non lascia mezzi centesimi in giro", () => {
  assert.equal(toCents(10.005), 1001);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents(-12.34), -1234);
});

test("parseAmount accetta la virgola, come la scrive chiunque qui", () => {
  assert.equal(parseAmount("12,50"), 12.5);
  assert.equal(parseAmount("12.50"), 12.5);
});

/* ------------------------------------------------------------------ date */

test("legge le date nei formati che usano le banche", () => {
  assert.equal(leggiData("31/12/2026"), "2026-12-31");
  assert.equal(leggiData("2026-12-31"), "2026-12-31");
  assert.equal(leggiData("31 dic 2026"), "2026-12-31");
});

test("una data impossibile resta nulla invece di diventare oggi", () => {
  assert.equal(leggiData("non è una data"), null);
  assert.equal(leggiData(""), null);
});

/* -------------------------------------------------------------- cadenze */

test("una rata del 31 non slitta per sempre dopo un mese corto", () => {
  // Contando un periodo alla volta, il 31 gennaio diventava 28 febbraio e
  // da lì in poi restava 28 per sempre. Si conta sempre dall'inizio.
  assert.equal(aggiungiPeriodi("2026-01-31", 1, "month"), "2026-02-28");
  assert.equal(aggiungiPeriodi("2026-01-31", 2, "month"), "2026-03-31");
  assert.equal(aggiungiPeriodi("2026-01-31", 3, "month"), "2026-04-30");
});

test("gli anni bisestili non spostano le scadenze", () => {
  assert.equal(aggiungiPeriodi("2024-02-29", 1, "year"), "2025-02-28");
  assert.equal(aggiungiPeriodi("2026-01-31", 12, "month"), "2027-01-31");
});

test("la prossima scadenza si ricava da quante volte è già passata", () => {
  const r = { start_date: "2026-01-15", count: 3, every: 1, unit: "month" as const };
  assert.equal(prossimaScadenza(r), "2026-04-15");
});

test("il costo mensile tiene conto della cadenza", () => {
  assert.equal(alMese({ amount_cents: 1200, every: 1, unit: "year" }), 100);
  assert.equal(alMese({ amount_cents: 1000, every: 1, unit: "month" }), 1000);
  assert.equal(alMese({ amount_cents: 600, every: 2, unit: "month" }), 300);
});

/* -------------------------------------------------------- frecce dei mesi */

test("una raffica di frecce sposta di tutti i mesi premuti, non di uno", () => {
  // Il caso vero: la pagina nuova non è ancora arrivata e tu premi tre volte.
  // Partendo ogni volta dal mese che si vede, due pressioni andrebbero perse.
  let intenzione: string | null = null;
  for (let i = 0; i < 3; i++) intenzione = prossimoMese(intenzione, "2026-08", -1, "2026-08");
  assert.equal(intenzione, "2026-05");
});

test("senza pressioni in sospeso si parte da quello che si vede", () => {
  assert.equal(prossimoMese(null, "2026-08", -1, "2026-08"), "2026-07");
  assert.equal(prossimoMese(null, "2026-08", 1, "2026-08"), "2026-09");
});

test("da «tutti i movimenti» si riparte dal mese corrente", () => {
  assert.equal(prossimoMese(null, "tutti", -1, "2026-08"), "2026-07");
  assert.equal(prossimoMese(null, "tutti", 1, "2026-08"), "2026-09");
});

test("le frecce scavalcano il capodanno", () => {
  assert.equal(prossimoMese(null, "2026-01", -1, "2026-08"), "2025-12");
  assert.equal(prossimoMese(null, "2026-12", 1, "2026-08"), "2027-01");
});

test("avanti e indietro riportano dove si era", () => {
  const giu = prossimoMese(prossimoMese(null, "2026-08", -1, "2026-08"), "2026-08", -1, "2026-08");
  assert.equal(giu, "2026-06");
  assert.equal(prossimoMese(giu, "2026-08", 1, "2026-08"), "2026-07");
});

/* ----------------------------------------------------------- categorie */

const CATEGORIE = [
  { id: 1, name: "Spesa / Supermercato", kind: "expense" },
  { id: 2, name: "Gioco e scommesse", kind: "expense" },
  { id: 3, name: "Vacanze e viaggi", kind: "expense" },
  { id: 4, name: "Rimborsi", kind: "income" },
  { id: 5, name: "Trasporti", kind: "expense" },
] as never[];

test("indovina la categoria dal nome del negozio", () => {
  assert.equal(indovinaCategoria("ESSELUNGA SPA", false, CATEGORIE, []), 1);
  assert.equal(indovinaCategoria("pagamento BETSSON", false, CATEGORIE, []), 2);
  assert.equal(indovinaCategoria("Camping Cigno Bianco", false, CATEGORIE, []), 3);
});

test("«reso» non si accende dentro «compreso»", () => {
  // Senza il confine di parola, «servizio compreso» finiva nei rimborsi.
  assert.equal(indovinaCategoria("servizio compreso", true, CATEGORIE, []), null);
  assert.equal(indovinaCategoria("reso amazon", true, CATEGORIE, []), 4);
});

test("una regola imparata batte l'elenco di partenza", () => {
  const imparate = [{ parola: "esselunga", categoryId: 5 }];
  assert.equal(indovinaCategoria("ESSELUNGA SPA", false, CATEGORIE, imparate), 5);
});

test("non assegna una categoria del verso sbagliato", () => {
  // «Rimborsi» è un'entrata: su un'uscita non deve saltar fuori.
  assert.equal(indovinaCategoria("rimborso spese", false, CATEGORIE, []), null);
});
