/**
 * Catalogo degli strumenti più comuni per un investitore italiano.
 *
 * Serve per due motivi:
 *  1. cercando "msci world" su Yahoo escono decine di quotazioni sparse su
 *     mille borse, e non è ovvio quale scegliere: qui trovi le versioni che
 *     compri davvero da un broker italiano, con la borsa scritta chiara;
 *  2. la ricerca funziona anche quando Yahoo non risponde, perché questa
 *     lista sta dentro l'app.
 *
 * Il codice fra parentesi (IE00…) è l'**ISIN**: è il codice univoco del fondo,
 * lo stesso che vedi sul tuo broker. Lo stesso ETF quotato su borse diverse ha
 * lo stesso ISIN ma un ticker diverso.
 */

export type VoceCatalogo = {
  /** Simbolo Yahoo, comprensivo del suffisso della borsa (.MI = Milano). */
  symbol: string;
  name: string;
  /** Dove è quotato, in italiano. */
  borsa: string;
  isin?: string;
  /** Parole con cui l'utente potrebbe cercarlo. */
  chiavi: string[];
  /** Più è alto, più esce in cima (le quotazioni italiane per prime). */
  peso: number;
};

const ETF: VoceCatalogo[] = [
  // ---------------------------------------------------------- MSCI World
  {
    symbol: "SWDA.MI",
    name: "iShares Core MSCI World (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00B4L5Y983",
    chiavi: ["msci world", "world", "mondo", "globale", "ishares", "swda", "acc"],
    peso: 100,
  },
  {
    symbol: "EUNL.DE",
    name: "iShares Core MSCI World (ad accumulazione)",
    borsa: "Xetra (Francoforte)",
    isin: "IE00B4L5Y983",
    chiavi: ["msci world", "world", "mondo", "globale", "ishares", "eunl"],
    peso: 92,
  },
  {
    symbol: "IWDA.AS",
    name: "iShares Core MSCI World (ad accumulazione)",
    borsa: "Amsterdam",
    isin: "IE00B4L5Y983",
    chiavi: ["msci world", "world", "mondo", "globale", "ishares", "iwda"],
    peso: 90,
  },
  {
    symbol: "XDWD.DE",
    name: "Xtrackers MSCI World (ad accumulazione)",
    borsa: "Xetra (Francoforte)",
    isin: "IE00BJ0KDQ92",
    chiavi: ["msci world", "world", "mondo", "globale", "xtrackers", "xdwd"],
    peso: 80,
  },

  // ------------------------------------------------------ FTSE All-World
  {
    symbol: "VWCE.MI",
    name: "Vanguard FTSE All-World (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00BK5BQT80",
    chiavi: ["all world", "all-world", "ftse all world", "vanguard", "vwce", "mondo", "globale"],
    peso: 98,
  },
  {
    symbol: "VWCE.DE",
    name: "Vanguard FTSE All-World (ad accumulazione)",
    borsa: "Xetra (Francoforte)",
    isin: "IE00BK5BQT80",
    chiavi: ["all world", "all-world", "ftse all world", "vanguard", "vwce"],
    peso: 91,
  },
  {
    symbol: "VWRL.MI",
    name: "Vanguard FTSE All-World (a distribuzione, paga dividendi)",
    borsa: "Borsa Italiana",
    isin: "IE00B3RBWM25",
    chiavi: ["all world", "vanguard", "vwrl", "dividendi", "distribuzione"],
    peso: 85,
  },

  // ----------------------------------------------------------- S&P 500
  {
    symbol: "CSSPX.MI",
    name: "iShares Core S&P 500 (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00B5BMR087",
    chiavi: ["s&p", "sp500", "s&p 500", "500", "america", "usa", "ishares", "csspx"],
    peso: 97,
  },
  {
    symbol: "SXR8.DE",
    name: "iShares Core S&P 500 (ad accumulazione)",
    borsa: "Xetra (Francoforte)",
    isin: "IE00B5BMR087",
    chiavi: ["s&p", "sp500", "s&p 500", "america", "usa", "ishares", "sxr8"],
    peso: 88,
  },
  {
    symbol: "VUAA.MI",
    name: "Vanguard S&P 500 (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00BFMXXD54",
    chiavi: ["s&p", "sp500", "s&p 500", "america", "usa", "vanguard", "vuaa"],
    peso: 87,
  },
  {
    symbol: "VUSA.MI",
    name: "Vanguard S&P 500 (a distribuzione, paga dividendi)",
    borsa: "Borsa Italiana",
    isin: "IE00B3XXRP09",
    chiavi: ["s&p", "sp500", "america", "usa", "vanguard", "vusa", "dividendi"],
    peso: 82,
  },

  // --------------------------------------------------------- Nasdaq 100
  {
    symbol: "CSNDX.MI",
    name: "iShares Nasdaq 100 (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00B53SZB19",
    chiavi: ["nasdaq", "nasdaq 100", "tecnologia", "tech", "ishares", "csndx"],
    peso: 95,
  },
  {
    symbol: "EQQQ.MI",
    name: "Invesco EQQQ Nasdaq 100",
    borsa: "Borsa Italiana",
    isin: "IE0032077012",
    chiavi: ["nasdaq", "nasdaq 100", "tecnologia", "tech", "invesco", "eqqq"],
    peso: 89,
  },

  // ------------------------------------------------------- Paesi emergenti
  {
    symbol: "EIMI.MI",
    name: "iShares Core MSCI Emerging Markets IMI (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00BKM4GZ66",
    chiavi: ["emergenti", "emerging", "emerging markets", "msci em", "ishares", "eimi"],
    peso: 94,
  },
  {
    symbol: "IS3N.DE",
    name: "iShares Core MSCI Emerging Markets IMI (ad accumulazione)",
    borsa: "Xetra (Francoforte)",
    isin: "IE00BKM4GZ66",
    chiavi: ["emergenti", "emerging markets", "msci em", "ishares", "is3n"],
    peso: 84,
  },

  // ---------------------------------------------------------- Europa
  {
    symbol: "IMEU.MI",
    name: "iShares MSCI Europe (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00B4K48X80",
    chiavi: ["europa", "msci europe", "europe", "ishares", "imeu"],
    peso: 93,
  },
  {
    symbol: "CSSX5E.MI",
    name: "iShares Core EURO STOXX 50 (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00B53L3W79",
    chiavi: ["eurostoxx", "euro stoxx", "stoxx 50", "europa", "ishares"],
    peso: 86,
  },

  // ------------------------------------------------------ Obbligazioni
  {
    symbol: "AGGH.MI",
    name: "iShares Core Global Aggregate Bond, coperto in euro (ad accumulazione)",
    borsa: "Borsa Italiana",
    isin: "IE00BDBRDM35",
    chiavi: ["obbligazioni", "bond", "aggregate", "reddito fisso", "ishares", "aggh"],
    peso: 90,
  },

  // ------------------------------------------------------------- Oro
  {
    symbol: "SGLD.MI",
    name: "Invesco Physical Gold (ETC su oro fisico)",
    borsa: "Borsa Italiana",
    isin: "IE00B579F325",
    chiavi: ["oro", "gold", "invesco", "sgld", "materie prime"],
    peso: 90,
  },
  {
    symbol: "4GLD.DE",
    name: "Xetra-Gold (ETC su oro fisico)",
    borsa: "Xetra (Francoforte)",
    isin: "DE000A0S9GB0",
    chiavi: ["oro", "gold", "xetra gold", "4gld"],
    peso: 80,
  },
];

/** Azioni molto cercate: se Yahoo non risponde, almeno queste si trovano. */
const AZIONI: VoceCatalogo[] = [
  { symbol: "AAPL", isin: "US0378331005", name: "Apple", borsa: "Nasdaq (USA)", chiavi: ["apple", "aapl"], peso: 96 },
  { symbol: "MSFT", isin: "US5949181045", name: "Microsoft", borsa: "Nasdaq (USA)", chiavi: ["microsoft", "msft"], peso: 96 },
  { symbol: "GOOGL", isin: "US02079K3059", name: "Alphabet (Google)", borsa: "Nasdaq (USA)", chiavi: ["google", "alphabet", "googl"], peso: 96 },
  { symbol: "AMZN", isin: "US0231351067", name: "Amazon", borsa: "Nasdaq (USA)", chiavi: ["amazon", "amzn"], peso: 96 },
  { symbol: "NVDA", isin: "US67066G1040", name: "NVIDIA", borsa: "Nasdaq (USA)", chiavi: ["nvidia", "nvda"], peso: 96 },
  { symbol: "TSLA", isin: "US88160R1014", name: "Tesla", borsa: "Nasdaq (USA)", chiavi: ["tesla", "tsla"], peso: 96 },
  { symbol: "META", isin: "US30303M1027", name: "Meta (Facebook)", borsa: "Nasdaq (USA)", chiavi: ["meta", "facebook"], peso: 95 },
  { symbol: "ENI.MI", isin: "IT0003132476", name: "Eni", borsa: "Borsa Italiana", chiavi: ["eni"], peso: 95 },
  { symbol: "ENEL.MI", isin: "IT0003128367", name: "Enel", borsa: "Borsa Italiana", chiavi: ["enel"], peso: 95 },
  { symbol: "ISP.MI", isin: "IT0000072618", name: "Intesa Sanpaolo", borsa: "Borsa Italiana", chiavi: ["intesa", "sanpaolo", "isp"], peso: 95 },
  { symbol: "UCG.MI", isin: "IT0005239360", name: "UniCredit", borsa: "Borsa Italiana", chiavi: ["unicredit", "ucg"], peso: 95 },
  { symbol: "RACE.MI", isin: "NL0011585146", name: "Ferrari", borsa: "Borsa Italiana", chiavi: ["ferrari", "race"], peso: 95 },
  { symbol: "STLAM.MI", isin: "NL00150001Q9", name: "Stellantis", borsa: "Borsa Italiana", chiavi: ["stellantis", "fiat"], peso: 94 },
  { symbol: "G.MI", isin: "IT0000062072", name: "Generali", borsa: "Borsa Italiana", chiavi: ["generali"], peso: 94 },
  { symbol: "LDO.MI", isin: "IT0003856405", name: "Leonardo", borsa: "Borsa Italiana", chiavi: ["leonardo", "ldo"], peso: 94 },
];

export const CATALOGO: VoceCatalogo[] = [...ETF, ...AZIONI];

/** Toglie accenti e punteggiatura per confrontare "S&P 500" con "sp 500". */
function normalizza(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type RisultatoCatalogo = VoceCatalogo & { punteggio: number };

/** Cerca nel catalogo interno. Nessuna rete: risponde sempre. */
export function cercaNelCatalogo(query: string): RisultatoCatalogo[] {
  const q = normalizza(query);
  if (q.length < 2) return [];

  const risultati: RisultatoCatalogo[] = [];

  for (const voce of CATALOGO) {
    const symbol = normalizza(voce.symbol);
    const nome = normalizza(voce.name);
    const isin = (voce.isin ?? "").toLowerCase();
    let punteggio = 0;

    if (symbol === q || symbol.split(" ")[0] === q) punteggio = 300;
    else if (isin && isin === q.replace(/ /g, "")) punteggio = 300;
    else if (symbol.startsWith(q)) punteggio = 220;
    else if (voce.chiavi.some((k) => normalizza(k) === q)) punteggio = 200;
    else if (nome.includes(q)) punteggio = 160;
    else if (voce.chiavi.some((k) => normalizza(k).includes(q))) punteggio = 140;
    else if (q.split(" ").length > 1 && q.split(" ").every((p) => nome.includes(p) || voce.chiavi.some((k) => normalizza(k).includes(p)))) {
      punteggio = 150;
    }

    if (punteggio > 0) risultati.push({ ...voce, punteggio: punteggio + voce.peso / 10 });
  }

  return risultati.sort((a, b) => b.punteggio - a.punteggio);
}
