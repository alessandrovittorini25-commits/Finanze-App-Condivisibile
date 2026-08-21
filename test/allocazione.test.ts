import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLASSI,
  calcolaFondo,
  calcolaRiparto,
  leggiBersaglio,
  normalizzaBersaglio,
  type Posizioni,
} from "../lib/allocazione.ts";
import { PIANO_DEFAULT, normalizzaPiano } from "../lib/obbligazioni.ts";

const vuote: Posizioni = { azioni: 0, obbligazioni: 0, crypto: 0 };

/** Bersaglio in modo «tutto»: percentuali su tutto il capitale investibile. */
const b = (azioni: number, obbligazioni: number, crypto: number, versamentoCents = 0) =>
  normalizzaBersaglio({ quote: { azioni, obbligazioni, crypto }, versamentoCents, modo: "tutto" });

/** Bersaglio in modo «mese»: percentuali sul solo versamento. */
const mese = (azioni: number, obbligazioni: number, crypto: number, versamentoCents = 0) =>
  normalizzaBersaglio({ quote: { azioni, obbligazioni, crypto }, versamentoCents, modo: "mese" });

/* ------------------------------------------------------------------ riparto */

test("da zero, il versamento si divide secondo le percentuali", () => {
  const r = calcolaRiparto(vuote, 0, b(60, 30, 10, 100_00));
  assert.deepEqual(
    r.fette.map((f) => f.comprareCents),
    [60_00, 30_00, 10_00],
  );
});

test("le percentuali valgono come pesi: 6/3/1 è come 60/30/10", () => {
  const a = calcolaRiparto(vuote, 0, b(60, 30, 10, 100_00));
  const c = calcolaRiparto(vuote, 0, b(6, 3, 1, 100_00));
  assert.deepEqual(
    a.fette.map((f) => f.comprareCents),
    c.fette.map((f) => f.comprareCents),
  );
});

test("una somma diversa da 100 non rompe il conto", () => {
  // Mentre scrivi «60» la somma fa 60: il riparto deve restare sensato.
  const r = calcolaRiparto(vuote, 0, b(60, 0, 0, 100_00));
  assert.equal(r.sommaQuote, 60);
  assert.equal(r.fette[0].comprareCents, 100_00);
  assert.equal(r.fette[0].quotaObiettivo, 100);
});

test("il versamento si spartisce tutto, al centesimo", () => {
  // Tre terzi di 100 € non stanno in centesimi interi: l'avanzo va assegnato,
  // non buttato, altrimenti le righe non sommano al versamento.
  const r = calcolaRiparto(vuote, 0, b(1, 1, 1, 100_00));
  const somma = r.fette.reduce((s, f) => s + f.comprareCents, 0);
  assert.equal(somma, 100_00);
});

test("si compra solo dove manca, in proporzione a quanto manca", () => {
  // Crypto è già oltre il suo 10%: questo mese non ci va un euro.
  const attuali: Posizioni = { azioni: 0, obbligazioni: 0, crypto: 5_000_00 };
  const r = calcolaRiparto(attuali, 5_000_00, b(60, 30, 10, 300_00));
  const crypto = r.fette.find((f) => f.classe === "crypto")!;
  assert.equal(crypto.comprareCents, 0);
  assert.ok(crypto.scartoCents < 0, "crypto risulta sopra il bersaglio");
  assert.equal(r.qualcunaSopra, true);
  assert.equal(
    r.fette.reduce((s, f) => s + f.comprareCents, 0),
    300_00,
  );
});

test("una classe sopra il bersaglio non chiede di vendere", () => {
  const attuali: Posizioni = { azioni: 0, obbligazioni: 0, crypto: 1_000_00 };
  const r = calcolaRiparto(attuali, 0, b(0, 0, 10, 50_00));
  // Unica classe con peso, ed è già oltre: non c'è niente da comprare.
  assert.equal(r.mancanteCents, 0);
  assert.ok(r.fette.every((f) => f.comprareCents >= 0));
});

test("se il versamento supera quello che manca, l'avanzo segue le percentuali", () => {
  const attuali: Posizioni = { azioni: 90_00, obbligazioni: 0, crypto: 0 };
  const r = calcolaRiparto(attuali, 10_00, b(50, 50, 0, 1_000_00));
  assert.equal(
    r.fette.reduce((s, f) => s + f.comprareCents, 0),
    1_000_00,
  );
  // Chiusi i divari, il resto si divide a metà come chiedono le quote.
  const [azioni, obbl] = r.fette;
  assert.ok(obbl.comprareCents > azioni.comprareCents, "prima si colma il buco delle obbligazioni");
});

test("i mesi per arrivare sono quanto manca diviso il versamento", () => {
  const r = calcolaRiparto(vuote, 30_000_00, b(100, 0, 0, 1_000_00));
  assert.equal(r.mancanteCents, 30_000_00);
  assert.equal(r.mesiPerArrivare, 30);
  assert.equal(r.mesiDiLiquidita, 30);
});

test("senza versamento non si compra niente e i mesi non si calcolano", () => {
  const r = calcolaRiparto(vuote, 10_000_00, b(60, 30, 10, 0));
  assert.equal(r.mesiPerArrivare, null);
  assert.ok(r.fette.every((f) => f.comprareCents === 0));
  // Ma quanto manca si vede lo stesso: è il punto di partenza per decidere.
  assert.equal(r.mancanteCents, 10_000_00);
});

test("senza percentuali impostate non si inventa nessun riparto", () => {
  // Nessun bersaglio deciso: l'app non deve suggerire una divisione sua.
  const r = calcolaRiparto(vuote, 10_000_00, b(0, 0, 0, 500_00));
  assert.equal(r.sommaQuote, 0);
  assert.ok(r.fette.every((f) => f.comprareCents === 0 && f.obiettivoCents === 0));
});

test("la base è quello che hai già investito più la liquidità libera", () => {
  const attuali: Posizioni = { azioni: 700_00, obbligazioni: 0, crypto: 300_00 };
  const r = calcolaRiparto(attuali, 4_000_00, b(60, 30, 10));
  assert.equal(r.investitoCents, 1_000_00);
  assert.equal(r.baseCents, 5_000_00);
  assert.equal(r.fette[0].obiettivoCents, 3_000_00);
});

/* ------------------------------------------------------- solo i soldi del mese */

test("a «solo il mese» il versamento segue le percentuali e ignora quello che hai", () => {
  // È la differenza con l'altro modo: qui crypto prende il suo 10% anche se
  // di crypto sei già pieno, perché la domanda era «come divido i 300 €».
  const attuali: Posizioni = { azioni: 0, obbligazioni: 0, crypto: 5_000_00 };
  const r = calcolaRiparto(attuali, 5_000_00, mese(60, 30, 10, 300_00));
  assert.deepEqual(
    r.fette.map((f) => f.comprareCents),
    [180_00, 90_00, 30_00],
  );
});

test("a «solo il mese» non si promette nessun traguardo", () => {
  // Dividere ogni versamento secondo le percentuali non porta a un bersaglio:
  // dare una data sarebbe inventarsela.
  const r = calcolaRiparto(vuote, 30_000_00, mese(100, 0, 0, 1_000_00));
  assert.equal(r.mesiPerArrivare, null);
  assert.equal(r.mesiDiLiquidita, null);
  assert.equal(r.qualcunaSopra, false);
});

test("i due modi danno risposte diverse sugli stessi numeri", () => {
  const attuali: Posizioni = { azioni: 0, obbligazioni: 0, crypto: 1_000_00 };
  const q = [50, 0, 50] as const;
  const conMese = calcolaRiparto(attuali, 1_000_00, mese(...q, 100_00));
  const conTutto = calcolaRiparto(attuali, 1_000_00, b(...q, 100_00));

  // A «mese» crypto prende comunque la sua metà; a «tutto» no, perché è già
  // oltre il bersaglio. Entrambi spendono l'intero versamento.
  assert.equal(conMese.fette[2].comprareCents, 50_00);
  assert.equal(conTutto.fette[2].comprareCents, 0);
  for (const r of [conMese, conTutto]) {
    assert.equal(
      r.fette.reduce((s, f) => s + f.comprareCents, 0),
      100_00,
    );
  }
});

test("il modo scelto si salva e si rilegge", () => {
  assert.equal(leggiBersaglio(JSON.stringify(b(60, 30, 10, 100_00))).modo, "tutto");
  assert.equal(leggiBersaglio(JSON.stringify(mese(60, 30, 10, 100_00))).modo, "mese");
});

test("un modo scritto male torna al più semplice invece di rompere", () => {
  assert.equal(normalizzaBersaglio({ modo: "banana" }).modo, "mese");
  assert.equal(normalizzaBersaglio({}).modo, "mese");
});

/* -------------------------------------------------------------- impostazioni */

test("percentuali assurde vengono ripulite invece di propagarsi", () => {
  const x = normalizzaBersaglio({
    quote: { azioni: -5, obbligazioni: 999, crypto: "abc" },
    versamentoCents: -100,
  });
  assert.deepEqual(x.quote, { azioni: 0, obbligazioni: 100, crypto: 0 });
  assert.equal(x.versamentoCents, 0);
});

test("un'impostazione illeggibile non fa esplodere la pagina", () => {
  assert.deepEqual(leggiBersaglio("{rotto").quote, { azioni: 0, obbligazioni: 0, crypto: 0 });
  assert.equal(leggiBersaglio("").versamentoCents, 0);
});

test("il bersaglio salvato si rilegge identico", () => {
  const originale = b(60, 30, 10, 250_00);
  assert.deepEqual(leggiBersaglio(JSON.stringify(originale)), originale);
});

/* ----------------------------------------------------------- fondo emergenze */

test("il fondo è i mesi di cuscinetto per la spesa media", () => {
  const f = calcolaFondo(10_000_00, 800_00, 6, normalizzaPiano({ mesiCuscinetto: 6 }));
  assert.equal(f.obiettivoCents, 4_800_00);
  assert.equal(f.mancaCents, 0);
  assert.equal(f.coperturaPct, 100);
  assert.equal(f.investibileCents, 5_200_00);
});

test("se la liquidità non basta, dice quanto manca", () => {
  const f = calcolaFondo(3_000_00, 800_00, 6, normalizzaPiano({ mesiCuscinetto: 6 }));
  assert.equal(f.mancaCents, 1_800_00);
  assert.equal(Math.round(f.coperturaPct), 63);
  // Finché il fondo non è pieno non c'è niente di libero da investire.
  assert.equal(f.investibileCents, 0);
});

test("con pochi mesi di storia il fondo si dichiara provvisorio", () => {
  assert.equal(calcolaFondo(10_000_00, 400_00, 1, PIANO_DEFAULT).provvisorio, true);
  assert.equal(calcolaFondo(10_000_00, 400_00, 6, PIANO_DEFAULT).provvisorio, false);
});

test("un fondo deciso a mano batte il calcolo sui mesi", () => {
  const piano = normalizzaPiano({ mesiCuscinetto: 6, cuscinettoCents: 2_000_00 });
  const f = calcolaFondo(10_000_00, 800_00, 6, piano);
  assert.equal(f.obiettivoCents, 2_000_00);
  assert.equal(f.regola, "importo deciso da te");
});

test("senza spese registrate il fondo non inventa un obiettivo", () => {
  // Meglio zero e un avviso che una cifra tirata a caso.
  const f = calcolaFondo(10_000_00, 0, 0, normalizzaPiano({ mesiCuscinetto: 6 }));
  assert.equal(f.obiettivoCents, 0);
  assert.equal(f.mesiCoperti, null);
  assert.equal(f.provvisorio, true);
});

test("le classi note sono tre e non cambiano nome per sbaglio", () => {
  assert.deepEqual([...CLASSI], ["azioni", "obbligazioni", "crypto"]);
});
