import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GIORNI_TOLLERANZA,
  PROVA_MINIMA,
  type Candidato,
  giudica,
  movimentiSpezzati,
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
  // Due Esselunga da 20 € sono due spese diverse. Abbinare quella sbagliata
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

test("descrizioni reali finiscono dalla parte giusta", () => {
  // Presi da un estratto conto vero, con i nomi cambiati: quello che deve passare e quello che no.
  const casi: Array<[string, boolean]> = [
    ["Esselunga · MARIO ROSSI BIANCHI", true],
    ["Camping Cigno Bianco", true],
    ["Aspitroma Ovest · MARIO ROSSI BIANCHI", false],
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

/* ------------------------------- la banca spezza un acquisto in più righe */

/** L'acquisto vero del 15 ottobre: 4 quote SWDA a 130 €, pagate su Fineco. */
const ACQUISTO = { id: 296, kind: "expense", amount_cents: 52000, date: "2026-10-15" };

/** Come le scrive Fineco: prefisso identico, quantità diversa in coda. */
const titoli = (quote: string) =>
  `Compravendita Titoli Ishs Cr Wd Usd-Ac Qta/Val.nom. ${quote},000000`;

test("due addebiti che sommano al tuo movimento sono quel movimento", () => {
  // Il caso vero: Fineco ha pubblicato l'acquisto da 520 € come 130 + 390.
  const spezzati = movimentiSpezzati(
    [
      { riferimento: "a", centesimi: -13000, data: "2026-10-19", descrizione: titoli("1") },
      { riferimento: "b", centesimi: -39000, data: "2026-10-19", descrizione: titoli("3") },
    ],
    [ACQUISTO],
  );
  assert.equal(spezzati.length, 1);
  assert.equal(spezzati[0].id, 296);
  assert.deepEqual(spezzati[0].riferimenti.sort(), ["a", "b"]);
});

test("tre pezzi vanno, quattro no: oltre si somma per caso", () => {
  const tre = [
    { riferimento: "a", centesimi: -20000, data: "2026-10-16", descrizione: titoli("1") },
    { riferimento: "b", centesimi: -20000, data: "2026-10-16", descrizione: titoli("3") },
    { riferimento: "c", centesimi: -12000, data: "2026-10-16", descrizione: titoli("2") },
  ];
  assert.equal(movimentiSpezzati(tre, [ACQUISTO]).length, 1);

  const quattro = [
    ...tre.map((p) => ({ ...p, centesimi: -13000 })),
    { riferimento: "d", centesimi: -13000, data: "2026-10-16", descrizione: titoli("2") },
  ];
  assert.equal(movimentiSpezzati(quattro, [ACQUISTO]).length, 0);
});

test("la somma deve tornare esatta, al centesimo", () => {
  const quasi = [
    { riferimento: "a", centesimi: -13000, data: "2026-10-19", descrizione: titoli("1") },
    { riferimento: "b", centesimi: -38999, data: "2026-10-19", descrizione: titoli("3") },
  ];
  assert.deepEqual(movimentiSpezzati(quasi, [ACQUISTO]), []);
});

test("fuori tolleranza non si abbina", () => {
  const giorni = GIORNI_TOLLERANZA + 1;
  const tardi = new Date(Date.parse("2026-10-15T00:00:00Z") + giorni * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const righe = [
    { riferimento: "a", centesimi: -13000, data: tardi, descrizione: titoli("1") },
    { riferimento: "b", centesimi: -39000, data: tardi, descrizione: titoli("3") },
  ];
  assert.deepEqual(movimentiSpezzati(righe, [ACQUISTO]), []);
});

test("entrate e uscite non si mescolano", () => {
  // 390 in uscita e 130 in entrata non fanno un'uscita da 520.
  const righe = [
    { riferimento: "a", centesimi: -39000, data: "2026-10-19", descrizione: titoli("1") },
    { riferimento: "b", centesimi: 13000, data: "2026-10-19", descrizione: titoli("3") },
  ];
  assert.deepEqual(movimentiSpezzati(righe, [ACQUISTO]), []);
});

test("una riga sola non è un movimento spezzato", () => {
  // Quel caso lo copre `stessoMovimento`: qui non deve passare, altrimenti lo
  // stesso abbinamento verrebbe fatto due volte da due regole diverse.
  const righe = [{ riferimento: "a", centesimi: -52000, data: "2026-10-19", descrizione: titoli("1") }];
  assert.deepEqual(movimentiSpezzati(righe, [ACQUISTO]), []);
  assert.equal(stessoMovimento(righe[0], [ACQUISTO]), 296);
});

test("un movimento spiegabile in due modi resta da guardare a te", () => {
  // 520 = 130 + 390, ma anche 260 + 260: quale sia l'acquisto non lo sappiamo.
  const righe = [
    { riferimento: "a", centesimi: -13000, data: "2026-10-19", descrizione: titoli("1") },
    { riferimento: "b", centesimi: -39000, data: "2026-10-19", descrizione: titoli("3") },
    { riferimento: "c", centesimi: -26000, data: "2026-10-19", descrizione: titoli("2") },
    { riferimento: "d", centesimi: -26000, data: "2026-10-19", descrizione: titoli("2") },
  ];
  assert.deepEqual(movimentiSpezzati(righe, [ACQUISTO]), []);
});

test("la stessa riga non può servire a due movimenti", () => {
  const righe = [
    { riferimento: "a", centesimi: -13000, data: "2026-10-19", descrizione: titoli("1") },
    { riferimento: "b", centesimi: -39000, data: "2026-10-19", descrizione: titoli("3") },
  ];
  const due = [ACQUISTO, { id: 297, kind: "expense", amount_cents: 52000, date: "2026-10-16" }];
  assert.deepEqual(movimentiSpezzati(righe, due), []);
});

test("due acquisti spezzati distinti si abbinano entrambi", () => {
  // Gruppi che non si toccano: nessun dubbio da sciogliere, quindi passano.
  const righe = [
    { riferimento: "a", centesimi: -13000, data: "2026-10-19", descrizione: titoli("1") },
    { riferimento: "b", centesimi: -39000, data: "2026-10-19", descrizione: titoli("3") },
    { riferimento: "c", centesimi: -10000, data: "2026-10-02", descrizione: titoli("2") },
    { riferimento: "d", centesimi: -5000, data: "2026-10-02", descrizione: titoli("2") },
  ];
  const due = [ACQUISTO, { id: 300, kind: "expense", amount_cents: 15000, date: "2026-10-01" }];
  const spezzati = movimentiSpezzati(righe, due);
  assert.equal(spezzati.length, 2);
  assert.deepEqual(spezzati.map((x) => x.id).sort(), [296, 300]);
});

test("i movimenti già attaccati alla banca non c'entrano", () => {
  // `aMano` contiene solo i tuoi, senza riferimento: se gli si passasse anche
  // quelli già abbinati, un acquisto verrebbe spiegato due volte.
  assert.deepEqual(movimentiSpezzati([], [ACQUISTO]), []);
});

test("pezzi con date diverse non sono lo stesso movimento", () => {
  // La banca pubblica insieme i pezzi di un unico addebito: due date diverse
  // vogliono dire due cose diverse che per caso fanno quella cifra.
  const righe = [
    { riferimento: "a", centesimi: -13000, data: "2026-10-19", descrizione: titoli("1") },
    { riferimento: "b", centesimi: -39000, data: "2026-10-16", descrizione: titoli("3") },
  ];
  assert.deepEqual(movimentiSpezzati(righe, [ACQUISTO]), []);
});

test("due spese che non si somigliano restano due spese", () => {
  // È il falso positivo da evitare: la somma torna, ma un Amazon e un bar non
  // sono i pezzi di niente. Senza questo controllo l'app li nasconderebbe.
  const righe = [
    {
      riferimento: "a",
      centesimi: -13000,
      data: "2026-10-19",
      descrizione: "amazon.it · LUCA VERDI",
    },
    {
      riferimento: "b",
      centesimi: -39000,
      data: "2026-10-19",
      descrizione: "Packlink - Auctane Sl · LUCA VERDI",
    },
  ];
  assert.deepEqual(movimentiSpezzati(righe, [ACQUISTO]), []);
});

test("due addebiti uguali dello stesso negozio tornerebbero: per questo la regola non li vede mai", () => {
  // Due Esselunga da 20 € lo stesso giorno, con una tua spesa da 40 € lì
  // accanto: la somma torna e le descrizioni sono identiche, quindi la regola
  // da sola abboccherebbe. È il motivo per cui `sincronizzaBanche` le passa
  // **solo** i movimenti nati da un acquisto in Investimenti: una spesa
  // scritta a mano non le arriva nemmeno.
  const righe = [
    { riferimento: "a", centesimi: -2000, data: "2026-10-19", descrizione: "Esselunga Spa" },
    { riferimento: "b", centesimi: -2000, data: "2026-10-19", descrizione: "Esselunga Spa" },
  ];
  const mio = { id: 400, kind: "expense", amount_cents: 4000, date: "2026-10-19" };
  assert.equal(movimentiSpezzati(righe, [mio]).length, 1);
});
