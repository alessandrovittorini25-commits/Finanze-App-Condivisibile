import type { Category } from "./types";

/**
 * Lettura degli estratti conto scaricati dalla banca.
 *
 * Ogni banca esporta a modo suo: chi mette una colonna «Importo» con il segno,
 * chi due colonne separate per entrate e uscite, chi la data all'italiana e chi
 * all'inglese. Qui non si dà per scontato nessun formato: si legge il file, si
 * indovina il significato delle colonne, e l'utente conferma o corregge.
 *
 * Tutto quello che sta in questo file è puro calcolo su testo: nessun accesso
 * al database, perché serve anche al componente che gira nel browser.
 */

export type Tabella = { intestazioni: string[]; righe: string[][] };

export type Mappa = {
  data: number;
  descrizione: number;
  /** Colonna unica con il segno (uscite negative). */
  importo: number;
  /** Oppure due colonne separate: allora `importo` vale -1. */
  entrata: number;
  uscita: number;
};

export type RigaImport = {
  /** Riga originale del file, per poterla rimostrare in caso di dubbio. */
  n: number;
  data: string;
  descrizione: string;
  /** Positivo = entrata, negativo = uscita. */
  centesimi: number;
  categoriaId: number | null;
  /** true se un movimento identico è già in archivio. */
  duplicato: boolean;
  includi: boolean;
};

/* ------------------------------------------------------------------ lettura */

/** Il separatore più frequente fuori dalle virgolette vince. */
function trovaSeparatore(testo: string): string {
  const prime = testo.split(/\r?\n/).slice(0, 5).join("\n");
  const candidati = [";", "\t", ",", "|"];
  let migliore = ";";
  let max = -1;
  for (const c of candidati) {
    const n = prime.split(c).length - 1;
    if (n > max) {
      max = n;
      migliore = c;
    }
  }
  return migliore;
}

/** CSV con virgolette, campi multilinea e virgolette raddoppiate. */
function dividiCsv(testo: string, sep: string): string[][] {
  const righe: string[][] = [];
  let campo = "";
  let riga: string[] = [];
  let dentroVirgolette = false;

  for (let i = 0; i < testo.length; i++) {
    const c = testo[i];

    if (dentroVirgolette) {
      if (c === '"') {
        if (testo[i + 1] === '"') {
          campo += '"';
          i++;
        } else {
          dentroVirgolette = false;
        }
      } else {
        campo += c;
      }
      continue;
    }

    if (c === '"') {
      dentroVirgolette = true;
    } else if (c === sep) {
      riga.push(campo.trim());
      campo = "";
    } else if (c === "\n") {
      riga.push(campo.trim());
      campo = "";
      righe.push(riga);
      riga = [];
    } else if (c !== "\r") {
      campo += c;
    }
  }
  riga.push(campo.trim());
  if (riga.some((v) => v !== "")) righe.push(riga);

  return righe.filter((r) => r.some((v) => v !== ""));
}

/**
 * Trasforma il file in tabella. Le banche mettono spesso qualche riga di
 * intestazione prima dei dati veri («Estratto conto di…», il saldo, una riga
 * vuota): come intestazione prendiamo la prima riga con almeno tre colonne
 * piene, seguita da righe della stessa larghezza.
 */
export function leggiTabella(testo: string): Tabella {
  const senzaBom = testo.replace(/^﻿/, "");
  const tutte = dividiCsv(senzaBom, trovaSeparatore(senzaBom));
  if (tutte.length === 0) return { intestazioni: [], righe: [] };

  let iTestata = 0;
  let larghezza = 0;
  for (let i = 0; i < Math.min(tutte.length, 25); i++) {
    const piene = tutte[i].filter((v) => v !== "").length;
    const dopo = tutte[i + 1]?.filter((v) => v !== "").length ?? 0;
    if (piene >= 3 && dopo >= 2 && piene >= larghezza) {
      iTestata = i;
      larghezza = piene;
      break;
    }
  }

  const intestazioni = tutte[iTestata].map((h, i) => h || `Colonna ${i + 1}`);
  const righe = tutte.slice(iTestata + 1).filter((r) => r.length >= 2);
  return { intestazioni, righe };
}

/* --------------------------------------------------------------- conversioni */

const MESI_BREVI: Record<string, number> = {
  gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6,
  lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12,
  jan: 1, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, dec: 12,
};

/** Riconosce 31/12/2026, 2026-12-31, 31-12-26, «31 dic 2026». */
export function leggiData(v: string): string | null {
  const s = v.trim();
  if (!s) return null;

  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return componi(+iso[1], +iso[2], +iso[3]);

  const ita = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (ita) {
    const anno = +ita[3] < 100 ? 2000 + +ita[3] : +ita[3];
    return componi(anno, +ita[2], +ita[1]);
  }

  const testuale = s.match(/^(\d{1,2})\s+([a-zA-Zàèéìòù]{3})[a-zA-Zàèéìòù]*\.?\s+(\d{4})/);
  if (testuale) {
    const m = MESI_BREVI[testuale[2].toLowerCase()];
    if (m) return componi(+testuale[3], m, +testuale[1]);
  }
  return null;
}

function componi(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Importo in centesimi. Regge «1.234,56», «1,234.56», «-45,00», «45,00-»
 * (il meno in coda di certi tracciati bancari) e «(45,00)».
 */
export function leggiImporto(v: string): number | null {
  let s = v.replace(/[€$£\s ]/g, "").trim();
  if (!s) return null;

  let negativo = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negativo = true;
    s = s.slice(1, -1);
  }
  if (s.endsWith("-")) {
    negativo = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-")) {
    negativo = true;
    s = s.slice(1);
  }
  if (s.startsWith("+")) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s)) return null;

  const ultimaVirgola = s.lastIndexOf(",");
  const ultimoPunto = s.lastIndexOf(".");
  let normale: string;
  if (ultimaVirgola > ultimoPunto) normale = s.replace(/\./g, "").replace(",", ".");
  else if (ultimoPunto > ultimaVirgola) normale = s.replace(/,/g, "");
  else normale = s.replace(/[.,]/g, "");

  const n = Number(normale);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) * (negativo ? -1 : 1);
}

/* ------------------------------------------------------ indovina le colonne */

const parole = (s: string) => s.toLowerCase().replace(/[^a-zà-ù]/g, "");

/** Assegna un punteggio a ogni colonna e sceglie la migliore per ogni ruolo. */
export function indovinaMappa(t: Tabella): Mappa {
  const n = t.intestazioni.length;
  const campione = t.righe.slice(0, 30);
  const testa = t.intestazioni.map(parole);

  const valori = (i: number) => campione.map((r) => r[i] ?? "").filter((v) => v !== "");
  const quota = (i: number, f: (v: string) => boolean) => {
    const v = valori(i);
    return v.length ? v.filter(f).length / v.length : 0;
  };

  let data = -1;
  let migliorData = 0;
  for (let i = 0; i < n; i++) {
    const dalNome = /data|date|giorno|valuta|contabile/.test(testa[i]) ? 0.5 : 0;
    // La data contabile è più utile di quella valuta, ma se c'è solo quella va bene.
    const meno = /valuta/.test(testa[i]) ? 0.15 : 0;
    const p = quota(i, (v) => leggiData(v) !== null) + dalNome - meno;
    if (p > migliorData && p > 0.5) {
      migliorData = p;
      data = i;
    }
  }

  const numerica = (i: number) => quota(i, (v) => leggiImporto(v) !== null);

  let entrata = -1;
  let uscita = -1;
  for (let i = 0; i < n; i++) {
    if (numerica(i) < 0.5) continue;
    if (/entrate|accrediti|avere|dare?avere|incassi|credit/.test(testa[i]) && entrata < 0) entrata = i;
    if (/uscite|addebiti|dare|pagamenti|debit/.test(testa[i]) && uscita < 0) uscita = i;
  }

  let importo = -1;
  if (entrata < 0 || uscita < 0) {
    entrata = -1;
    uscita = -1;
    let miglior = 0;
    for (let i = 0; i < n; i++) {
      if (i === data) continue;
      const num = numerica(i);
      if (num < 0.7) continue;
      const dalNome = /importo|amount|valore|somma/.test(testa[i]) ? 0.6 : 0;
      // Il saldo progressivo assomiglia a un importo: va escluso.
      const saldo = /saldo|balance|disponibil/.test(testa[i]) ? 1 : 0;
      const conSegno = quota(i, (v) => (leggiImporto(v) ?? 0) < 0) > 0.15 ? 0.3 : 0;
      const p = num + dalNome + conSegno - saldo;
      if (p > miglior) {
        miglior = p;
        importo = i;
      }
    }
  }

  let descrizione = -1;
  let migliorDesc = 0;
  for (let i = 0; i < n; i++) {
    if (i === data || i === importo || i === entrata || i === uscita) continue;
    const dalNome = /descrizione|causale|operazione|dettagl|note|beneficiar|esercente|merchant|description/.test(
      testa[i],
    )
      ? 0.8
      : 0;
    const lunghezza = valori(i).reduce((s, v) => s + v.length, 0) / (valori(i).length || 1) / 40;
    const p = dalNome + Math.min(lunghezza, 0.7);
    if (p > migliorDesc) {
      migliorDesc = p;
      descrizione = i;
    }
  }

  return { data, descrizione, importo, entrata, uscita };
}

/* ------------------------------------------------- indovina la categoria */

/**
 * Parole che si trovano nelle causali bancarie, associate al nome della
 * categoria predefinita. È solo un punto di partenza: ogni correzione che fai
 * viene imparata e vale più di questo elenco.
 */
const INDIZI: Array<[RegExp, string]> = [
  [/esselunga|coop|conad|carrefour|lidl|eurospin|penny|md\b|pam\b|despar|supermerc|alimentar/i, "Spesa / Supermercato"],
  [/enel|eni\b|hera|a2a|acea|iren|sorgenia|illumia|gas|luce|acqua|energia|bolletta/i, "Bollette"],
  [/tim\b|vodafone|windtre|iliad|fastweb|telecom|sky\b|dazn|netflix|spotify|disney|prime video|abbonament|icloud|google one|apple\.com\/bill/i, "Abbonamenti"],
  [/affitto|locazione|mutuo|condominio|amministrat/i, "Casa / Affitto"],
  [/trenitalia|italo|atm\b|gtt|amt\b|autostrad|telepass|benzin|carburant|eni station|q8|ip\b|tamoil|esso|parcheggi|taxi|uber|flixbus|ryanair|easyjet|ita airways/i, "Trasporti"],
  [/farmacia|parafarm|medic|dentist|analisi|ospedal|poliambulator|ottica/i, "Salute"],
  [/ristorant|pizzeri|trattori|osteri|bar\b|caffè|caffe\b|mcdonald|burger|sushi|deliveroo|glovo|just ?eat|pub\b/i, "Ristoranti / Bar"],
  [/amazon|zalando|zara|h&m|decathlon|ikea|mediaworld|unieuro|euronics|shein|temu|aliexpress/i, "Shopping"],
  [/cinema|teatro|palestra|spotify|steam|playstation|xbox|nintendo|libreria|feltrinelli|mondadori/i, "Tempo libero"],
  // Il gioco va tenuto separato dal tempo libero: mescolati, nessuno dei due
  // numeri dice più niente, e questo è quello che si vuole sapere.
  [/betsson|bet365|eurobet|snai\b|sisal|lottomatica|goldbet|starcasin|casin[òo]|planetwin|bwin|pokerstars|william ?hill|scommess|slot\b|gratta e vinci|superenalotto|duel\b/i, "Gioco e scommesse"],
  [/camping|campeggio|villaggio|hotel|albergo|b&b|bed ?and ?breakfast|airbnb|booking\.com|agriturismo|resort|ostello|traghett|tirrenia|grimaldi|moby\b|escursion|gita in barca|noleggio/i, "Vacanze e viaggi"],
  [/f24|agenzia entrate|imposta|tributo|iva\b|irpef|tari\b|imu\b|bollo/i, "Tasse"],
  [/stipendio|salario|retribuzion|emolument|cedolino|busta paga/i, "Stipendio"],
  // Senza il confine iniziale, «reso» si accendeva dentro parole come
  // «compreso» o «impreso» e classificava a caso.
  [/\brimbors|\bstorn[oi]\b|\breso\b/i, "Rimborsi"],
];

export type RegolaImparata = { parola: string; categoryId: number };

/**
 * Estrae la parola che identifica un movimento: la più lunga fatta di lettere,
 * saltando le sigle bancarie che si ripetono ovunque e non dicono nulla.
 *
 * Il difetto che ha portato alle regole qui sotto: la parola scelta era spesso
 * **uguale per tutti i movimenti di un conto**. Su Buddybank «mastercard» (c'è in
 * ogni pagamento con la carta), su Revolut «mario» (il tuo nome, in fondo a
 * ogni riga). Una correzione su un negozio diventava così la regola per tutti:
 * l'ultima categoria che avevi scelto, e un giroconto da 1.000 € verso Revolut
 * è finito da solo in «Spesa / Supermercato».
 */
const RUMORE = new Set([
  "pagamento", "pagamenti", "acquisto", "acquisti", "carta", "bancomat", "pos", "pos.",
  "addebito", "accredito", "bonifico", "sepa", "operazione", "data", "ore", "del",
  "con", "per", "presso", "spa", "srl", "italia", "italy", "www", "com", "eur",
  "disposizione", "ordinante", "beneficiario", "causale", "prelievo", "contanti",
  // Il circuito della carta e il modo di pagare: ci sono in ogni pagamento.
  "mastercard", "visa", "maestro", "commerce", "contactless", "apple pay",
  // Parole dei bonifici e degli addebiti che non dicono a chi vanno i soldi.
  "istantaneo", "istantanea", "instant", "banca", "alle", "dalle", "inviato", "ricevuto", "payment", "from", "incasso",
  "mandato", "comm", "serv", "europe", "paypal", "sarl", "transfer", "refund",
  "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto",
  "settembre", "ottobre", "novembre", "dicembre",
]);

/** Le parole di un nome: «Mario Rossi Bianchi» → mario, rossi, bianchi. */
export function paroleDelNome(nomi: string[]): Set<string> {
  const fuori = new Set<string>();
  for (const n of nomi) for (const t of String(n ?? "").toLowerCase().split(/[^a-zà-ù]+/)) if (t.length >= 4) fuori.add(t);
  return fuori;
}

/**
 * La parte della descrizione che nomina il negozio.
 *
 * Buddybank scrive tutto in una riga e mette il negozio in fondo, dopo
 * l'importo, seguito dalla città: «… DI EUR 9,00 MACELLERIA CENTRALE ROMA».
 * La città va tolta, altrimenti ogni negozio di Roma è lo stesso negozio.
 */
function parteDelNegozio(descrizione: string): string {
  const buddy = descrizione.match(/\bDI EUR [\d.,]+\s+(.+)$/i);
  if (buddy) {
    const parole = buddy[1].trim().split(/\s+/);
    return parole.length >= 2 ? parole.slice(0, -1).join(" ") : parole.join(" ");
  }
  return descrizione;
}

/** Un codice d'ordine o un identificativo («B07ya4c44»), non un nome. */
function eUnCodice(t: string): boolean {
  const cifre = (t.match(/\d/g) ?? []).length;
  return cifre / t.length >= 0.3;
}

export function chiaveDescrizione(descrizione: string, propri: Set<string> = new Set()): string | null {
  const token = parteDelNegozio(descrizione)
    .toLowerCase()
    .split(/[^a-zà-ù0-9]+/)
    .filter(
      (t) => t.length >= 4 && !RUMORE.has(t) && !/^\d+$/.test(t) && !eUnCodice(t) && !propri.has(t),
    );
  if (token.length === 0) return null;
  return token.sort((a, b) => b.length - a.length)[0];
}

/**
 * Da dove viene la categoria indovinata.
 *
 * `imparata` = gliel'hai insegnato tu correggendo quel negozio, quindi è certa.
 * `indizio` = l'ha riconosciuta dall'elenco di partenza, e allora conta **quanto**
 * ha riconosciuto: «esselunga» non lascia dubbi, «bar» sì.
 */
export type Fonte = "imparata" | "indizio" | null;

export type Indovinato = {
  categoryId: number | null;
  fonte: Fonte;
  /** Il pezzo di testo che ha fatto scattare l'indizio: serve a fidarsi o no. */
  prova: string;
};

/** Prima le regole imparate dalle tue correzioni, poi l'elenco di partenza. */
export function indovinaConFonte(
  descrizione: string,
  entrata: boolean,
  categorie: Category[],
  imparate: RegolaImparata[],
  propri: Set<string> = new Set(),
): Indovinato {
  const chiave = chiaveDescrizione(descrizione, propri);
  if (chiave) {
    const regola = imparate.find((r) => r.parola === chiave);
    const c = regola && categorie.find((x) => x.id === regola.categoryId);
    // La regola vale solo nello stesso verso in cui l'hai insegnata: con la
    // stessa persona ci si scambiano soldi in tutte e due le direzioni, e
    // senza questo controllo un pagamento in uscita diventava un rimborso.
    if (c && c.kind === (entrata ? "income" : "expense")) {
      return { categoryId: c.id, fonte: "imparata", prova: chiave };
    }
  }

  for (const [re, nome] of INDIZI) {
    const trovato = descrizione.match(re);
    if (!trovato) continue;
    const c = categorie.find(
      (c) => c.name.toLowerCase() === nome.toLowerCase() && c.kind === (entrata ? "income" : "expense"),
    );
    if (c) return { categoryId: c.id, fonte: "indizio", prova: trovato[0].trim() };
  }
  return { categoryId: null, fonte: null, prova: "" };
}

export function indovinaCategoria(
  descrizione: string,
  entrata: boolean,
  categorie: Category[],
  imparate: RegolaImparata[],
  propri: Set<string> = new Set(),
): number | null {
  return indovinaConFonte(descrizione, entrata, categorie, imparate, propri).categoryId;
}

/* -------------------------------------------------------------- preparazione */

export function preparaRighe(
  t: Tabella,
  m: Mappa,
  categorie: Category[],
  imparate: RegolaImparata[],
): RigaImport[] {
  const out: RigaImport[] = [];

  for (let i = 0; i < t.righe.length; i++) {
    const r = t.righe[i];
    const data = leggiData(r[m.data] ?? "");
    if (!data) continue;

    let centesimi: number | null = null;
    if (m.importo >= 0) {
      centesimi = leggiImporto(r[m.importo] ?? "");
    } else {
      const e = m.entrata >= 0 ? leggiImporto(r[m.entrata] ?? "") : null;
      const u = m.uscita >= 0 ? leggiImporto(r[m.uscita] ?? "") : null;
      if (e && e !== 0) centesimi = Math.abs(e);
      else if (u && u !== 0) centesimi = -Math.abs(u);
    }
    if (centesimi === null || centesimi === 0) continue;

    const descrizione = (r[m.descrizione] ?? "").replace(/\s+/g, " ").trim().slice(0, 200);

    out.push({
      n: i,
      data,
      descrizione,
      centesimi,
      categoriaId: indovinaCategoria(descrizione, centesimi > 0, categorie, imparate),
      duplicato: false,
      includi: true,
    });
  }

  return out.sort((a, b) => a.data.localeCompare(b.data));
}
