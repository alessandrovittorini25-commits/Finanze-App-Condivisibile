import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GIORNI_TOLLERANZA,
  PROVA_MINIMA,
  type Candidato,
  giudica,
  rivisto,
  separa,
  sicuro,
  stessoMovimento,
} from "../lib/autoconferma.ts";
import { indovinaConFonte } from "../lib/importa.ts";

const CATEGORIE = [
  { id: 1, name: "Spesa / Supermercato", kind: "expense" },
  { id: 2, name: "Gioco e scommesse", kind: "expense" },
  { id: 3, name: "Trasporti", kind: "expense" },
  { id: 4, name: "Ristoranti / Bar", kind: "expense" },
  { id: 5, name: "Rimborsi", kind: "income" },
  { id: 6, name: "Vacanze e viaggi", kind: "expense" },
] as never[];

const base: Candidato = {
  riferimento: "x1",
  descrizione: "",
  centesimi: -1000,
  categoriaId: 1,
  fonte: "indizio",
  prova: "esselunga",
  sospeso: false,
  duplicato: false,
  contoAbbinato: true,
};

/* ------------------------------------------------------ da dove viene la categoria */

test("una correzione tua su quel negozio è la fonte più forte", () => {
  const g = indovinaConFonte("ESSELUNGA SPA", false, CATEGORIE, [
    { parola: "esselunga", categoryId: 3 },
  ]);
  assert.equal(g.fonte, "imparata");
  assert.equal(g.categoryId, 3, "vince sulla lista di partenza");
});

test("l'indizio riporta il pezzo di testo che ha riconosciuto", () => {
  const g = indovinaConFonte("PAGAMENTO ESSELUNGA SPA", false, CATEGORIE, []);
  assert.equal(g.fonte, "indizio");
  assert.equal(g.prova.toLowerCase(), "esselunga");
});

test("senza niente da riconoscere non c'è nessuna fonte", () => {
  const g = indovinaConFonte("BONIFICO A MARIO", false, CATEGORIE, []);
  assert.deepEqual(g, { categoryId: null, fonte: null, prova: "" });
});

/* -------------------------------------------------------------- cosa passa da solo */

test("un nome inequivocabile si registra da solo", () => {
  assert.equal(sicuro({ ...base, descrizione: "ESSELUNGA SPA" }), true);
});

test("una correzione già insegnata si registra da sola, comunque sia scritta", () => {
  // «prova» corta non conta quando la fonte sei tu: gliel'hai detto tu.
  assert.equal(sicuro({ ...base, fonte: "imparata", prova: "ziga" }), true);
});

test("una sigla corta NON basta a registrare da solo", () => {
  // «bar», «md», «atm», «ip» capitano dentro descrizioni di tutt'altro:
  // riconoscerle non vuol dire aver capito di che spesa si tratta.
  const g = giudica({ ...base, categoriaId: 4, prova: "bar" });
  assert.equal(g.sicuro, false);
  assert.equal(g.motivo, "indizio-debole");
  assert.ok("bar".length < PROVA_MINIMA);
});

test("un movimento ancora in sospeso non si tocca", () => {
  // La banca lo può ancora cambiare o far sparire: registrarlo adesso
  // vorrebbe dire inseguirlo dopo.
  assert.deepEqual(giudica({ ...base, sospeso: true }), { sicuro: false, motivo: "sospeso" });
});

test("un possibile doppione lo decidi tu", () => {
  assert.deepEqual(giudica({ ...base, duplicato: true }), { sicuro: false, motivo: "duplicato" });
});

test("senza conto abbinato non si sa da dove escano i soldi", () => {
  assert.deepEqual(giudica({ ...base, contoAbbinato: false }), {
    sicuro: false,
    motivo: "senza-conto",
  });
});

test("senza categoria non è «sicuro», è solo sconosciuto", () => {
  assert.deepEqual(giudica({ ...base, categoriaId: null, fonte: null, prova: "" }), {
    sicuro: false,
    motivo: "senza-categoria",
  });
});

test("il sospeso batte tutto il resto: si guarda per primo", () => {
  // Un movimento in sospeso E senza conto deve dire «sospeso»: è il motivo
  // che sparisce da solo, gli altri richiedono che tu faccia qualcosa.
  assert.equal(giudica({ ...base, sospeso: true, contoAbbinato: false }).motivo, "sospeso");
});

/* ------------------------------------------------- quando la banca cambia idea */

test("un importo diverso sullo stesso riferimento è una revisione", () => {
  // Il caso vero: preautorizzazione di 238,98 € chiusa poi a 29,99 €, stesso
  // riferimento. Prima l'app la scartava come «già vista» e teneva la vecchia.
  const nostro = { kind: "expense", amount_cents: 23898, date: "2026-08-15" };
  assert.equal(rivisto(nostro, { centesimi: -2999, data: "2026-08-15" }), true);
});

test("stesso importo e stessa data: niente da rivedere", () => {
  const nostro = { kind: "expense", amount_cents: 2999, date: "2026-08-15" };
  assert.equal(rivisto(nostro, { centesimi: -2999, data: "2026-08-15" }), false);
});

test("anche solo la data spostata conta come revisione", () => {
  // Le banche spostano la data di registrazione quando il movimento si chiude.
  const nostro = { kind: "expense", amount_cents: 2999, date: "2026-08-15" };
  assert.equal(rivisto(nostro, { centesimi: -2999, data: "2026-08-17" }), true);
});

test("un verso capovolto conta come revisione", () => {
  // Un addebito che diventa un accredito: succede con gli storni.
  const nostro = { kind: "expense", amount_cents: 2000, date: "2026-08-12" };
  assert.equal(rivisto(nostro, { centesimi: 2000, data: "2026-08-12" }), true);
});

test("il segno del nostro importo non inganna il confronto", () => {
  // In `transactions` l'importo è sempre positivo e il verso sta in `kind`;
  // dalla banca arriva firmato. Confondere le due cose farebbe vedere una
  // revisione a ogni singolo controllo, su ogni movimento.
  const uscita = { kind: "expense", amount_cents: 5000, date: "2026-08-01" };
  assert.equal(rivisto(uscita, { centesimi: -5000, data: "2026-08-01" }), false);
  const entrata = { kind: "income", amount_cents: 5000, date: "2026-08-01" };
  assert.equal(rivisto(entrata, { centesimi: 5000, data: "2026-08-01" }), false);
});

/* -------------------------------------------- quando la banca arriva in ritardo */

const aMano = (righe: Array<[number, number, string]>) =>
  righe.map(([id, amount_cents, date]) => ({ id, kind: "expense", amount_cents, date }));

test("la spesa che avevi segnato tu si riconosce quando la banca la pubblica", () => {
  // Il caso di Buddybank: 265,25 € pagati, segnati a mano il 17, e la banca li
  // registra il 20. Senza questo diventerebbero due spese, o un doppione da
  // scartare a mano ogni volta.
  const id = stessoMovimento({ centesimi: -26525, data: "2026-08-20" }, aMano([[7, 26525, "2026-08-17"]]));
  assert.equal(id, 7);
});

test("oltre la tolleranza non si abbina più", () => {
  const tardi = aMano([[7, 26525, "2026-08-01"]]);
  assert.equal(stessoMovimento({ centesimi: -26525, data: "2026-08-20" }, tardi), null);
  assert.ok(GIORNI_TOLLERANZA < 19);
});

test("due spese identiche nella stessa settimana: non si sceglie", () => {
  // Due Betsson da 20 € sono due scommesse diverse. Abbinare quella sbagliata
  // è peggio che lasciar decidere lui.
  const due = aMano([
    [1, 2000, "2026-08-11"],
    [2, 2000, "2026-08-12"],
  ]);
  assert.equal(stessoMovimento({ centesimi: -2000, data: "2026-08-12" }, due), null);
});

test("importo diverso o verso opposto non si abbinano", () => {
  const righe = aMano([[7, 26525, "2026-08-17"]]);
  assert.equal(stessoMovimento({ centesimi: -26500, data: "2026-08-17" }, righe), null);
  assert.equal(stessoMovimento({ centesimi: 26525, data: "2026-08-17" }, righe), null);
});

test("una data illeggibile non abbina a caso", () => {
  assert.equal(stessoMovimento({ centesimi: -26525, data: "non-una-data" }, aMano([[7, 26525, "2026-08-17"]])), null);
  assert.equal(stessoMovimento({ centesimi: -26525, data: "2026-08-17" }, aMano([[7, 26525, ""]])), null);
});

test("senza niente scritto a mano non c'è nulla da abbinare", () => {
  assert.equal(stessoMovimento({ centesimi: -26525, data: "2026-08-20" }, []), null);
});

/* ------------------------------------------------------------------------ il mucchio */

test("separa tiene da parte quelli da guardare senza perderne nessuno", () => {
  const righe: Candidato[] = [
    { ...base, riferimento: "a" },
    { ...base, riferimento: "b", prova: "bar", categoriaId: 4 },
    { ...base, riferimento: "c", sospeso: true },
    { ...base, riferimento: "d", fonte: "imparata", prova: "ziga" },
  ];
  const { automatici, daVedere } = separa(righe);
  assert.deepEqual(
    automatici.map((r) => r.riferimento),
    ["a", "d"],
  );
  assert.deepEqual(
    daVedere.map((r) => r.riferimento),
    ["b", "c"],
  );
  assert.equal(automatici.length + daVedere.length, righe.length, "non se ne perde nessuno");
});

test("i movimenti di esempio finiscono dalla parte giusta", () => {
  // Esempi: quello che deve passare e quello che no.
  const casi: Array<[string, boolean]> = [
    ["Betsson · MARIO ROSSI", true],
    ["Camping Cigno Bianco", true],
    ["Aspitroma Ovest · MARIO ROSSI", false],
    ["INSTANT TRANSFER · Data accredito: 11/08/2026", false],
    ["Sito Davide", false],
    ["tabaccaio", false],
  ];

  for (const [descrizione, atteso] of casi) {
    const g = indovinaConFonte(descrizione, false, CATEGORIE, []);
    const esito = sicuro({
      ...base,
      descrizione,
      categoriaId: g.categoryId,
      fonte: g.fonte,
      prova: g.prova,
    });
    assert.equal(esito, atteso, `«${descrizione}» doveva ${atteso ? "passare" : "restare in attesa"}`);
  }
});
