import { cercaNelCatalogo } from "./catalogo";
import { all, run } from "./db";
import type { AssetKind, Quote } from "./types";

/**
 * Prezzi live.
 *  - Crypto     → CoinGecko (gratis, senza chiave, già quotato in euro)
 *  - Azioni/ETF → Yahoo Finance (gratis, senza chiave, quotato in valuta locale)
 *  - Cambio     → Frankfurter (dati BCE) per convertire in euro
 *
 * Tre accorgimenti tengono l'app veloce e le API contente:
 *  1. una cache in memoria di un minuto, così l'aggiornamento automatico non
 *     genera una chiamata a ogni ridisegno della pagina;
 *  2. **una sola** richiesta per tutte le azioni insieme (endpoint `spark`):
 *     chiedendone una per titolo Yahoo risponde 429 "Too Many Requests";
 *  3. l'ultimo prezzo conosciuto salvato su disco: se le API non rispondono, o
 *     sei senza internet, l'app mostra comunque un valore segnalandolo come vecchio.
 */

const CRYPTO_TTL = 60_000; // 1 minuto: le crypto si muovono sempre
const STOCK_TTL = 120_000; // 2 minuti: le borse sono più lente e Yahoo più permaloso
const FX_TTL = 6 * 60 * 60_000; // 6 ore
const HISTORY_TTL = 15 * 60_000; // 15 minuti
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

type CacheEntry<T> = { value: T; at: number };

const globalForPrices = globalThis as unknown as {
  __finanzeQuotes?: Map<string, CacheEntry<Quote>>;
  __finanzeFx?: CacheEntry<Record<string, number>>;
  __finanzeHistory?: Map<string, CacheEntry<HistoryPoint[]>>;
};

const quoteCache = (globalForPrices.__finanzeQuotes ??= new Map());
const historyCache = (globalForPrices.__finanzeHistory ??= new Map());

export function assetKey(kind: AssetKind, providerId: string) {
  return `${kind}:${providerId}`;
}

/** Un titolo di cui vogliamo il prezzo. `currency` può essere vuota: la scopriamo noi. */
export type QuoteTarget = {
  kind: AssetKind;
  provider_id: string;
  currency?: string;
  isin?: string;
};

const attesa = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url: string, timeoutMs = 12_000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json", "Accept-Language": "en-US,en;q=0.9" },
      cache: "no-store",
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Come `fetchJson`, ma se Yahoo risponde "troppe richieste" riprova una volta
 * sull'altro suo server (query2) dopo una breve pausa.
 */
async function fetchYahoo(path: string): Promise<unknown> {
  try {
    return await fetchJson(`https://query1.finance.yahoo.com${path}`);
  } catch (e) {
    const messaggio = e instanceof Error ? e.message : "";
    if (!/429|5\d\d/.test(messaggio)) throw e;
    await attesa(800);
    return fetchJson(`https://query2.finance.yahoo.com${path}`);
  }
}

/* ------------------------------------------------------------------ cambio */

/** Tassi di conversione VALUTA → EUR (es. { USD: 0.86, GBP: 1.15 }). */
async function getFxRates(): Promise<Record<string, number>> {
  const cached = globalForPrices.__finanzeFx;
  if (cached && Date.now() - cached.at < FX_TTL) return cached.value;
  try {
    const data = (await fetchJson("https://api.frankfurter.dev/v1/latest?base=EUR")) as {
      rates: Record<string, number>;
    };
    const toEur: Record<string, number> = { EUR: 1 };
    for (const [cur, rate] of Object.entries(data.rates ?? {})) {
      if (rate > 0) toEur[cur] = 1 / rate;
    }
    globalForPrices.__finanzeFx = { value: toEur, at: Date.now() };
    return toEur;
  } catch {
    // Meglio un cambio di ieri che nessun prezzo: teniamo l'ultimo noto.
    return cached?.value ?? { EUR: 1 };
  }
}

/** Converte un prezzo in euro. `GBp` = penny inglesi, un centesimo di sterlina. */
function toEur(price: number, currency: string, rates: Record<string, number>) {
  const cur = (currency || "EUR").toUpperCase();
  if (currency === "GBp" || cur === "GBX") return price * ((rates.GBP ?? 1) / 100);
  return price * (rates[cur] ?? 1);
}

/* ------------------------------------------------- cache su disco dei prezzi */

type CachedRow = {
  key: string;
  price_eur: number;
  price_native: number;
  currency: string;
  change24: number | null;
  updated_at: string;
};

function salvaSuDisco(key: string, q: Quote) {
  try {
    run(
      `INSERT INTO quote_cache (key, price_eur, price_native, currency, change24, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET price_eur = excluded.price_eur,
                                      price_native = excluded.price_native,
                                      currency = excluded.currency,
                                      change24 = excluded.change24,
                                      updated_at = excluded.updated_at`,
      key,
      q.priceEur,
      q.priceNative,
      q.currency,
      q.change24,
      q.at,
    );
  } catch {
    // La cache è un di più: se il salvataggio fallisce l'app continua a funzionare.
  }
}

function leggiDaDisco(keys: string[]): Map<string, Quote> {
  const out = new Map<string, Quote>();
  if (keys.length === 0) return out;
  try {
    const rows = all<CachedRow>(
      `SELECT * FROM quote_cache WHERE key IN (${keys.map(() => "?").join(",")})`,
      ...keys,
    );
    for (const r of rows) {
      out.set(r.key, {
        priceEur: r.price_eur,
        priceNative: r.price_native,
        currency: r.currency,
        change24: r.change24,
        at: r.updated_at,
        stale: true,
      });
    }
  } catch {
    /* nessuna cache disponibile */
  }
  return out;
}

/** La valuta scoperta va ricordata: serve per chiedere i prezzi in blocco. */
function salvaValuta(providerId: string, currency: string) {
  try {
    run("UPDATE assets SET currency = ? WHERE kind = 'stock' AND provider_id = ?", currency, providerId);
  } catch {
    /* non è un problema: la riscopriamo al prossimo giro */
  }
}

/* ------------------------------------------------------------------ crypto */

async function fetchCrypto(ids: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (ids.length === 0) return out;
  const url =
    "https://api.coingecko.com/api/v3/simple/price" +
    `?ids=${encodeURIComponent(ids.join(","))}&vs_currencies=eur&include_24hr_change=true`;
  const data = (await fetchJson(url)) as Record<string, { eur?: number; eur_24h_change?: number }>;
  const adesso = new Date().toISOString();
  for (const id of ids) {
    const row = data?.[id];
    if (!row || typeof row.eur !== "number") continue;
    out.set(assetKey("crypto", id), {
      priceEur: row.eur,
      priceNative: row.eur,
      currency: "EUR",
      change24: typeof row.eur_24h_change === "number" ? row.eur_24h_change : null,
      at: adesso,
      stale: false,
    });
  }
  return out;
}

/* ------------------------------------------------------------------- azioni */

type YahooMeta = {
  currency?: string;
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  previousClose?: number;
};

function daMeta(meta: YahooMeta | undefined, rates: Record<string, number>): Quote | null {
  const price = meta?.regularMarketPrice;
  if (typeof price !== "number" || !Number.isFinite(price)) return null;
  const currency = meta?.currency ?? "USD";
  // `previousClose` è la chiusura della seduta precedente: è quella giusta per
  // dire "oggi". `chartPreviousClose` invece è la chiusura prima dell'intero
  // periodo richiesto (5 giorni fa), e darebbe una variazione sbagliata.
  const prev = meta?.previousClose ?? meta?.chartPreviousClose;
  return {
    priceEur: toEur(price, currency, rates),
    priceNative: price,
    currency,
    change24: typeof prev === "number" && prev > 0 ? ((price - prev) / prev) * 100 : null,
    at: new Date().toISOString(),
    stale: false,
  };
}

/** Una sola richiesta per tutti i titoli: l'endpoint `spark` accetta più simboli. */
async function fetchStocksBatch(
  symbols: string[],
  rates: Record<string, number>,
): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (symbols.length === 0) return out;

  const data = (await fetchYahoo(
    `/v8/finance/spark?symbols=${encodeURIComponent(symbols.join(","))}&interval=1d&range=5d`,
  )) as {
    spark?: { result?: Array<{ symbol?: string; response?: Array<{ meta?: YahooMeta }> }> };
  } & Record<string, unknown>;

  // Yahoo ha due formati per questa risposta: li gestiamo entrambi.
  const risultati = data?.spark?.result;
  if (Array.isArray(risultati)) {
    for (const r of risultati) {
      const meta = r.response?.[0]?.meta;
      const q = daMeta(meta, rates);
      if (r.symbol && q) out.set(assetKey("stock", r.symbol), q);
    }
    return out;
  }

  for (const sym of symbols) {
    const riga = data?.[sym] as
      | { close?: number[]; chartPreviousClose?: number; previousClose?: number }
      | undefined;
    const chiusure = riga?.close?.filter((n) => typeof n === "number");
    const ultimo = chiusure?.[chiusure.length - 1];
    if (typeof ultimo !== "number") continue;
    // Questo formato non dice la valuta: la prende chi chiama, dal database.
    const q = daMeta(
      {
        regularMarketPrice: ultimo,
        chartPreviousClose: riga?.chartPreviousClose ?? riga?.previousClose,
        currency: "",
      },
      rates,
    );
    if (q) out.set(assetKey("stock", sym), { ...q, currency: "" });
  }
  return out;
}

/* --------------------------------------------- fonti europee, cercano per ISIN */

/**
 * Borsa di Francoforte. Copre sia gli ETF sia le azioni singole (anche quelle
 * americane, quotate lì in euro) e non ha limiti di richieste fastidiosi.
 */
async function fetchFrancoforte(isin: string): Promise<Quote | null> {
  for (const mercato of ["XETR", "XFRA"]) {
    try {
      const d = (await fetchJson(
        `https://api.boerse-frankfurt.de/v1/data/quote_box/single?isin=${encodeURIComponent(isin)}&mic=${mercato}`,
      )) as {
        lastPrice?: number;
        changeToPrevDayInPercent?: number;
        instrumentStatus?: string;
        timestampLastPrice?: string;
      };
      if (typeof d?.lastPrice === "number" && d.lastPrice > 0) {
        return {
          priceEur: d.lastPrice, // le quotazioni tedesche sono già in euro
          priceNative: d.lastPrice,
          currency: "EUR",
          change24: typeof d.changeToPrevDayInPercent === "number" ? d.changeToPrevDayInPercent : null,
          at: d.timestampLastPrice ?? new Date().toISOString(),
          stale: false,
        };
      }
    } catch {
      /* proviamo l'altro mercato */
    }
  }
  return null;
}

/** justETF: solo ETF, ma restituisce il prezzo già convertito in euro. */
async function fetchJustEtf(isin: string): Promise<Quote | null> {
  try {
    const d = (await fetchJson(
      `https://www.justetf.com/api/etfs/${encodeURIComponent(isin)}/quote` +
        `?locale=it&currency=EUR&isin=${encodeURIComponent(isin)}`,
    )) as {
      latestQuote?: { raw?: number };
      previousQuote?: { raw?: number };
      latestQuoteDate?: string;
    };
    const p = d?.latestQuote?.raw;
    if (typeof p !== "number" || p <= 0) return null;
    const prec = d?.previousQuote?.raw;
    return {
      priceEur: p,
      priceNative: p,
      currency: "EUR",
      change24: typeof prec === "number" && prec > 0 ? ((p - prec) / prec) * 100 : null,
      at: d.latestQuoteDate ? `${d.latestQuoteDate}T18:00:00Z` : new Date().toISOString(),
      stale: false,
    };
  } catch {
    return null;
  }
}

/** Richiesta singola: più lenta, ma dice anche in che valuta è quotato il titolo. */
async function fetchStockSingolo(symbol: string, rates: Record<string, number>) {
  const data = (await fetchYahoo(
    `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`,
  )) as { chart?: { result?: Array<{ meta?: YahooMeta }> } };
  return daMeta(data?.chart?.result?.[0]?.meta, rates);
}

/** Esegue al massimo `limite` richieste per volta, per non farsi bloccare. */
async function aBlocchi<T, R>(
  items: T[],
  limite: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += limite) {
    out.push(...(await Promise.all(items.slice(i, i + limite).map(fn))));
  }
  return out;
}

/**
 * Prezzi delle azioni. Prima tenta la richiesta unica; per tutto quello che
 * non è arrivato (o per i titoli di cui non sappiamo ancora la valuta) ripiega
 * sulle richieste singole, poche per volta.
 */
async function fetchStocks(
  targets: QuoteTarget[],
  rates: Record<string, number>,
): Promise<{ quotes: Map<string, Quote>; valuteScoperte: Map<string, string> }> {
  const quotes = new Map<string, Quote>();
  const valuteScoperte = new Map<string, string>();
  if (targets.length === 0) return { quotes, valuteScoperte };

  // 1) Chi ha un ISIN passa dalle borse europee: sono affidabili, danno il
  //    prezzo già in euro e non bloccano l'indirizzo IP come fa Yahoo.
  const conIsin = targets.filter((t) => t.isin);
  await aBlocchi(conIsin, 4, async (t) => {
    const q = (await fetchFrancoforte(t.isin!)) ?? (await fetchJustEtf(t.isin!));
    if (q) quotes.set(assetKey("stock", t.provider_id), q);
  });

  targets = targets.filter((t) => !quotes.has(assetKey("stock", t.provider_id)));
  if (targets.length === 0) return { quotes, valuteScoperte };

  const conValuta = targets.filter((t) => t.currency);
  if (conValuta.length > 0) {
    try {
      const batch = await fetchStocksBatch(
        conValuta.map((t) => t.provider_id),
        rates,
      );
      for (const [key, q] of batch) {
        const symbol = key.slice("stock:".length);
        // Il formato ridotto non dice la valuta: usiamo quella già salvata.
        const currency =
          q.currency || conValuta.find((t) => t.provider_id === symbol)?.currency || "EUR";
        quotes.set(key, { ...q, currency, priceEur: toEur(q.priceNative, currency, rates) });
      }
    } catch {
      // Nessun problema: sotto riproviamo uno per uno.
    }
  }

  const mancanti = targets.filter((t) => !quotes.has(assetKey("stock", t.provider_id)));
  await aBlocchi(mancanti, 4, async (t) => {
    try {
      const q = await fetchStockSingolo(t.provider_id, rates);
      if (q) {
        quotes.set(assetKey("stock", t.provider_id), q);
        if (q.currency && q.currency !== t.currency) valuteScoperte.set(t.provider_id, q.currency);
      }
    } catch {
      /* resterà l'ultimo prezzo conosciuto */
    }
  });

  return { quotes, valuteScoperte };
}

/* ---------------------------------------------------------------- pubblico */

/**
 * Ritorna una quotazione per ogni titolo richiesto.
 * Se una API non risponde riusa l'ultimo prezzo conosciuto, marcato `stale`.
 */
export async function getQuotes(
  assets: QuoteTarget[],
  opts: { force?: boolean } = {},
): Promise<Record<string, Quote>> {
  const now = Date.now();
  const result: Record<string, Quote> = {};
  const daScaricare: QuoteTarget[] = [];

  for (const a of assets) {
    const key = assetKey(a.kind, a.provider_id);
    const hit = quoteCache.get(key);
    const ttl = a.kind === "crypto" ? CRYPTO_TTL : STOCK_TTL;
    if (hit && !opts.force && now - hit.at < ttl) result[key] = hit.value;
    else daScaricare.push(a);
  }
  if (daScaricare.length === 0) return result;

  const rates = await getFxRates();

  const [crypto, azioni] = await Promise.all([
    fetchCrypto(daScaricare.filter((a) => a.kind === "crypto").map((a) => a.provider_id)).catch(
      () => new Map<string, Quote>(),
    ),
    fetchStocks(
      daScaricare.filter((a) => a.kind === "stock"),
      rates,
    ).catch(() => ({ quotes: new Map<string, Quote>(), valuteScoperte: new Map<string, string>() })),
  ]);

  for (const [key, quote] of [...crypto, ...azioni.quotes]) {
    quoteCache.set(key, { value: quote, at: now });
    salvaSuDisco(key, quote);
    result[key] = quote;
  }
  for (const [symbol, currency] of azioni.valuteScoperte) salvaValuta(symbol, currency);

  // Per ciò che non è arrivato: memoria, poi disco. Sempre marcato come vecchio.
  const mancanti = daScaricare
    .map((a) => assetKey(a.kind, a.provider_id))
    .filter((key) => !result[key]);

  if (mancanti.length > 0) {
    const daDisco = leggiDaDisco(mancanti);
    for (const key of mancanti) {
      const inMemoria = quoteCache.get(key);
      const vecchia = inMemoria?.value ?? daDisco.get(key);
      if (vecchia) result[key] = { ...vecchia, stale: true };
    }
  }

  return result;
}

/* ------------------------------------------------------------- ricerca asset */

export type SearchResult = {
  kind: AssetKind;
  providerId: string;
  symbol: string;
  name: string;
  hint: string;
  /** Codice ISIN, quando lo conosciamo: serve per i prezzi dalle borse europee. */
  isin?: string;
  /** true se viene dal catalogo interno dell'app (quindi sempre disponibile). */
  consigliato?: boolean;
};

/**
 * Punteggio di rilevanza. Serve perché CoinGecko restituisce decine di
 * token-spazzatura che imitano i nomi famosi ("Apple xStock", "Tesla •
 * Robinhood Token"…): senza questo, cercando "apple" l'azione vera finirebbe
 * in fondo alla lista.
 */
function score(r: SearchResult, q: string, posizione: number, rank?: number): number {
  const nome = r.name.toLowerCase();
  const query = q.toLowerCase();
  let s = 0;

  if (r.symbol.toLowerCase() === query) s += 100;
  if (nome === query) s += 50;
  else if (nome.startsWith(query)) s += 40;
  else if (nome.includes(query)) s += 20;

  if (r.kind === "stock") {
    // Yahoo restituisce pochi risultati e già ordinati per pertinenza.
    s += 45;
  } else if (rank == null) {
    s -= 15;
  } else if (rank <= 20) s += 40;
  else if (rank <= 100) s += 25;
  else if (rank <= 300) s += 12;
  else if (rank <= 1000) s += 4;

  return s - posizione; // a parità di punteggio vince l'ordine della fonte
}

export async function searchAssets(query: string): Promise<SearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const [crypto, stocks] = await Promise.all([
    (async (): Promise<Array<SearchResult & { rank?: number; pos: number }>> => {
      const data = (await fetchJson(
        `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`,
      )) as {
        coins?: Array<{ id: string; name: string; symbol: string; market_cap_rank?: number }>;
      };
      return (data.coins ?? []).slice(0, 12).map((c, pos) => ({
        kind: "crypto" as const,
        providerId: c.id,
        symbol: c.symbol.toUpperCase(),
        name: c.name,
        hint: c.market_cap_rank ? `Crypto · #${c.market_cap_rank}` : "Crypto",
        rank: c.market_cap_rank,
        pos,
      }));
    })().catch(() => []),
    (async (): Promise<Array<SearchResult & { pos: number }>> => {
      const data = (await fetchYahoo(
        `/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=12&newsCount=0&enableFuzzyQuery=false`,
      )) as {
        quotes?: Array<{
          symbol?: string;
          shortname?: string;
          longname?: string;
          quoteType?: string;
          exchDisp?: string;
          typeDisp?: string;
        }>;
      };
      return (data.quotes ?? [])
        .filter((r) => r.symbol && r.quoteType && ["EQUITY", "ETF", "MUTUALFUND"].includes(r.quoteType))
        .slice(0, 10)
        .map((r, pos) => ({
          kind: "stock" as const,
          providerId: r.symbol!,
          symbol: r.symbol!,
          name: r.longname || r.shortname || r.symbol!,
          hint: [r.typeDisp === "ETF" ? "ETF" : "Azione", r.exchDisp].filter(Boolean).join(" · "),
          pos,
        }));
    })().catch(() => []),
  ]);

  const tutti: Array<SearchResult & { rank?: number; pos: number }> = [...stocks, ...crypto];

  const daInternet = tutti
    .map((r) => ({
      r: {
        kind: r.kind,
        providerId: r.providerId,
        symbol: r.symbol,
        name: r.name,
        hint: r.hint,
      } as SearchResult,
      s: score(r, q, r.pos, r.rank),
    }))
    .sort((a, b) => b.s - a.s)
    .map(({ r }) => r);

  // Il catalogo interno viene prima: sono le quotazioni che compri davvero da
  // un broker italiano, e si trovano anche quando Yahoo non risponde.
  const dalCatalogo: SearchResult[] = cercaNelCatalogo(q).map((v) => ({
    kind: "stock" as const,
    providerId: v.symbol,
    symbol: v.symbol,
    name: v.name,
    hint: [v.borsa, v.isin].filter(Boolean).join(" · "),
    isin: v.isin,
    consigliato: true,
  }));

  const visti = new Set<string>();
  const uniti: SearchResult[] = [];
  for (const r of [...dalCatalogo, ...daInternet]) {
    const chiave = `${r.kind}:${r.providerId.toUpperCase()}`;
    if (visti.has(chiave)) continue;
    visti.add(chiave);
    uniti.push(r);
  }

  return uniti.slice(0, 12);
}

/* -------------------------------------------------- prezzo di un giorno passato */

/**
 * Quanto valeva questo titolo in una certa data (in euro).
 * Serve per registrare un acquisto vecchio senza doversi ricordare il prezzo,
 * e per valorizzare le giacenze di fine anno nel quadro RW.
 *
 * Il prezzo di un giorno passato non cambia più: lo salviamo su disco e non lo
 * chiediamo mai due volte. È indispensabile per CoinGecko, che dopo una
 * manciata di richieste ravvicinate risponde 429 per minuti — e un quadro RW
 * che a ogni ricarica mostra "prezzo non disponibile" non serve a nulla.
 */
export async function getPriceOn(
  kind: AssetKind,
  providerId: string,
  isoDate: string,
  isin?: string,
): Promise<number | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;

  const chiave = `${kind}:${providerId}:${isoDate}`;
  const salvato = all<{ price_eur: number }>(
    "SELECT price_eur FROM price_history WHERE key = ?",
    chiave,
  )[0]?.price_eur;
  if (typeof salvato === "number" && salvato > 0) return salvato;

  const prezzo = await scaricaPrezzoDelGiorno(kind, providerId, isoDate, isin);

  // Solo i giorni chiusi vanno in archivio: quello di oggi cambia ancora.
  const oggi = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
  if (prezzo !== null && prezzo > 0 && isoDate < oggi) {
    run(
      `INSERT INTO price_history (key, price_eur, fetched_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET price_eur = excluded.price_eur, fetched_at = excluded.fetched_at`,
      chiave,
      prezzo,
      new Date().toISOString(),
    );
  }
  return prezzo;
}

async function scaricaPrezzoDelGiorno(
  kind: AssetKind,
  providerId: string,
  isoDate: string,
  isin?: string,
): Promise<number | null> {
  const giorno = new Date(`${isoDate}T12:00:00Z`).getTime();
  if (!Number.isFinite(giorno) || giorno > Date.now()) return null;

  if (kind === "crypto") {
    const [y, m, d] = isoDate.split("-");
    try {
      const data = (await fetchJson(
        `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(providerId)}/history` +
          `?date=${d}-${m}-${y}&localization=false`,
      )) as { market_data?: { current_price?: { eur?: number } } };
      const p = data?.market_data?.current_price?.eur;
      if (typeof p === "number" && p > 0) return p;
    } catch {
      /* proviamo con la serie storica qui sotto */
    }

    // Ripiego: scarichiamo la serie e prendiamo il giorno più vicino.
    const giorni = Math.min(365, Math.ceil((Date.now() - giorno) / 86_400_000) + 2);
    try {
      const data = (await fetchJson(
        `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(providerId)}/market_chart` +
          `?vs_currency=eur&days=${Math.max(giorni, 2)}`,
      )) as { prices?: Array<[number, number]> };
      const p = piuVicino(data.prices ?? [], giorno);
      if (p !== null) return p;
    } catch {
      /* ultima spiaggia: Kraken, qui sotto */
    }

    // CoinGecko, gratis, non va oltre un anno indietro: per le giacenze di fine
    // anno di due dichiarazioni fa serve un'altra fonte. Kraken pubblica le
    // candele giornaliere in euro (le ultime 720, cioè circa due anni) senza
    // chiave e senza limiti fastidiosi.
    return await prezzoDaKraken(providerId, giorno);
  }

  // Azioni ed ETF: se conosciamo l'ISIN la serie di justETF è già in euro.
  if (isin) {
    const serie = await serieJustEtf(isin, isoDate, 20);
    const p = piuVicino(serie, giorno);
    if (p !== null) return p;
  }

  // Altrimenti Yahoo, con una finestra di due settimane attorno alla data, così
  // prendiamo comunque una seduta di borsa (weekend e festivi esclusi).
  const da = Math.floor((giorno - 8 * 86_400_000) / 1000);
  const a = Math.floor((giorno + 6 * 86_400_000) / 1000);
  try {
    const rates = await getFxRates();
    const data = (await fetchYahoo(
      `/v8/finance/chart/${encodeURIComponent(providerId)}?interval=1d&period1=${da}&period2=${a}`,
    )) as {
      chart?: {
        result?: Array<{
          meta?: { currency?: string };
          timestamp?: number[];
          indicators?: { quote?: Array<{ close?: (number | null)[] }> };
        }>;
      };
    };
    const r = data?.chart?.result?.[0];
    const ts = r?.timestamp ?? [];
    const closes = r?.indicators?.quote?.[0]?.close ?? [];
    const currency = r?.meta?.currency ?? "USD";
    const punti: Array<[number, number]> = [];
    ts.forEach((t, i) => {
      const c = closes[i];
      if (typeof c === "number") punti.push([t * 1000, toEur(c, currency, rates)]);
    });
    return piuVicino(punti, giorno);
  } catch {
    return null;
  }
}

/**
 * Chiusura giornaliera in euro da Kraken. `interval=1440` sono candele di un
 * giorno e l'endpoint ne restituisce le ultime 720: copre due anni, cioè tutte
 * le dichiarazioni ancora aperte. Solo per le cripto principali: quelle sono
 * le uniche con un mercato in euro su Kraken.
 */
const COPPIE_KRAKEN: Record<string, string> = {
  bitcoin: "XBTEUR",
  ethereum: "ETHEUR",
  solana: "SOLEUR",
  cardano: "ADAEUR",
  ripple: "XRPEUR",
  polkadot: "DOTEUR",
  litecoin: "LTCEUR",
  dogecoin: "XDGEUR",
};

async function prezzoDaKraken(providerId: string, giorno: number): Promise<number | null> {
  const coppia = COPPIE_KRAKEN[providerId.toLowerCase()];
  if (!coppia) return null;
  try {
    const data = (await fetchJson(
      `https://api.kraken.com/0/public/OHLC?pair=${coppia}&interval=1440` +
        `&since=${Math.floor((giorno - 3 * 86_400_000) / 1000)}`,
    )) as { error?: string[]; result?: Record<string, unknown> };
    if (data.error?.length) return null;

    // La chiave del risultato è il nome interno della coppia (XXBTZEUR…),
    // che non coincide con quello chiesto: prendiamo l'unico array presente.
    const serie = Object.entries(data.result ?? {}).find(
      ([k, v]) => k !== "last" && Array.isArray(v),
    )?.[1] as Array<[number, string, string, string, string, ...unknown[]]> | undefined;
    if (!serie?.length) return null;

    const punti: Array<[number, number]> = serie
      .map((c) => [c[0] * 1000, Number(c[4])] as [number, number])
      .filter(([, p]) => Number.isFinite(p) && p > 0);
    return piuVicino(punti, giorno);
  } catch {
    return null;
  }
}

/**
 * Serie storica di un ETF da justETF, già in euro.
 * `attorno` è la data di riferimento e `giorni` l'ampiezza della finestra.
 */
async function serieJustEtf(
  isin: string,
  attorno: string,
  giorni: number,
): Promise<Array<[number, number]>> {
  const centro = new Date(`${attorno}T12:00:00Z`).getTime();
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const da = iso(centro - giorni * 86_400_000);
  const a = iso(Math.min(centro + giorni * 86_400_000, Date.now()));
  try {
    const d = (await fetchJson(
      `https://www.justetf.com/api/etfs/${encodeURIComponent(isin)}/performance-chart` +
        `?locale=it&currency=EUR&valuesType=MARKET_VALUE&reduceData=false&includeDividends=false` +
        `&features=DIVIDENDS&dateFrom=${da}&dateTo=${a}`,
    )) as { series?: Array<{ date?: string; value?: { raw?: number } }> };
    return (d.series ?? [])
      .filter((p) => p.date && typeof p.value?.raw === "number")
      .map((p) => [new Date(`${p.date}T12:00:00Z`).getTime(), p.value!.raw!] as [number, number]);
  } catch {
    return [];
  }
}

function piuVicino(punti: Array<[number, number]>, quando: number): number | null {
  let migliore: number | null = null;
  let distanza = Infinity;
  for (const [t, v] of punti) {
    const d = Math.abs(t - quando);
    if (d < distanza) {
      distanza = d;
      migliore = v;
    }
  }
  // Oltre i 10 giorni di scarto il dato non è più di quella data.
  return distanza <= 10 * 86_400_000 ? migliore : null;
}

/* ------------------------------------------------------------------- storico */

export type HistoryPoint = { t: number; v: number };
export type HistoryRange = "1mo" | "6mo" | "1y" | "5y";

const RANGE_DAYS: Record<HistoryRange, number> = { "1mo": 30, "6mo": 180, "1y": 365, "5y": 1825 };

/** Serie storica del prezzo in euro, per il grafico di dettaglio. */
export async function getHistory(
  kind: AssetKind,
  providerId: string,
  range: HistoryRange = "6mo",
  isin?: string,
): Promise<HistoryPoint[]> {
  const key = `${kind}:${providerId}:${range}`;
  const hit = historyCache.get(key);
  if (hit && Date.now() - hit.at < HISTORY_TTL) return hit.value;

  // Per gli ETF con ISIN partiamo da justETF: dà i valori già in euro ed è
  // sempre raggiungibile, mentre Yahoo limita spesso le richieste.
  if (kind === "stock" && isin) {
    const oggi = new Date().toISOString().slice(0, 10);
    const serie = (await serieJustEtf(isin, oggi, RANGE_DAYS[range])).filter(
      ([t]) => t >= Date.now() - RANGE_DAYS[range] * 86_400_000,
    );
    if (serie.length > 1) {
      const punti = serie.map(([t, v]) => ({ t, v }));
      historyCache.set(key, { value: punti, at: Date.now() });
      return punti;
    }
  }

  let points: HistoryPoint[] = [];
  try {
    if (kind === "crypto") {
      const data = (await fetchJson(
        `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(providerId)}/market_chart` +
          `?vs_currency=eur&days=${RANGE_DAYS[range]}&interval=daily`,
      )) as { prices?: Array<[number, number]> };
      points = (data.prices ?? []).map(([t, v]) => ({ t, v }));
    } else {
      const rates = await getFxRates();
      const interval = range === "5y" ? "1wk" : "1d";
      const data = (await fetchYahoo(
        `/v8/finance/chart/${encodeURIComponent(providerId)}?interval=${interval}&range=${range}`,
      )) as {
        chart?: {
          result?: Array<{
            meta?: { currency?: string };
            timestamp?: number[];
            indicators?: { quote?: Array<{ close?: (number | null)[] }> };
          }>;
        };
      };
      const r = data?.chart?.result?.[0];
      const ts = r?.timestamp ?? [];
      const closes = r?.indicators?.quote?.[0]?.close ?? [];
      const currency = r?.meta?.currency ?? "USD";
      points = ts
        .map((t, i) => ({ t: t * 1000, v: closes[i] }))
        .filter((p): p is { t: number; v: number } => typeof p.v === "number")
        .map((p) => ({ t: p.t, v: toEur(p.v, currency, rates) }));
    }
  } catch {
    return hit?.value ?? [];
  }

  historyCache.set(key, { value: points, at: Date.now() });
  return points;
}
