import assert from "node:assert/strict";
import { test } from "node:test";
import { chiaveDescrizione, paroleDelNome } from "../lib/importa.ts";

// Gli intestatari veri dei conti, come li scrive la banca.
const propri = paroleDelNome(["Mario Rossi Bianchi", "ROSSI BIANCHI MARIO", "Luca Verdi"]);

test("Buddybank: il negozio è dopo l'importo, senza la città", () => {
  assert.equal(
    chiaveDescrizione(
      "PAGAMENTO APPLE PAY MASTERCARD NFC del 17/11/2026 CARTA *1234 DI EUR 16,30 FARMACIA SAN MARCO ROMA",
      propri,
    ),
    "farmacia",
  );
});

test("il giroconto da 1.000 € verso Revolut non è più «mastercard»", () => {
  // Con «mastercard» come chiave, ogni pagamento con la carta Buddybank
  // prendeva la categoria dell'ultimo che avevi corretto: Spesa / Supermercato.
  assert.equal(
    chiaveDescrizione(
      "PAGAMENTO MASTERCARD E-Commerce del 24/11/2026 CARTA *1234 DI EUR 1.000,00 Revolut**1234* Dublin",
      propri,
    ),
    "revolut",
  );
});

test("Revolut: il tuo nome in fondo non è il negozio", () => {
  // Era «mario» per 124 movimenti su 288.
  assert.equal(chiaveDescrizione("Bar Nimbus · MARIO ROSSI BIANCHI", propri), "nimbus");
  assert.equal(chiaveDescrizione("apple.com/it · Apple.com · LUCA VERDI", propri), "apple");
});

test("un codice d'ordine non è un nome, un nome utente sì", () => {
  assert.equal(chiaveDescrizione("Amazon · Amazon* Bt82e7sy4 · MARIO ROSSI BIANCHI", propri), "amazon");
  assert.equal(chiaveDescrizione("Paypal *negoziomarco293 · MARIO ROSSI BIANCHI", propri), "negoziomarco293");
});

test("un addebito PayPal o un bonifico a te stesso non hanno un negozio", () => {
  assert.equal(
    chiaveDescrizione(
      "Incasso 1000000000001 SDD da LU96ZZZ0000000000000000058 PayPal Europe S.a.r.l. et Cie S.C.A mandato nr. 1A234567BCDE8 Per 1000000000001/PAYPAL",
      propri,
    ),
    null,
  );
  assert.equal(
    chiaveDescrizione(
      "BONIFICO ISTANTANEO DEL 15.11.2026 ALLE 01.05.24 A Mario Rossi Bianchi PER TRN 1000000000000001 COMM 0 COMM SERV",
      propri,
    ),
    null,
  );
});
