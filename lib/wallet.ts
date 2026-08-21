import { all } from "./db";

/**
 * Wallet Bitcoin in sola lettura.
 *
 * La blockchain è pubblica: conoscendo un indirizzo chiunque può vederne saldo
 * e movimenti, senza chiedere permesso a nessuno e senza chiavi. Qui si tiene
 * solo l'**indirizzo**, che è la parte pubblica — l'equivalente dell'IBAN.
 * Le dodici parole di recupero non servono, non vanno inserite qui e non vanno
 * date a nessuno: chi le ha può spendere i tuoi bitcoin.
 *
 * Fonte: mempool.space, gratuita e senza registrazione. In riserva
 * blockstream.info, che espone la stessa identica interfaccia.
 */

const FONTI = ["https://mempool.space/api", "https://blockstream.info/api"];
const TTL = 60_000;

export type Wallet = { id: number; label: string; address: string; created_at: string };

export type SaldoWallet = {
  id: number;
  label: string;
  address: string;
  /** Saldo in bitcoin, confermato più quello ancora in mempool. */
  btc: number | null;
  /** Movimenti totali visti da quell'indirizzo. */
  operazioni: number;
  /** Quanto sta ancora aspettando conferma, in bitcoin. */
  inArrivo: number;
  errore?: string;
};

export type MovimentoWallet = {
  txid: string;
  /** ISO della data, vuoto se non ancora confermato. */
  data: string;
  /** Positivo se sei stato pagato, negativo se hai speso. */
  btc: number;
  confermato: boolean;
};

type Cache<T> = { valore: T; at: number };
const globalForWallet = globalThis as unknown as {
  __finanzeWallet?: Map<string, Cache<unknown>>;
};
const cache = (globalForWallet.__finanzeWallet ??= new Map());

async function chiedi<T>(percorso: string): Promise<T> {
  let ultimo: unknown;
  for (const base of FONTI) {
    try {
      const r = await fetch(`${base}${percorso}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as T;
    } catch (e) {
      ultimo = e;
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error("nessuna fonte raggiungibile");
}

async function conCache<T>(chiave: string, f: () => Promise<T>): Promise<T> {
  const c = cache.get(chiave) as Cache<T> | undefined;
  if (c && Date.now() - c.at < TTL) return c.valore;
  const valore = await f();
  cache.set(chiave, { valore, at: Date.now() });
  return valore;
}

/** Un indirizzo bitcoin: legacy (1…), script (3…) o bech32 (bc1…). */
export function indirizzoValido(a: string): boolean {
  const s = a.trim();
  return /^(bc1[a-z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(s);
}

export function getWallets(): Wallet[] {
  return all<Wallet>("SELECT * FROM wallets ORDER BY id");
}

type RispostaIndirizzo = {
  chain_stats: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
  mempool_stats: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
};

const SAT = 100_000_000;

export async function saldiWallet(): Promise<SaldoWallet[]> {
  const wallets = getWallets();
  return Promise.all(
    wallets.map(async (w) => {
      try {
        const d = await conCache(`addr:${w.address}`, () =>
          chiedi<RispostaIndirizzo>(`/address/${encodeURIComponent(w.address)}`),
        );
        const confermato = d.chain_stats.funded_txo_sum - d.chain_stats.spent_txo_sum;
        const inMempool = d.mempool_stats.funded_txo_sum - d.mempool_stats.spent_txo_sum;
        return {
          id: w.id,
          label: w.label,
          address: w.address,
          btc: (confermato + inMempool) / SAT,
          operazioni: d.chain_stats.tx_count + d.mempool_stats.tx_count,
          inArrivo: inMempool / SAT,
        };
      } catch (e) {
        return {
          id: w.id,
          label: w.label,
          address: w.address,
          btc: null,
          operazioni: 0,
          inArrivo: 0,
          errore: e instanceof Error ? e.message : "non raggiungibile",
        };
      }
    }),
  );
}

type RispostaTx = {
  txid: string;
  status: { confirmed: boolean; block_time?: number };
  vin: Array<{ prevout?: { scriptpubkey_address?: string; value: number } }>;
  vout: Array<{ scriptpubkey_address?: string; value: number }>;
};

/**
 * Gli ultimi movimenti di un indirizzo. Per ogni transazione conta solo
 * l'effetto netto su di te: quanto è arrivato meno quanto è uscito, perché
 * una transazione bitcoin tocca più indirizzi insieme (compreso il resto che
 * torna a te).
 */
export async function movimentiWallet(address: string, limite = 25): Promise<MovimentoWallet[]> {
  const txs = await conCache(`txs:${address}`, () =>
    chiedi<RispostaTx[]>(`/address/${encodeURIComponent(address)}/txs`),
  );

  return txs.slice(0, limite).map((t) => {
    const entrato = t.vout
      .filter((o) => o.scriptpubkey_address === address)
      .reduce((s, o) => s + o.value, 0);
    const uscito = t.vin
      .filter((i) => i.prevout?.scriptpubkey_address === address)
      .reduce((s, i) => s + (i.prevout?.value ?? 0), 0);

    const quando = t.status.block_time ? new Date(t.status.block_time * 1000) : null;
    return {
      txid: t.txid,
      data: quando ? quando.toISOString().slice(0, 10) : "",
      btc: (entrato - uscito) / SAT,
      confermato: t.status.confirmed,
    };
  });
}
