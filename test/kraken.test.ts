import assert from "node:assert/strict";
import { test } from "node:test";
import { daRegistro, firma, giornoItaliano, simboloDaAsset } from "../lib/kraken-regole.ts";

test("la firma coincide con l'esempio della documentazione di Kraken", () => {
  // L'esempio pubblicato da Kraken: se la formula sbaglia di un byte, Kraken
  // risponde «chiave non valida» e non si capisce perché. Qui si vede subito.
  const segreto =
    "kQH5HW/8p1uGOVjbgWA7FunAmGO8lsSUXNsu3eow76sz84Q18fWxnyRzBHCd3pd5nE9qa99HAZtuZuj6F1huXg==";
  const nonce = "1616492376594";
  const corpo =
    "nonce=1616492376594&ordertype=limit&pair=XBTUSD&price=37500&type=buy&volume=1.25";
  assert.equal(
    firma("/0/private/AddOrder", nonce, corpo, segreto),
    "4/dpxb3iT4tp/ZCVEwSnEsLxx0bqyhLpdfOpc6fn7OR8+UClSV5n9E6aSS8MPtnRfp32bAb0nmbRn6H8ndwLUQ==",
  );
});

test("i codici di Kraken diventano i simboli dell'app", () => {
  assert.equal(simboloDaAsset("XXBT"), "BTC");
  assert.equal(simboloDaAsset("XBT"), "BTC");
  assert.equal(simboloDaAsset("XETH"), "ETH");
  assert.equal(simboloDaAsset("ETH"), "ETH");
  assert.equal(simboloDaAsset("ZEUR"), "EUR");
  assert.equal(simboloDaAsset("EUR"), "EUR");
});

test("il giorno è quello italiano, non quello di Londra", () => {
  // 00:18 UTC del 15 novembre è l'1:18 in Italia: stesso giorno. Ma 23:30 UTC
  // del 14 è già il 15 qui, ed è il 15 che deve finire nell'app.
  assert.equal(giornoItaliano(Date.parse("2026-11-15T00:18:20Z") / 1000), "2026-11-15");
  assert.equal(giornoItaliano(Date.parse("2026-11-14T23:30:00Z") / 1000), "2026-11-15");
});

const ORA = Date.parse("2026-11-16T12:00:00Z");
const quando = Date.parse("2026-11-15T00:22:01Z") / 1000;

/** Uno scambio come lo scrive il registro: due voci con lo stesso riferimento. */
function scambio(refid: string, euro: string, btc: string, commBtc: string, commEuro = "0") {
  return [
    { refid, time: quando, type: "trade", subtype: "tradespot", asset: "XXBT", amount: btc, fee: commBtc },
    { refid, time: quando, type: "trade", subtype: "tradespot", asset: "ZEUR", amount: euro, fee: commEuro },
  ];
}

test("commissione presa in bitcoin: arriva meno bitcoin, gli euro sono quelli dati", () => {
  // Il caso vero di novembre: Kraken Pro ha tolto la commissione dai bitcoin.
  // Leggendola come euro pagati in più, l'app spendeva 1,60 € che non esistono.
  const { acquisti, saltati } = daRegistro(scambio("T1", "-200.0000", "0.0040000000", "0.0000160000"), ORA);
  assert.deepEqual(saltati, []);
  const a = acquisti[0];
  assert.equal(a.rif, "kraken:T1");
  assert.equal(a.simbolo, "BTC");
  assert.equal(a.data, "2026-11-15");
  // Quanto c'è davvero sul conto: lordo meno commissione.
  assert.equal(a.quantita, 0.00398400);
  // Il prezzo dell'esecuzione: euro dati diviso bitcoin lordi.
  assert.equal(a.prezzo, 50000);
  // La commissione in euro è il valore dei bitcoin trattenuti: 0,000016 × 50.000.
  assert.ok(Math.abs(a.commissione - 0.8) < 1e-9);
  // E soprattutto: quantità × prezzo + commissione = euro usciti, al centesimo.
  assert.equal(Math.round((a.quantita * a.prezzo + a.commissione) * 100), 20000);
});

test("commissione presa in euro: arriva tutto il bitcoin, gli euro sono di più", () => {
  const { acquisti } = daRegistro(scambio("T2", "-200.0000", "0.0040000000", "0", "0.8000"), ORA);
  const a = acquisti[0];
  assert.equal(a.quantita, 0.004);
  assert.equal(a.prezzo, 50000);
  assert.ok(Math.abs(a.commissione - 0.8) < 1e-9);
  assert.equal(Math.round((a.quantita * a.prezzo + a.commissione) * 100), 20080);
});

test("i bonifici in euro non sono roba da importare né da segnalare", () => {
  // Quelli li segue la banca: sono giroconti verso Kraken.
  const voci = [
    { refid: "D1", time: quando, type: "deposit", asset: "ZEUR", amount: "250.0000", fee: "0" },
    ...scambio("T3", "-250.0000", "0.0050000000", "0.0000200000"),
  ];
  const { acquisti, saltati } = daRegistro(voci, ORA);
  assert.equal(acquisti.length, 1);
  assert.deepEqual(saltati, []);
});

test("una vendita si dice ma non si importa", () => {
  const { acquisti, saltati } = daRegistro(scambio("T4", "200.0000", "-0.0040000000", "0"), ORA);
  assert.equal(acquisti.length, 0);
  assert.match(saltati[0], /vendita di 0.004 BTC/);
});

test("un bonus si segnala, non si importa", () => {
  const voci = [{ refid: "B1", time: quando, type: "credit", asset: "XXBT", amount: "0.0000860000", fee: "0" }];
  const { acquisti, commissioni, saltati } = daRegistro(voci, ORA);
  assert.equal(acquisti.length, 0);
  assert.equal(commissioni.length, 0);
  assert.match(saltati[0], /credit \+0.000086 BTC/);
});

test("un prelievo verso il wallet registra solo la commissione di rete", () => {
  // I bitcoin spostati restano tuoi: se ne va solo la commissione. È l'unica
  // cosa che cambia quanti ne hai, ed è l'unica che va registrata.
  const voci = [
    { refid: "W1", time: quando, type: "withdrawal", asset: "XXBT", amount: "-0.0068313200", fee: "0.0000200000" },
  ];
  const { acquisti, commissioni, saltati } = daRegistro(voci, ORA);
  assert.equal(acquisti.length, 0);
  assert.deepEqual(saltati, []);
  assert.deepEqual(commissioni, [
    { rif: "kraken:W1", simbolo: "BTC", quantita: 0.00002, data: "2026-11-15" },
  ]);
});

test("una commissione di prelievo si registra anche se vecchia", () => {
  // Al contrario dei bonus, non è una cosa da guardare: è un fatto. Se l'app
  // la vede tardi, la registra lo stesso.
  const vecchia = Date.parse("2026-08-01T00:00:00Z") / 1000;
  const voci = [
    { refid: "W2", time: vecchia, type: "withdrawal", asset: "XETH", amount: "-0.1", fee: "0.0005" },
  ];
  const { commissioni } = daRegistro(voci, ORA);
  assert.equal(commissioni.length, 1);
  assert.equal(commissioni[0].simbolo, "ETH");
});

test("un prelievo senza commissione non registra niente", () => {
  const voci = [{ refid: "W3", time: quando, type: "withdrawal", asset: "XXBT", amount: "-0.001", fee: "0" }];
  const { commissioni, saltati } = daRegistro(voci, ORA);
  assert.deepEqual(commissioni, []);
  assert.deepEqual(saltati, []);
});

test("le voci vecchie fuori dagli scambi non tornano a farsi vedere per sempre", () => {
  const vecchia = Date.parse("2026-08-01T00:00:00Z") / 1000;
  const voci = [{ refid: "B2", time: vecchia, type: "credit", asset: "XXBT", amount: "0.0001", fee: "0" }];
  assert.deepEqual(daRegistro(voci, ORA).saltati, []);
});

test("uno scambio fra due crypto non si indovina", () => {
  const voci = [
    { refid: "X1", time: quando, type: "trade", asset: "XXBT", amount: "-0.001", fee: "0" },
    { refid: "X1", time: quando, type: "trade", asset: "XETH", amount: "0.03", fee: "0" },
  ];
  const { acquisti, saltati } = daRegistro(voci, ORA);
  assert.equal(acquisti.length, 0);
  assert.match(saltati[0], /non è fra euro e una crypto/);
});

test("una ricompensa di Kraken in crypto si riconosce come regalo", () => {
  // Così lo scrive davvero il registro: type «reward», subtype «invitebonus».
  const voci = [
    { refid: "R1", time: quando, type: "reward", subtype: "invitebonus", asset: "XXBT", amount: "0.0000900000", fee: "0" },
  ];
  const { acquisti, saltati } = daRegistro(voci, ORA);
  assert.deepEqual(saltati, []);
  assert.equal(acquisti.length, 1);
  assert.equal(acquisti[0].rif, "kraken:R1");
  assert.equal(acquisti[0].quantita, 0.00009);
  assert.equal(acquisti[0].prezzo, 0);
  assert.equal(acquisti[0].commissione, 0);
  assert.match(acquisti[0].nota ?? "", /Ricompensa Kraken \(invitebonus\)/);
  // Il valore lo mette chi importa, con il prezzo del momento: qui si dice
  // solo che è un regalo, così diventa anche un'entrata.
  assert.equal(acquisti[0].ricompensa, true);
});

test("un bonus in euro non è un acquisto: si segnala", () => {
  const voci = [{ refid: "R2", time: quando, type: "reward", asset: "ZEUR", amount: "5.0000", fee: "0" }];
  const { acquisti, saltati } = daRegistro(voci, ORA);
  assert.equal(acquisti.length, 0);
  assert.equal(saltati.length, 1);
});
