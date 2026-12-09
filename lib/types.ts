export type Kind = "income" | "expense";
export type AssetKind = "crypto" | "stock";
export type Side = "buy" | "sell";

export type Account = {
  id: number;
  name: string;
  type: string;
  opening_cents: number;
  color: string;
  archived: number;
  /** Se un bonifico va a questo IBAN, è un giroconto verso questo conto. */
  iban: string;
  /** Idem se nella causale c'è questa parola — per le banche che l'IBAN non lo dicono. */
  riconosci: string;
  created_at: string;
};

export type Category = {
  id: number;
  name: string;
  kind: Kind;
  icon: string;
  color: string;
  budget_cents: number | null;
  /** La categoria dell'altro verso che descrive la stessa attività. */
  opposta_id: number | null;
  archived: number;
};

export type Transaction = {
  id: number;
  kind: Kind;
  amount_cents: number;
  date: string;
  category_id: number | null;
  account_id: number | null;
  note: string;
  /** La regola ricorrente che l'ha generato, se non è stato inserito a mano. */
  recurring_id: number | null;
  /** Se valorizzato, è una delle due righe di un giroconto fra conti tuoi. */
  transfer_id: number | null;
  /** Acquisto che ha generato questa uscita di liquidità. */
  investment_trade_id: number | null;
  /** Il riferimento della banca, se il movimento viene da lì. Vuoto se l'hai scritto tu. */
  bank_ref: string;
  /** A 1 la banca non lo tocca più: importo e data sono quelli che hai messo tu. */
  bloccato: number;
  created_at: string;
};

export type TransactionRow = Transaction & {
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  account_name: string | null;
  investment_asset_id: number | null;
  investment_symbol: string | null;
  /** 1 se l'investimento è una ricompensa ricevuta, non un acquisto tuo. */
  investment_ricompensa?: number | null;
  /** Quanto di questo acquisto ti è stato rimborsato. Zero se niente. */
  rimborsato_cents: number;
  /** 1 se questa entrata è il rimborso di un acquisto, già collegato. */
  rimborso_collegato: number;
};

/** Ogni quanto si ripete un pagamento ricorrente. */
export type Cadenza = "week" | "month" | "year";

export type Recurring = {
  id: number;
  kind: Kind;
  name: string;
  amount_cents: number;
  /** Ogni quante unità: 2 + "month" = ogni due mesi. */
  every: number;
  unit: Cadenza;
  /** Data della prima scadenza: è l'ancora da cui si contano tutte le altre. */
  start_date: string;
  /** Quante volte è già stato registrato. */
  count: number;
  /** Ultima scadenza da registrare; vuoto = per sempre. */
  end_date: string;
  category_id: number | null;
  account_id: number | null;
  note: string;
  active: number;
  created_at: string;
};

export type RecurringRow = Recurring & {
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  account_name: string | null;
  /** Quando tocca la prossima volta (calcolata, non salvata). */
  prossima: string;
  /** Quanto pesa al mese, per confrontare cadenze diverse. */
  al_mese_cents: number;
};

/** Un pagamento che aspetti: qualcuno ti deve dei soldi e non li hai ancora. */
export type PendingIncome = {
  id: number;
  /** Da chi aspetti i soldi. */
  who: string;
  amount_cents: number;
  /** Quando dovrebbero arrivare; stringa vuota se non lo sai. */
  due_date: string;
  note: string;
  category_id: number | null;
  account_id: number | null;
  /** Data in cui li hai incassati; null finché sei in attesa. */
  received_at: string | null;
  /** Il movimento creato quando l'hai spuntato come ricevuto. */
  transaction_id: number | null;
  created_at: string;
};

export type PendingIncomeRow = PendingIncome & {
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  account_name: string | null;
};

export type Asset = {
  id: number;
  kind: AssetKind;
  provider_id: string;
  symbol: string;
  name: string;
  currency: string;
  /** Codice ISIN, quando lo conosciamo: è la chiave per le fonti europee. */
  isin: string;
  /** Fetta del portafoglio nel riparto. Vuota = ricavata dal tipo. */
  classe: string;
  created_at: string;
};

export type Trade = {
  id: number;
  asset_id: number;
  side: Side;
  quantity: number;
  unit_price: number;
  fee: number;
  date: string;
  note: string;
  /** 1 se l'uscita non è una cessione fiscale (spostamenti e loro commissioni). */
  escluso_fisco: number;
  /** 1 se è un regalo ricevuto (una ricompensa), non comprato coi tuoi soldi. */
  ricompensa?: number;
  created_at: string;
};

export type TradeWithAccount = Trade & {
  payment_account_id: number | null;
};

export type Quote = {
  /** Prezzo corrente convertito in euro. */
  priceEur: number;
  /** Variazione percentuale nelle ultime 24 h (null se non disponibile). */
  change24: number | null;
  /** Valuta di quotazione originale, es. USD per le azioni americane. */
  currency: string;
  /** Prezzo nella valuta originale. */
  priceNative: number;
  /** Quando è stato scaricato questo prezzo (ISO). */
  at: string;
  /** true se non siamo riusciti ad aggiornarlo: è l'ultimo prezzo conosciuto. */
  stale: boolean;
};

export type Holding = {
  asset: Asset;
  /** Quantità posseduta al netto delle vendite. */
  quantity: number;
  /** Prezzo medio di carico in euro (comprensivo di commissioni). */
  avgCost: number;
  /** Capitale attualmente investito: quantità × prezzo medio di carico. */
  invested: number;
  /** Quanto di quel capitale viene da ricompense, non dai tuoi soldi. */
  regalato: number;
  /** Utile o perdita già incassato con le vendite. */
  realized: number;
  quote: Quote | null;
  marketValue: number;
  /** Utile o perdita non ancora incassato sulle posizioni aperte. */
  unrealized: number;
  unrealizedPct: number;
  trades: number;
};
