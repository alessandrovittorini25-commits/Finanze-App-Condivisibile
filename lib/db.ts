import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { CATALOGO } from "./catalogo";

/**
 * Database locale: un singolo file SQLite dentro la cartella `data/`.
 * Usiamo `node:sqlite`, integrato in Node 22+, così non serve installare nulla.
 */
const DATA_DIR = process.env.FINANZE_DATA_DIR ?? path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "finanze.db");

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS accounts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  type          TEXT    NOT NULL DEFAULT 'bank',
  opening_cents INTEGER NOT NULL DEFAULT 0,
  color         TEXT    NOT NULL DEFAULT '#6366f1',
  archived      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT    NOT NULL,
  kind         TEXT    NOT NULL,
  icon         TEXT    NOT NULL DEFAULT '💸',
  color        TEXT    NOT NULL DEFAULT '#64748b',
  budget_cents INTEGER,
  archived     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transactions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kind         TEXT    NOT NULL,
  amount_cents INTEGER NOT NULL,
  date         TEXT    NOT NULL,
  category_id  INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  account_id   INTEGER REFERENCES accounts(id)   ON DELETE SET NULL,
  note         TEXT    NOT NULL DEFAULT '',
  investment_trade_id INTEGER,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_tx_cat  ON transactions(category_id);

-- Indirizzi bitcoin da tenere d'occhio. Solo la parte pubblica: da qui si
-- legge il saldo, non si può spendere niente.
CREATE TABLE IF NOT EXISTS wallets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  label      TEXT NOT NULL DEFAULT '',
  address    TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Collegamento a una banca tramite Enable Banking (PSD2). Non c'è nessuna
-- credenziale qui dentro: solo il riferimento a una sessione che scade da sola
-- e che permette di leggere i movimenti, non di muovere soldi.
CREATE TABLE IF NOT EXISTS bank_links (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  banca       TEXT    NOT NULL,
  paese       TEXT    NOT NULL DEFAULT 'IT',
  session_id  TEXT    NOT NULL DEFAULT '',
  stato       TEXT    NOT NULL DEFAULT '',
  valido_fino TEXT    NOT NULL DEFAULT '',
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Un conto come lo vede la banca. Finché non lo abbini a un conto dell'app
-- (account_id) i suoi movimenti non hanno dove andare.
CREATE TABLE IF NOT EXISTS bank_accounts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id     INTEGER NOT NULL REFERENCES bank_links(id) ON DELETE CASCADE,
  uid         TEXT    NOT NULL UNIQUE,
  iban        TEXT    NOT NULL DEFAULT '',
  nome        TEXT    NOT NULL DEFAULT '',
  valuta      TEXT    NOT NULL DEFAULT 'EUR',
  account_id  INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  ultimo_sync TEXT    NOT NULL DEFAULT '',
  -- Il punto di partenza: sotto questa data non si scende mai, così la storia
  -- che non hai mai tenuto nell'app non torna a bussare a ogni controllo.
  dal         TEXT    NOT NULL DEFAULT '',
  -- Il saldo che dichiara la banca, per confrontarlo con quello che l'app
  -- calcola dai movimenti. Se non combaciano, manca qualcosa.
  saldo_cents INTEGER,
  saldo_il    TEXT    NOT NULL DEFAULT ''
);

-- I movimenti scaricati dalla banca e non ancora confermati. Come per le
-- spese di Telegram: arrivano da soli, diventano movimenti veri solo quando
-- li confermi, così una categoria sbagliata non entra nei conti di nascosto.
CREATE TABLE IF NOT EXISTS bank_inbox (
  riferimento     TEXT    PRIMARY KEY,
  bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
  data            TEXT    NOT NULL,
  descrizione     TEXT    NOT NULL DEFAULT '',
  centesimi       INTEGER NOT NULL,
  categoria_id    INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  sospeso         INTEGER NOT NULL DEFAULT 0,
  duplicato       INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Le spese scritte al bot di Telegram, in attesa di conferma. Vanno salvate
-- appena lette: Telegram le consegna una volta sola, quindi mostrarle e basta
-- vorrebbe dire perderle se non confermi subito.
CREATE TABLE IF NOT EXISTS telegram_inbox (
  id          INTEGER PRIMARY KEY,
  data        TEXT    NOT NULL,
  testo       TEXT    NOT NULL,
  centesimi   INTEGER,
  descrizione TEXT    NOT NULL DEFAULT '',
  -- Il conto nominato nel messaggio: «12 spesa revolut».
  account_id  INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  registrato  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Quello che l'app impara importando gli estratti conto: se correggi la
-- categoria di «ESSELUNGA», la volta dopo la indovina da sola.
CREATE TABLE IF NOT EXISTS import_rules (
  parola      TEXT PRIMARY KEY,
  category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  usata_il    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Pagamenti che si ripetono: rate, abbonamenti, affitto, stipendio.
-- Non teniamo la "prossima scadenza" come dato scritto: si ricava sempre da
-- start_date più il numero di volte già registrate, così una rata del 31 non
-- slitta al 28 per sempre solo perché febbraio è corto.
CREATE TABLE IF NOT EXISTS recurring (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kind         TEXT    NOT NULL,
  name         TEXT    NOT NULL,
  amount_cents INTEGER NOT NULL,
  every        INTEGER NOT NULL DEFAULT 1,
  unit         TEXT    NOT NULL DEFAULT 'month',
  start_date   TEXT    NOT NULL,
  count        INTEGER NOT NULL DEFAULT 0,
  end_date     TEXT    NOT NULL DEFAULT '',
  category_id  INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  account_id   INTEGER REFERENCES accounts(id)   ON DELETE SET NULL,
  note         TEXT    NOT NULL DEFAULT '',
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Soldi che qualcuno ti deve dare (prestiti, rimborsi, lavori da farsi pagare).
-- Non sono ancora entrate: finché non arrivano non entrano nella liquidità.
-- Quando li spunti come ricevuti nasce un movimento vero, collegato qui.
CREATE TABLE IF NOT EXISTS pending_income (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  who            TEXT    NOT NULL DEFAULT '',
  amount_cents   INTEGER NOT NULL,
  due_date       TEXT    NOT NULL DEFAULT '',
  note           TEXT    NOT NULL DEFAULT '',
  category_id    INTEGER REFERENCES categories(id)   ON DELETE SET NULL,
  account_id     INTEGER REFERENCES accounts(id)     ON DELETE SET NULL,
  received_at    TEXT,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pending_received ON pending_income(received_at);

CREATE TABLE IF NOT EXISTS assets (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT    NOT NULL,
  provider_id TEXT    NOT NULL,
  symbol      TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  -- Valuta di quotazione (USD per le azioni americane). Vuota finché non la
  -- scopriamo dalla prima quotazione scaricata.
  currency    TEXT    NOT NULL DEFAULT '',
  -- Codice ISIN: è la via più affidabile per il prezzo di ETF e azioni europee.
  isin        TEXT    NOT NULL DEFAULT '',
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(kind, provider_id)
);

-- Ultimo prezzo conosciuto di ogni titolo: se le API non rispondono (o siamo
-- senza internet) l'app continua a mostrare un valore, segnalandolo come vecchio.
CREATE TABLE IF NOT EXISTS quote_cache (
  key          TEXT PRIMARY KEY,
  price_eur    REAL NOT NULL,
  price_native REAL NOT NULL,
  currency     TEXT NOT NULL,
  change24     REAL,
  updated_at   TEXT NOT NULL
);

-- Prezzo di un giorno già passato: non cambierà mai più, quindi una volta
-- trovato si tiene per sempre. Senza, ogni apertura della pagina Fisco
-- ricontatterebbe CoinGecko, che dopo poche richieste risponde 429.
CREATE TABLE IF NOT EXISTS price_history (
  key        TEXT PRIMARY KEY,
  price_eur  REAL NOT NULL,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trades (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id   INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  side       TEXT    NOT NULL,
  quantity   REAL    NOT NULL,
  unit_price REAL    NOT NULL,
  fee        REAL    NOT NULL DEFAULT 0,
  date       TEXT    NOT NULL,
  note       TEXT    NOT NULL DEFAULT '',
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_trades_asset ON trades(asset_id);

CREATE TABLE IF NOT EXISTS snapshots (
  date         TEXT PRIMARY KEY,
  invested     REAL NOT NULL,
  market_value REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const DEFAULT_CATEGORIES: Array<[string, "income" | "expense", string, string]> = [
  ["Stipendio", "income", "💼", "#10b981"],
  ["Extra / Bonus", "income", "🎁", "#14b8a6"],
  ["Rimborsi", "income", "↩️", "#22c55e"],
  ["Vendite", "income", "🏷️", "#84cc16"],
  ["Spesa / Supermercato", "expense", "🛒", "#f97316"],
  ["Casa / Affitto", "expense", "🏠", "#8b5cf6"],
  ["Bollette", "expense", "💡", "#eab308"],
  ["Trasporti", "expense", "🚗", "#3b82f6"],
  ["Ristoranti / Bar", "expense", "🍕", "#ef4444"],
  ["Salute", "expense", "💊", "#06b6d4"],
  ["Abbonamenti", "expense", "📱", "#a855f7"],
  ["Shopping", "expense", "👕", "#ec4899"],
  ["Tempo libero", "expense", "🎬", "#f43f5e"],
  ["Tasse", "expense", "🧾", "#64748b"],
  ["Altro", "expense", "📦", "#94a3b8"],
];

/**
 * Aggiunge le colonne comparse dopo che il database era già stato creato.
 * `CREATE TABLE IF NOT EXISTS` non tocca le tabelle esistenti, quindi i campi
 * nuovi vanno aggiunti a mano, senza perdere i dati già inseriti.
 */
function migra(db: DatabaseSync) {
  const colonne = (db.prepare("PRAGMA table_info(assets)").all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!colonne.includes("isin")) {
    db.exec("ALTER TABLE assets ADD COLUMN isin TEXT NOT NULL DEFAULT ''");
  }

  // A che fetta del portafoglio appartiene il titolo, per il riparto. Vuoto
  // significa «ricavala dal tipo»: crypto resta crypto, tutto il resto sono
  // azioni. Serve perché un BTP si compra come un titolo qualsiasi, e senza
  // questo campo finirebbe contato fra le azioni sballando le percentuali.
  if (!colonne.includes("classe")) {
    db.exec("ALTER TABLE assets ADD COLUMN classe TEXT NOT NULL DEFAULT ''");
  }

  // I movimenti nati da una ricorrenza si riconoscono: così l'app non li crea
  // due volte e si può risalire alla regola che li ha generati.
  const colTx = (db.prepare("PRAGMA table_info(transactions)").all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!colTx.includes("recurring_id")) {
    db.exec("ALTER TABLE transactions ADD COLUMN recurring_id INTEGER");
  }

  // I giroconti sono due righe (una in uscita, una in entrata) che condividono
  // lo stesso numero: spostare soldi fra conti propri non è né una spesa né un
  // guadagno, quindi va tenuto fuori da tutte le statistiche.
  if (!colTx.includes("transfer_id")) {
    db.exec("ALTER TABLE transactions ADD COLUMN transfer_id INTEGER");
  }

  // Un acquisto può generare una sola uscita dal conto con cui è stato pagato.
  // L'indice va creato qui, dopo l'ALTER: sui database esistenti lo schema
  // iniziale viene eseguito quando la colonna ancora non c'è.
  if (!colTx.includes("investment_trade_id")) {
    db.exec("ALTER TABLE transactions ADD COLUMN investment_trade_id INTEGER");
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_investment_trade ON transactions(investment_trade_id)",
  );

  // Da quando in poi guardare. Chi comincia a usare l'app oggi non vuole
  // ritrovarsi tre mesi di storia che non ha mai tenuto: questa data è il
  // pavimento, e non si scende mai sotto.
  const colBanca = (
    db.prepare("PRAGMA table_info(bank_accounts)").all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (colBanca.length > 0 && !colBanca.includes("dal")) {
    db.exec("ALTER TABLE bank_accounts ADD COLUMN dal TEXT NOT NULL DEFAULT ''");
  }

  // Il saldo dichiarato dalla banca: serve a scoprire i movimenti mancanti,
  // che altrimenti non si vedono — il totale sembra giusto comunque.
  if (colBanca.length > 0 && !colBanca.includes("saldo_cents")) {
    db.exec("ALTER TABLE bank_accounts ADD COLUMN saldo_cents INTEGER");
    db.exec("ALTER TABLE bank_accounts ADD COLUMN saldo_il TEXT NOT NULL DEFAULT ''");
  }

  // Scrivendo al bot si può dire da quale conto escono i soldi.
  const colTg = (
    db.prepare("PRAGMA table_info(telegram_inbox)").all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (colTg.length > 0 && !colTg.includes("account_id")) {
    db.exec("ALTER TABLE telegram_inbox ADD COLUMN account_id INTEGER");
  }

  // Il riferimento che la banca dà a ogni riga: è l'unico modo sicuro per non
  // reimportare lo stesso movimento a ogni aggiornamento.
  if (!colTx.includes("bank_ref")) {
    db.exec("ALTER TABLE transactions ADD COLUMN bank_ref TEXT NOT NULL DEFAULT ''");
    db.exec("CREATE INDEX IF NOT EXISTS idx_tx_bankref ON transactions(bank_ref)");
  }

  // Lo storico serviva solo agli investimenti; per disegnare il patrimonio
  // serve anche quanto c'era sui conti quel giorno.
  const colSnap = (db.prepare("PRAGMA table_info(snapshots)").all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!colSnap.includes("liquidity_cents")) {
    db.exec("ALTER TABLE snapshots ADD COLUMN liquidity_cents INTEGER");
  }

  const colTrades = (db.prepare("PRAGMA table_info(trades)").all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!colTrades.includes("escluso_fisco")) {
    // Non tutte le uscite sono cessioni: spostare le proprie monete da un
    // wallet all'altro (e la commissione che ci lasci) non genera plusvalenza.
    db.exec("ALTER TABLE trades ADD COLUMN escluso_fisco INTEGER NOT NULL DEFAULT 0");
    db.exec("UPDATE trades SET escluso_fisco = 1 WHERE note LIKE 'Commissione di rete%'");
  }

  // Ai titoli aggiunti prima che esistesse la colonna diamo l'ISIN del catalogo:
  // senza, resterebbero senza prezzo finché Yahoo non torna disponibile.
  const senzaIsin = db
    .prepare("SELECT id, provider_id FROM assets WHERE kind = 'stock' AND isin = ''")
    .all() as Array<{ id: number; provider_id: string }>;
  if (senzaIsin.length > 0) {
    const aggiorna = db.prepare("UPDATE assets SET isin = ? WHERE id = ?");
    for (const a of senzaIsin) {
      const voce = CATALOGO.find(
        (c) => c.symbol.toUpperCase() === a.provider_id.toUpperCase() && c.isin,
      );
      if (voce?.isin) aggiorna.run(voce.isin, a.id);
    }
  }
}

function bootstrap(db: DatabaseSync) {
  db.exec(SCHEMA);
  migra(db);

  const catCount = db.prepare("SELECT COUNT(*) AS n FROM categories").get() as { n: number };
  if (catCount.n === 0) {
    const stmt = db.prepare(
      "INSERT INTO categories (name, kind, icon, color) VALUES (?, ?, ?, ?)",
    );
    for (const [name, kind, icon, color] of DEFAULT_CATEGORIES) stmt.run(name, kind, icon, color);
  }

}

// In sviluppo Next ricarica i moduli a ogni modifica: teniamo una sola
// connessione su globalThis per non aprirne una nuova ogni volta.
const globalForDb = globalThis as unknown as { __finanzeDb?: DatabaseSync };

export function getDb(): DatabaseSync {
  if (!globalForDb.__finanzeDb) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const db = new DatabaseSync(DB_PATH);
    bootstrap(db);
    globalForDb.__finanzeDb = db;
  }
  return globalForDb.__finanzeDb;
}

/** node:sqlite restituisce oggetti senza prototipo: li normalizziamo per React. */
export function all<T>(sql: string, ...params: unknown[]): T[] {
  const rows = getDb()
    .prepare(sql)
    .all(...(params as never[])) as unknown as T[];
  return rows.map((r) => ({ ...r }));
}

export function one<T>(sql: string, ...params: unknown[]): T | null {
  const row = getDb()
    .prepare(sql)
    .get(...(params as never[])) as unknown as T | undefined;
  return row ? { ...row } : null;
}

export function run(sql: string, ...params: unknown[]) {
  return getDb()
    .prepare(sql)
    .run(...(params as never[]));
}

export function getSetting(key: string, fallback = ""): string {
  return one<{ value: string }>("SELECT value FROM settings WHERE key = ?", key)?.value ?? fallback;
}

export function setSetting(key: string, value: string) {
  run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    value,
  );
}

export { DB_PATH, DATA_DIR };
