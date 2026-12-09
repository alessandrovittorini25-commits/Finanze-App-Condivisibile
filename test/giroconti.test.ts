import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contoDiDestinazione,
  ibanValido,
  normalizzaIban,
  normalizzaParola,
} from "../lib/giroconti.ts";

/** Un conto Kraken com'è configurato davvero: con il suo IBAN e la parola. */
const KRAKEN = { id: 9, iban: "DE89370400440532013000", riconosci: "kraken" };
const BUDDYBANK = { id: 1, iban: "", riconosci: "" };
const REVOLUT = { id: 4, iban: "", riconosci: "" };
const CONTI = [BUDDYBANK, REVOLUT, KRAKEN];

test("il bonifico da Revolut a Kraken si riconosce dall'IBAN", () => {
  // Così arriva davvero: il destinatario ha il nome del titolare, l'IBAN è di Kraken.
  const uscita = {
    centesimi: -15000,
    descrizione: "To Mario Rossi Bianchi · Mario Rossi Bianchi",
    ibanDestinatario: "DE89370400440532013000",
  };
  assert.equal(contoDiDestinazione(uscita, CONTI, REVOLUT.id), KRAKEN.id);
});

test("l'IBAN si confronta senza badare a spazi e maiuscole", () => {
  const uscita = { centesimi: -15000, descrizione: "", ibanDestinatario: "de89 3704 0044 0532 0130 00" };
  assert.equal(contoDiDestinazione(uscita, CONTI, REVOLUT.id), KRAKEN.id);
});

test("Buddybank l'IBAN non lo manda: senza la parola nella causale non si indovina", () => {
  // Il bonifico vero da 250 €: niente IBAN, niente «Kraken», solo il nome.
  // Ed è giusto che non si riconosca, perché un giroconto Buddybank → Revolut
  // si legge identico.
  const uscita = {
    centesimi: -25000,
    descrizione:
      "BONIFICO ISTANTANEO DEL 15.11.2026 ALLE 01.05.24 A Mario Rossi Bianchi PER TRN 1000000000000001 COMM 0 COMM SERV",
    ibanDestinatario: "",
  };
  assert.equal(contoDiDestinazione(uscita, CONTI, BUDDYBANK.id), null);
});

test("con «Kraken» nella causale, anche Buddybank si riconosce", () => {
  const uscita = {
    centesimi: -25000,
    descrizione: "BONIFICO ISTANTANEO A Mario Rossi Bianchi PER Kraken TRN 1000",
    ibanDestinatario: "",
  };
  assert.equal(contoDiDestinazione(uscita, CONTI, BUDDYBANK.id), KRAKEN.id);
});

test("la parola deve essere intera", () => {
  const dentro = { centesimi: -1000, descrizione: "KRAKENSTEIN SRL", ibanDestinatario: "" };
  assert.equal(contoDiDestinazione(dentro, CONTI, BUDDYBANK.id), null);
});

test("un IBAN che non è tuo vince sulla parola", () => {
  // La banca ha detto dove vanno i soldi: se non è un tuo conto, una parola
  // nella descrizione non basta a farlo diventare un giroconto.
  const uscita = {
    centesimi: -5000,
    descrizione: "regalo kraken a Marco",
    ibanDestinatario: "IT60X0542811101000000123456",
  };
  assert.equal(contoDiDestinazione(uscita, CONTI, BUDDYBANK.id), null);
});

test("le entrate non sono giroconti in uscita", () => {
  const entrata = { centesimi: 15000, descrizione: "kraken", ibanDestinatario: KRAKEN.iban };
  assert.equal(contoDiDestinazione(entrata, CONTI, REVOLUT.id), null);
});

test("un conto non manda soldi a sé stesso", () => {
  const uscita = { centesimi: -15000, descrizione: "kraken", ibanDestinatario: "" };
  assert.equal(contoDiDestinazione(uscita, CONTI, KRAKEN.id), null);
});

test("se due conti rispondono, non si sceglie", () => {
  const doppio = [...CONTI, { id: 12, iban: "", riconosci: "kraken" }];
  const uscita = { centesimi: -15000, descrizione: "PER kraken", ibanDestinatario: "" };
  assert.equal(contoDiDestinazione(uscita, doppio, BUDDYBANK.id), null);
});

test("una parola troppo corta non vale", () => {
  // «bar» o «ing» starebbero dentro mille descrizioni: meglio niente.
  assert.equal(normalizzaParola("ing"), "");
  assert.equal(normalizzaParola("  Kraken "), "kraken");
  const conti = [BUDDYBANK, { id: 7, iban: "", riconosci: "ing" }];
  const uscita = { centesimi: -1000, descrizione: "bonifico ING Direct", ibanDestinatario: "" };
  assert.equal(contoDiDestinazione(uscita, conti, BUDDYBANK.id), null);
});

test("gli IBAN si normalizzano e si controllano", () => {
  assert.equal(normalizzaIban(" de89 3704 0044 0532 0130 00 "), "DE89370400440532013000");
  assert.ok(ibanValido("DE89370400440532013000"));
  assert.ok(ibanValido("IT60X0542811101000000123456"));
  assert.ok(!ibanValido("ciao"));
  assert.ok(!ibanValido(""));
});
