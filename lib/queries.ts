import { all, one, run } from "./db";
import { lastMonths, parseAmount, toCents } from "./money";
import { CONSUMI, condizioneConsumi } from "./movimenti-patrimoniali";
import type { Account, Category, PendingIncomeRow, TransactionRow } from "./types";

export function getCategories(includeArchived = false): Category[] {
  return all<Category>(
    `SELECT * FROM categories ${includeArchived ? "" : "WHERE archived = 0"}
     ORDER BY kind DESC, name COLLATE NOCASE`,
  );
}

/** Un movimento arrivato dalla banca e non ancora confermato. */
export type MovimentoInArrivo = {
  riferimento: string;
  banca: string;
  contoApp: string;
  data: string;
  descrizione: string;
  centesimi: number;
  categoriaId: number | null;
  sospeso: boolean;
  duplicato: boolean;
};

export function getMovimentiDallaBanca(): MovimentoInArrivo[] {
  return all<{
    riferimento: string;
    banca: string;
    conto_app: string | null;
    data: string;
    descrizione: string;
    centesimi: number;
    categoria_id: number | null;
    sospeso: number;
    duplicato: number;
  }>(
    `SELECT bi.riferimento, bl.banca, a.name AS conto_app, bi.data, bi.descrizione,
            bi.centesimi, bi.categoria_id, bi.sospeso, bi.duplicato
       FROM bank_inbox bi
       JOIN bank_accounts ba ON ba.id = bi.bank_account_id
       JOIN bank_links bl ON bl.id = ba.link_id
       LEFT JOIN accounts a ON a.id = ba.account_id
      ORDER BY bi.data DESC, bi.riferimento`,
  ).map((r) => ({
    riferimento: r.riferimento,
    banca: r.banca,
    contoApp: r.conto_app ?? "",
    data: r.data,
    descrizione: r.descrizione,
    centesimi: r.centesimi,
    categoriaId: r.categoria_id,
    sospeso: r.sospeso === 1,
    duplicato: r.duplicato === 1,
  }));
}

/** Un movimento della banca che hai rifiutato, e che per questo non torna. */
export type MovimentoRifiutato = {
  riferimento: string;
  data: string;
  descrizione: string;
  centesimi: number;
  motivo: string;
};

/**
 * L'elenco dei rifiutati, per poterne ripescare uno.
 *
 * Senza un posto dove vederli, «non me lo riproporre più» diventerebbe una
 * decisione irreversibile presa con un tocco, e sbagliarla vorrebbe dire
 * perdere un movimento senza sapere nemmeno quale.
 */
export function getScartati(): MovimentoRifiutato[] {
  return all<MovimentoRifiutato>(
    `SELECT riferimento, data, descrizione, centesimi, motivo
       FROM bank_scartati ORDER BY data DESC, created_at DESC`,
  );
}

/** Una spesa scritta al bot di Telegram e non ancora confermata. */
export type SpesaInArrivo = {
  id: number;
  data: string;
  testo: string;
  centesimi: number | null;
  descrizione: string;
  /** Il conto nominato nel messaggio, se c'era. */
  accountId: number | null;
};

export function getSpeseDaTelegram(): SpesaInArrivo[] {
  return all<{
    id: number;
    data: string;
    testo: string;
    centesimi: number | null;
    descrizione: string;
    account_id: number | null;
  }>(
    `SELECT id, data, testo, centesimi, descrizione, account_id
       FROM telegram_inbox WHERE registrato = 0 ORDER BY data, id`,
  ).map((r) => ({
    id: r.id,
    data: r.data,
    testo: r.testo,
    centesimi: r.centesimi,
    descrizione: r.descrizione,
    accountId: r.account_id,
  }));
}

/** Un conto visto dalla banca, con l'abbinamento al conto dell'app. */
export type ContoCollegato = {
  id: number;
  linkId: number;
  banca: string;
  iban: string;
  nome: string;
  valuta: string;
  accountId: number | null;
  accountName: string | null;
  ultimoSync: string;
  validoFino: string;
  /** Sotto questa data non si scende: vuoto = ultimi 90 giorni. */
  dal: string;
};

/** I conti bancari collegati. I collegamenti mai completati restano fuori. */
export function getContiCollegati(): ContoCollegato[] {
  return all<{
    id: number;
    link_id: number;
    banca: string;
    iban: string;
    nome: string;
    valuta: string;
    account_id: number | null;
    account_name: string | null;
    ultimo_sync: string;
    valido_fino: string;
    dal: string;
  }>(
    `SELECT ba.id, ba.link_id, bl.banca, ba.iban, ba.nome, ba.valuta,
            ba.account_id, a.name AS account_name, ba.ultimo_sync, bl.valido_fino, ba.dal
       FROM bank_accounts ba
       JOIN bank_links bl ON bl.id = ba.link_id
       LEFT JOIN accounts a ON a.id = ba.account_id
      WHERE bl.session_id <> ''
      ORDER BY bl.banca COLLATE NOCASE, ba.valuta = 'EUR' DESC, ba.valuta`,
  ).map((r) => ({
    id: r.id,
    linkId: r.link_id,
    banca: r.banca,
    iban: r.iban,
    nome: r.nome,
    valuta: r.valuta,
    accountId: r.account_id,
    accountName: r.account_name,
    ultimoSync: r.ultimo_sync,
    validoFino: r.valido_fino,
    dal: r.dal,
  }));
}

export function getAccounts(includeArchived = false): Account[] {
  return all<Account>(
    `SELECT * FROM accounts ${includeArchived ? "" : "WHERE archived = 0"}
     ORDER BY id`,
  );
}

export type TxFilters = {
  month?: string; // "2026-08" — vuoto = tutti i mesi
  kind?: "income" | "expense" | "";
  categoryId?: number | null;
  accountId?: number | null;
  search?: string;
  limit?: number;
};

/**
 * I filtri di Movimenti, scritti una volta sola: li usano sia l'elenco sia i
 * totali, così quello che vedi elencato e quello che vedi sommato rispondono
 * sempre alle stesse domande.
 */
function filtriMovimenti(f: TxFilters): { where: string[]; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];

  if (f.month) {
    where.push("t.date LIKE ?");
    params.push(`${f.month}-%`);
  }
  if (f.kind) {
    where.push("t.kind = ?");
    params.push(f.kind);
  }
  if (f.categoryId) {
    where.push("t.category_id = ?");
    params.push(f.categoryId);
  }
  if (f.accountId) {
    where.push("t.account_id = ?");
    params.push(f.accountId);
  }
  if (f.search?.trim()) {
    const testo = f.search.trim();
    const like = `%${testo}%`;
    // Se stai cercando un numero, cerchi quasi sicuramente un importo:
    // «49,98» deve trovare il movimento da 49,98 €, non una nota che lo cita.
    const importo = /^[\d.,]+$/.test(testo) ? toCents(parseAmount(testo)) : null;
    if (importo && Number.isFinite(importo)) {
      where.push("(t.note LIKE ? OR c.name LIKE ? OR t.amount_cents = ?)");
      params.push(like, like, Math.abs(importo));
    } else {
      where.push("(t.note LIKE ? OR c.name LIKE ?)");
      params.push(like, like);
    }
  }

  return { where, params };
}

export type TotaliMovimenti = { entrate: number; uscite: number; resi: number };

/**
 * Entrate e uscite di quello che stai guardando in Movimenti, con gli stessi
 * filtri dell'elenco.
 *
 * Prima si sommavano in pagina le righe dell'elenco: senza i resi — un
 * rimborso collegato restava un'entrata e l'acquisto un'uscita piena, quindi
 * settembre faceva 3.626,36 € qui e 2.363,32 nel Riepilogo — e solo sulle
 * prime 1.000 righe, che su «tutti i mesi» prima o poi non bastano. Ora è la
 * stessa vista di tutte le altre somme.
 */
export function getTotaliMovimenti(f: TxFilters = {}): TotaliMovimenti {
  const { where, params } = filtriMovimenti(f);
  const r = one<{ entrate: number | null; uscite: number | null; resi: number | null }>(
    `SELECT SUM(CASE WHEN t.kind = 'income'  THEN t.amount_cents ELSE 0 END) AS entrate,
            SUM(CASE WHEN t.kind = 'expense' THEN t.amount_cents ELSE 0 END) AS uscite,
            SUM(CASE WHEN t.kind = 'expense' AND t.amount_cents < 0 THEN -t.amount_cents ELSE 0 END) AS resi
       FROM ${CONSUMI} t
       LEFT JOIN categories c ON c.id = t.category_id
      WHERE ${[condizioneConsumi("t"), ...where].join(" AND ")}`,
    ...params,
  );
  return { entrate: r?.entrate ?? 0, uscite: r?.uscite ?? 0, resi: r?.resi ?? 0 };
}

export function getTransactions(f: TxFilters = {}): TransactionRow[] {
  const { where, params } = filtriMovimenti(f);

  const sql = `
    SELECT t.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
           a.name AS account_name, it.asset_id AS investment_asset_id,
           ia.symbol AS investment_symbol,
           it.ricompensa AS investment_ricompensa,
           -- Quanto di un acquisto è tornato indietro con i resi collegati.
           COALESCE((SELECT SUM(q.quota) FROM rimborsi_quote q WHERE q.aid = t.id), 0)
             AS rimborsato_cents,
           EXISTS (SELECT 1 FROM rimborsi_collegati rc WHERE rc.rimborso_id = t.id) AS rimborso_collegato
      FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN accounts   a ON a.id = t.account_id
      LEFT JOIN trades it ON it.id = t.investment_trade_id
      LEFT JOIN assets ia ON ia.id = it.asset_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY t.date DESC, t.id DESC
     LIMIT ?`;

  return all<TransactionRow>(sql, ...params, f.limit ?? 500);
}

export type MonthTotals = { income: number; expense: number; net: number };

export function getMonthTotals(month: string): MonthTotals {
  const row = one<{ income: number | null; expense: number | null }>(
    `SELECT
       SUM(CASE WHEN kind = 'income'  THEN amount_cents ELSE 0 END) AS income,
       SUM(CASE WHEN kind = 'expense' THEN amount_cents ELSE 0 END) AS expense
     FROM ${CONSUMI} WHERE date LIKE ? AND ${condizioneConsumi()}`,
    `${month}-%`,
  );
  const income = row?.income ?? 0;
  const expense = row?.expense ?? 0;
  return { income, expense, net: income - expense };
}

export type MonthPoint = { month: string; income: number; expense: number; net: number };

/** Serie entrate/uscite degli ultimi `n` mesi, in centesimi. */
export function getMonthlySeries(n = 6): MonthPoint[] {
  const months = lastMonths(n);
  const rows = all<{ ym: string; income: number; expense: number }>(
    `SELECT substr(date, 1, 7) AS ym,
            SUM(CASE WHEN kind = 'income'  THEN amount_cents ELSE 0 END) AS income,
            SUM(CASE WHEN kind = 'expense' THEN amount_cents ELSE 0 END) AS expense
       FROM ${CONSUMI}
      WHERE date >= ? AND ${condizioneConsumi()}
      GROUP BY ym`,
    `${months[0]}-01`,
  );
  const map = new Map(rows.map((r) => [r.ym, r]));
  return months.map((m) => {
    const r = map.get(m);
    const income = r?.income ?? 0;
    const expense = r?.expense ?? 0;
    return { month: m, income, expense, net: income - expense };
  });
}

export type CategorySlice = {
  id: number | null;
  name: string;
  icon: string;
  color: string;
  /** La categoria dell'altro verso abbinata a questa, se c'è. */
  oppostaId: number | null;
  total: number;
  count: number;
  /** I resi arrivati nel periodo per acquisti di questa categoria, già tolti dal totale. */
  resi?: number;
};

export function getCategoryBreakdown(month: string, kind: "income" | "expense"): CategorySlice[] {
  return all<CategorySlice>(
    `SELECT c.id AS id,
            COALESCE(c.name, 'Senza categoria') AS name,
            COALESCE(c.icon, '❔')             AS icon,
            COALESCE(c.color, '#94a3b8')       AS color,
            c.opposta_id                       AS oppostaId,
            SUM(t.amount_cents)                AS total,
            COUNT(*)                           AS count,
            -- I resi arrivati questo mese, già tolti dal totale qui sopra.
            SUM(CASE WHEN t.amount_cents < 0 THEN -t.amount_cents ELSE 0 END) AS resi
       FROM ${CONSUMI} t
       LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.kind = ? AND ${condizioneConsumi("t")} ${month ? "AND t.date LIKE ?" : ""}
      GROUP BY c.id
      ORDER BY total DESC`,
    ...(month ? [kind, `${month}-%`] : [kind]),
  );
}

/** Liquidità = saldi iniziali dei conti + tutte le entrate − tutte le uscite. */
export function getLiquidityCents(): number {
  const opening =
    one<{ n: number | null }>("SELECT SUM(opening_cents) AS n FROM accounts")?.n ?? 0;
  const flow =
    one<{ n: number | null }>(
      `SELECT SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE -amount_cents END) AS n
         FROM transactions`,
    )?.n ?? 0;
  return opening + flow;
}

export type AccountBalance = Account & { balance_cents: number; tx_count: number };

export function getAccountBalances(): AccountBalance[] {
  return all<AccountBalance>(
    `SELECT a.*,
            a.opening_cents + COALESCE(SUM(
              CASE WHEN t.kind = 'income' THEN t.amount_cents ELSE -t.amount_cents END
            ), 0) AS balance_cents,
            COUNT(t.id) AS tx_count
       FROM accounts a
       LEFT JOIN transactions t ON t.account_id = a.id
      WHERE a.archived = 0
      GROUP BY a.id
      ORDER BY a.id`,
  );
}

/** Un conto dove l'app e la banca non dicono la stessa cifra. */
export type Scostamento = {
  conto: string;
  banca: string;
  calcolato: number;
  vero: number;
  differenza: number;
  /** Quanto di quella differenza sono movimenti che aspettano la tua conferma. */
  inAttesa: number;
  /** Quello che resta e non si spiega: è questo il problema vero. */
  nonSpiegato: number;
  letto: string;
};

/**
 * Confronta il saldo calcolato dai movimenti con quello dichiarato dalla
 * banca. Una differenza vuol dire che qualcosa non è mai stato registrato:
 * senza questo controllo il totale sembrerebbe giusto lo stesso, ed è il
 * modo più facile per fidarsi di un numero sbagliato.
 */
export function getScostamenti(): Scostamento[] {
  return all<{
    conto: string;
    banca: string;
    calcolato: number;
    vero: number;
    in_attesa: number;
    letto: string;
  }>(
    `SELECT a.name AS conto, bl.banca, ba.saldo_cents AS vero, ba.saldo_il AS letto,
            a.opening_cents + COALESCE((
              SELECT SUM(CASE WHEN t.kind = 'income' THEN t.amount_cents ELSE -t.amount_cents END)
                FROM transactions t WHERE t.account_id = a.id
            ), 0) AS calcolato,
            COALESCE((
              SELECT SUM(bi.centesimi) FROM bank_inbox bi WHERE bi.bank_account_id = ba.id
            ), 0) AS in_attesa
       FROM bank_accounts ba
       JOIN bank_links bl ON bl.id = ba.link_id
       JOIN accounts a ON a.id = ba.account_id
      WHERE ba.saldo_cents IS NOT NULL AND ba.valuta = 'EUR' AND a.archived = 0`,
  )
    .map((r) => {
      const differenza = r.vero - r.calcolato;
      return {
        conto: r.conto,
        banca: r.banca,
        calcolato: r.calcolato,
        vero: r.vero,
        letto: r.letto,
        differenza,
        inAttesa: r.in_attesa,
        // I movimenti in attesa la banca li ha **già** scalati dal saldo, ma
        // nell'app non sono ancora movimenti: da soli bastano a far risultare
        // un conto «non quadrato», e confermandoli il conto torna. Quello che
        // resta togliendoli è invece roba che non si spiega, e va distinta.
        nonSpiegato: differenza - r.in_attesa,
      };
    })
    // Si segnala lo scarto **intero**, non solo la parte che non si spiega.
    // Averlo nascosto perché «sono i movimenti in attesa» è stato un errore:
    // finché non li confermi quei soldi sono usciti dalla carta e non dall'app,
    // quindi i totali che vedi sono più alti del vero. Sapere da cosa dipende
    // serve; non vederlo più, no. La spiegazione sta nei campi qui sotto.
    .filter((r) => Math.abs(r.differenza) >= 1)
    .sort((a, b) => Math.abs(b.differenza) - Math.abs(a.differenza));
}

/* ----------------------------------------------------- soldi che aspetti */

const PENDING_SELECT = `
  SELECT p.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
         a.name AS account_name
    FROM pending_income p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN accounts   a ON a.id = p.account_id`;

/** I pagamenti ancora da incassare, i più vicini di scadenza per primi. */
export function getPendingIncomes(): PendingIncomeRow[] {
  return all<PendingIncomeRow>(
    `${PENDING_SELECT}
      WHERE p.received_at IS NULL
      -- Chi non ha una data attesa va in fondo, non in cima come farebbe ''.
      ORDER BY CASE WHEN p.due_date = '' THEN 1 ELSE 0 END, p.due_date, p.id`,
  );
}

/** Quelli già incassati, dal più recente: servono da storico. */
export function getReceivedIncomes(limit = 20): PendingIncomeRow[] {
  return all<PendingIncomeRow>(
    `${PENDING_SELECT}
      WHERE p.received_at IS NOT NULL
      ORDER BY p.received_at DESC, p.id DESC
      LIMIT ?`,
    limit,
  );
}

/** Totale ancora da incassare, in centesimi. */
export function getPendingTotalCents(): number {
  return (
    one<{ n: number | null }>(
      "SELECT SUM(amount_cents) AS n FROM pending_income WHERE received_at IS NULL",
    )?.n ?? 0
  );
}

/* -------------------------------------------------- storico del portafoglio */

export type Snapshot = {
  date: string;
  invested: number;
  market_value: number;
  liquidity_cents: number | null;
};

/** Registra quanto valevi oggi: una riga al giorno, l'ultima vince. */
export function recordSnapshot(
  date: string,
  invested: number,
  marketValue: number,
  liquidityCents: number,
) {
  if (!Number.isFinite(invested) || !Number.isFinite(marketValue)) return;
  run(
    `INSERT INTO snapshots (date, invested, market_value, liquidity_cents) VALUES (?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET invested = excluded.invested,
                                     market_value = excluded.market_value,
                                     liquidity_cents = excluded.liquidity_cents`,
    date,
    invested,
    marketValue,
    liquidityCents,
  );
}

export function getSnapshots(limit = 180): Snapshot[] {
  const rows = all<Snapshot>("SELECT * FROM snapshots ORDER BY date DESC LIMIT ?", limit);
  return rows.reverse();
}

export type PuntoPatrimonio = { t: number; v: number };

/**
 * Il patrimonio giorno per giorno: liquidità più valore degli investimenti.
 *
 * Per le giornate registrate prima che salvassimo anche la liquidità, la
 * ricostruiamo dai movimenti (saldi iniziali più tutto quello che è entrato e
 * uscito fino a quel giorno): è esatta, perché i saldi iniziali sono stati
 * dichiarati quando l'app è nata, cioè prima della prima rilevazione.
 */
export function getPatrimonioSerie(limit = 365): PuntoPatrimonio[] {
  const righe = all<{ date: string; totale: number }>(
    `SELECT s.date AS date,
            COALESCE(
              s.liquidity_cents,
              (SELECT COALESCE(SUM(opening_cents), 0) FROM accounts) +
              COALESCE((SELECT SUM(CASE WHEN kind = 'income' THEN amount_cents ELSE -amount_cents END)
                          FROM transactions WHERE date <= s.date), 0)
            ) / 100.0 + s.market_value AS totale
       FROM snapshots s
      ORDER BY s.date DESC
      LIMIT ?`,
    limit,
  );
  return righe
    .reverse()
    .map((r) => ({ t: new Date(`${r.date}T12:00:00`).getTime(), v: r.totale }));
}

/* ------------------------------------------------------------------ budget */

export type BudgetRiga = CategorySlice & { budget: number };

/**
 * Le categorie con un budget mensile, insieme a quanto ci hai speso davvero.
 * Un budget senza il consuntivo accanto non serve a niente: è la ragione per
 * cui finora quel campo restava lettera morta.
 */
export function getBudgets(month: string): BudgetRiga[] {
  return all<BudgetRiga>(
    `SELECT c.id AS id, c.name AS name, c.icon AS icon, c.color AS color,
            c.budget_cents AS budget,
            COALESCE(SUM(t.amount_cents), 0) AS total,
            COUNT(t.id) AS count
       FROM categories c
       LEFT JOIN ${CONSUMI} t
              ON t.category_id = c.id
             AND t.kind = 'expense'
             AND t.date LIKE ?
             AND ${condizioneConsumi("t")}
      WHERE c.budget_cents IS NOT NULL AND c.budget_cents > 0 AND c.archived = 0
      GROUP BY c.id
      ORDER BY (COALESCE(SUM(t.amount_cents), 0) * 1.0 / c.budget_cents) DESC`,
    `${month}-%`,
  );
}
