import assert from "node:assert/strict";
import { test } from "node:test";
import { abbinaRimborsi, chiaveNegozio } from "../lib/rimborsi.ts";

/* -------------------------------------------------------------- negozio */

test("lo stesso negozio si riconosce in tutte le forme delle banche", () => {
  // Revolut, il suo rimborso, Buddybank: tre testi diversi, un negozio solo.
  assert.equal(chiaveNegozio("Adidasit Www.adidas.it · MARIO ROSSI BIANCHI"), "adidasit");
  assert.equal(chiaveNegozio("Refund from Adidasit Www.adidas.it · MARIO"), "adidasit");
  assert.equal(
    chiaveNegozio(
      "PAGAMENTO MASTERCARD E-Commerce del 24/08/2026 CARTA *1234 DI EUR 106,50 ADIDASIT WWW.ADIDAS.IT MONZA",
    ),
    "adidasit",
  );
});

test("i domini e i prefissi non confondono", () => {
  assert.equal(chiaveNegozio("temu.com · MARIO"), "temu");
  assert.equal(chiaveNegozio("Refund from temu.com · MARIO"), "temu");
  assert.equal(chiaveNegozio("www.amazon.it · LUCA"), "amazon");
  assert.equal(chiaveNegozio("Refund from Www.amazon.* B07ya4c44 · LUCA"), "amazon");
  assert.equal(chiaveNegozio("Paypal *adidasitaly 6000. · LUCA"), "adidasitaly");
  assert.equal(chiaveNegozio("Refund from Paypal *adidasitaly 6000. · LUCA"), "adidasitaly");
  assert.equal(chiaveNegozio("MEDIAWORLD VERANO BRIAMB IT Carta N. *****"), "mediaworld");
  assert.equal(chiaveNegozio("Refund from Mediaworld · LUCA"), "mediaworld");
  assert.equal(chiaveNegozio("nike"), "nike");
  assert.equal(chiaveNegozio("Refund from Nike It · LUCA"), "nike");
});

test("una descrizione senza negozio non fa da chiave", () => {
  // Meglio nessuna chiave che «pagamento», che metterebbe insieme tutto.
  assert.equal(chiaveNegozio("PAGAMENTO MASTERCARD"), "");
  assert.equal(chiaveNegozio(""), "");
});

/* ------------------------------------------------------- abbinamenti */

const m = (id: number, data: string, centesimi: number, chiave = "zara", conto: number | null = 4) => ({
  id,
  conto,
  data,
  centesimi,
  chiave,
});

test("uno a uno: stessa cifra, stesso negozio, prima del rimborso", () => {
  const esito = abbinaRimborsi([m(100, "2026-09-20", 9599)], [m(1, "2026-09-13", 9599)]);
  assert.deepEqual(esito, [{ rimborso: 100, acquisti: [1] }]);
});

test("un negozio diverso o un conto diverso non si collegano", () => {
  assert.deepEqual(abbinaRimborsi([m(100, "2026-09-20", 9599)], [m(1, "2026-09-13", 9599, "nike")]), []);
  assert.deepEqual(abbinaRimborsi([m(100, "2026-09-20", 9599)], [m(1, "2026-09-13", 9599, "zara", 5)]), []);
});

test("un acquisto dopo il rimborso, o di troppi mesi prima, non c'entra", () => {
  assert.deepEqual(abbinaRimborsi([m(100, "2026-09-20", 9599)], [m(1, "2026-09-25", 9599)]), []);
  assert.deepEqual(abbinaRimborsi([m(100, "2026-09-20", 9599)], [m(1, "2026-05-01", 9599)]), []);
});

test("due acquisti uguali per un rimborso: non si sceglie", () => {
  const esito = abbinaRimborsi(
    [m(100, "2026-09-20", 532)],
    [m(1, "2026-09-10", 532), m(2, "2026-09-12", 532)],
  );
  assert.deepEqual(esito, []);
});

test("due rimborsi uguali per un acquisto: non si sceglie", () => {
  const esito = abbinaRimborsi(
    [m(100, "2026-09-20", 532), m(101, "2026-09-22", 532)],
    [m(1, "2026-09-10", 532)],
  );
  assert.deepEqual(esito, []);
});

test("un rimborso per un ordine spezzato in più addebiti", () => {
  // Come il Mediaworld: un rimborso da 262,44 per sei addebiti dello stesso ordine.
  const acquisti = [
    m(1, "2026-11-01", 11949, "mediaworld", 5),
    m(2, "2026-11-03", 3499, "mediaworld", 5),
    m(3, "2026-11-03", 1499, "mediaworld", 5),
    m(4, "2026-11-03", 2699, "mediaworld", 5),
    m(5, "2026-11-03", 3599, "mediaworld", 5),
    m(6, "2026-11-03", 2999, "mediaworld", 5),
  ];
  const esito = abbinaRimborsi([m(100, "2026-11-09", 26244, "mediaworld", 5)], acquisti);
  assert.equal(esito.length, 1);
  assert.deepEqual(esito[0].acquisti.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
});

test("pezzi lontani più di una settimana non sono lo stesso ordine", () => {
  const acquisti = [m(1, "2026-10-01", 5000), m(2, "2026-10-20", 5000)];
  assert.deepEqual(abbinaRimborsi([m(100, "2026-10-25", 10000)], acquisti), []);
});

test("più rimborsi per un acquisto reso un pezzo alla volta", () => {
  // Come l'Adidas su Buddybank: 265,25 rimborsati in tre volte.
  const esito = abbinaRimborsi(
    [
      m(100, "2026-08-26", 10650, "adidasit", 1),
      m(101, "2026-08-26", 4675, "adidasit", 1),
      m(102, "2026-08-26", 11200, "adidasit", 1),
    ],
    [m(1, "2026-08-18", 26525, "adidasit", 1)],
  );
  assert.deepEqual(
    esito.sort((a, b) => a.rimborso - b.rimborso),
    [
      { rimborso: 100, acquisti: [1] },
      { rimborso: 101, acquisti: [1] },
      { rimborso: 102, acquisti: [1] },
    ],
  );
});

test("un rimborso parziale di un acquisto singolo resta da collegare a mano", () => {
  // 30 € resi su 100: non c'è modo di sapere da solo che è quello. A mano sì.
  assert.deepEqual(abbinaRimborsi([m(100, "2026-09-20", 3000)], [m(1, "2026-09-10", 10000)]), []);
});

test("senza negozio riconosciuto non si collega niente", () => {
  assert.deepEqual(abbinaRimborsi([m(100, "2026-09-20", 4500, "")], [m(1, "2026-09-10", 4500, "")]), []);
});
