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

-- I movimenti della banca che hai **rifiutato**: cancellati da Movimenti o
-- scartati dall'elenco in arrivo. Senza questa tabella tornavano al controllo
-- successivo, perché «già registrato» si leggeva dai movimenti esistenti:
-- cancellato il movimento, per la banca era roba nuova e l'app lo riproponeva
-- — o se lo registrava da sola. Si torna indietro solo se lo dici tu.
CREATE TABLE IF NOT EXISTS bank_scartati (
  riferimento TEXT    PRIMARY KEY,
  data        TEXT    NOT NULL DEFAULT '',
  descrizione TEXT    NOT NULL DEFAULT '',
  centesimi   INTEGER NOT NULL DEFAULT 0,
  -- Perché è fuori: «cancellato» da Movimenti, «scartato» dall'elenco.
  motivo      TEXT    NOT NULL DEFAULT '',
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Quale rimborso ha restituito quale acquisto. Un rimborso può coprire più
-- addebiti (un ordine spezzato), e un acquisto può ricevere più rimborsi (un
-- ordine reso un pezzo alla volta): per questo è una tabella e non una colonna.
-- Cancellato uno dei due movimenti, il collegamento sparisce con lui.
CREATE TABLE IF NOT EXISTS rimborsi_collegati (
  rimborso_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  acquisto_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  -- 1 se l'ha trovato l'app da sola, 0 se l'hai collegato tu.
  automatico  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (rimborso_id, acquisto_id)
);
CREATE INDEX IF NOT EXISTS idx_rimborsi_acquisto ON rimborsi_collegati(acquisto_id);

-- I rimborsi che hai scollegato a mano: l'app non deve ricollegarli da sola
-- al giro dopo. Sono i rimborsi veri di soldi prestati, o un abbinamento che
-- avevi visto sbagliato.
CREATE TABLE IF NOT EXISTS rimborsi_liberi (
  rimborso_id INTEGER PRIMARY KEY REFERENCES transactions(id) ON DELETE CASCADE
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

  // La categoria dell'altro verso che descrive la stessa attività: i soldi prestati
  // agli amici con quelli che tornano. Senza, il Riepilogo mostra il lordo e spaventa per una cifra che
  // non è quella vera.
  const colCat = (db.prepare("PRAGMA table_info(categories)").all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!colCat.includes("opposta_id")) {
    db.exec("ALTER TABLE categories ADD COLUMN opposta_id INTEGER");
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

  // «Questo l'ho corretto io, non toccarlo». Di norma, se la banca rivede un
  // addebito, l'app si allinea a lei: è giusto, perché su quanto è stato
  // addebitato la banca è la fonte. Ma quando sei tu a sapere come stanno le
  // cose, l'allineamento automatico diventa un movimento che si rimette
  // ogni volta come gli pare. Con questo a 1 il movimento è tuo e basta.
  if (!colTx.includes("bloccato")) {
    db.exec("ALTER TABLE transactions ADD COLUMN bloccato INTEGER NOT NULL DEFAULT 0");
  }

  // Da dove viene un acquisto importato da fuori — oggi Kraken —, per non
  // importarlo due volte. Vuoto per tutto quello che scrivi a mano.
  const colScambi = (db.prepare("PRAGMA table_info(trades)").all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  // Un regalo ricevuto, non comprato: le ricompense di Kraken. Si dice a
  // parte in «quanto ti è costato», perché quei soldi non li hai messi tu.
  if (!colScambi.includes("ricompensa")) {
    db.exec("ALTER TABLE trades ADD COLUMN ricompensa INTEGER NOT NULL DEFAULT 0");
    db.exec("UPDATE trades SET ricompensa = 1 WHERE note LIKE 'Ricompensa Kraken%'");
  }
  if (!colScambi.includes("rif_esterno")) {
    db.exec("ALTER TABLE trades ADD COLUMN rif_esterno TEXT NOT NULL DEFAULT ''");
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_trades_rif ON trades(rif_esterno) WHERE rif_esterno <> ''",
  );

  // Quanto di ogni rimborso va a ciascun acquisto che restituisce. Se copre
  // tutto il gruppo, ognuno torna intero; se ne copre una parte, si divide in
  // proporzione, e i centesimi dell'arrotondamento li prende l'acquisto più
  // grande: così la somma delle quote è **esattamente** il rimborso, e il
  // risparmio del mese non si sposta di un centesimo.
  db.exec("DROP VIEW IF EXISTS consumi_netti");
  db.exec("DROP VIEW IF EXISTS rimborsi_quote");
  db.exec(`
    CREATE VIEW rimborsi_quote AS
    WITH gruppi AS (
      SELECT rc.rimborso_id AS rid, rc.acquisto_id AS aid, a.category_id AS cat,
             a.amount_cents AS aamt, r.amount_cents AS ramt,
             SUM(a.amount_cents) OVER (PARTITION BY rc.rimborso_id) AS tot,
             ROW_NUMBER() OVER (PARTITION BY rc.rimborso_id ORDER BY a.amount_cents DESC, a.id) AS pos
        FROM rimborsi_collegati rc
        JOIN transactions a ON a.id = rc.acquisto_id
        JOIN transactions r ON r.id = rc.rimborso_id
    ),
    arrotondate AS (
      SELECT *, CAST(ROUND(ramt * 1.0 * aamt / tot) AS INTEGER) AS q FROM gruppi
    )
    SELECT rid, aid, cat,
           CASE WHEN pos = 1 THEN ramt - (SUM(q) OVER (PARTITION BY rid) - q) ELSE q END AS quota
      FROM arrotondate
  `);

  // La vista da cui leggono **tutte** le somme di entrate e uscite. Rifatta a
  // ogni avvio, così una modifica alla regola arriva ovunque insieme.
  //
  // Un rimborso collegato non è un'entrata — non hai guadagnato niente, ti sono
  // tornati i tuoi soldi — ma una spesa in meno, **nel mese dell'acquisto** e
  // nella sua categoria: Massimo Dutti comprato a novembre e reso a dicembre
  // fa zero a novembre, e dicembre non ne sa niente. Prima stava nel mese in
  // cui tornava, e dicembre si ritrovava 544 € di uscite in meno che non
  // c'entravano: «questo mese non ho speso 544 €». Il prezzo è che un mese
  // già passato cambia quando arriva un rimborso in ritardo; ma è il numero
  // vero di quanto hai speso quel mese.
  db.exec(`
    CREATE VIEW consumi_netti AS
    SELECT t.id, t.kind, t.date, t.category_id, t.account_id, t.note,
           t.transfer_id, t.investment_trade_id, t.amount_cents
      FROM transactions t
     WHERE NOT EXISTS (SELECT 1 FROM rimborsi_collegati rc WHERE rc.rimborso_id = t.id)
    UNION ALL
    SELECT r.id, 'expense', a.date, q.cat, r.account_id, r.note,
           NULL, NULL, -q.quota
      FROM rimborsi_quote q
      JOIN transactions r ON r.id = q.rid
      JOIN transactions a ON a.id = q.aid
  `);

  // Come riconoscere un bonifico che va verso questo conto: l'IBAN quando la
  // banca lo dichiara, una parola nella causale quando non lo fa. Serve ai
  // conti fuori dalle banche collegate — Kraken — dove i soldi arrivano con un
  // bonifico intestato a te, che l'app leggeva come una spesa.
  const colConti = (db.prepare("PRAGMA table_info(accounts)").all() as Array<{ name: string }>).map(
    (c) => c.name,
  );
  if (!colConti.includes("iban")) {
    db.exec("ALTER TABLE accounts ADD COLUMN iban TEXT NOT NULL DEFAULT ''");
  }
  if (!colConti.includes("riconosci")) {
    db.exec("ALTER TABLE accounts ADD COLUMN riconosci TEXT NOT NULL DEFAULT ''");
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

  // I conti no: al primo avvio l'archivio è vuoto e ognuno crea i suoi da
  // Impostazioni, con i nomi e i saldi veri. Un conto inventato da togliere
  // sarebbe solo il primo passo sbagliato.
}

// In sviluppo Next ricarica i moduli a ogni modifica: teniamo una sola
// connessione su globalThis per non aprirne una nuova ogni volta.
const globalForDb = globalThis as unknown as { __finanzeDb?: DatabaseSync };

export function getDb(): DatabaseSync {
  if (!globalForDb.__finanzeDb) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // La cartella dei dati la apre solo il tuo utente del Mac: dentro ci sono
    // i conti, le chiavi di Kraken e della banca, il token di Telegram.
    try {
      fs.chmodSync(DATA_DIR, 0o700);
    } catch {
      /* cartella di qualcun altro o disco che non lo permette: si va avanti */
    }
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

/**
 * Travasa nel file principale tutto quello che sta nel registro di scrittura
 * (il file `-wal`) e lo azzera.
 *
 * In modalità WAL le scritture recenti vivono accanto al database, non dentro:
 * SQLite ricicla quel file invece di accorciarlo, così resta al suo massimo
 * storico — qui era arrivato a 4 MB contro 200 KB di database. Non è un guasto,
 * ma significa che **copiare a mano `finanze.db` non copia tutto**, e quella è
 * la cosa che viene istintiva a chiunque voglia farsi un backup.
 *
 * Dopo questo, il file principale è completo e aggiornato da solo.
 *
 * Non c'è niente da rimediare se non riesce: se qualcun altro sta leggendo in
 * quel momento, SQLite risponde «occupato» e si riprova domani.
 */
export function compattaRegistro(): { fatto: boolean } {
  try {
    const r = getDb().prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as
      | { busy?: number }
      | undefined;
    return { fatto: r?.busy === 0 };
  } catch {
    return { fatto: false };
  }
}

export { DB_PATH, DATA_DIR };
