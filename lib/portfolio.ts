import { all } from "./db";
import { buildPosition } from "./posizione";
import { assetKey, getQuotes } from "./prices";
import type { Asset, Holding, Quote, Trade } from "./types";

export function makeHolding(asset: Asset, trades: Trade[], quote: Quote | null): Holding {
  const pos = buildPosition(trades);
  const marketValue = quote ? pos.quantity * quote.priceEur : 0;
  const unrealized = quote ? marketValue - pos.invested : 0;
  return {
    asset,
    quantity: pos.quantity,
    avgCost: pos.avgCost,
    invested: pos.invested,
    regalato: pos.regalato,
    realized: pos.realized,
    quote,
    marketValue,
    unrealized,
    unrealizedPct: pos.invested > 0 ? (unrealized / pos.invested) * 100 : 0,
    trades: trades.length,
  };
}

export type PortfolioSummary = {
  holdings: Holding[];
  /** Capitale investito in tutte le posizioni aperte. */
  invested: number;
  /** Quanto di quel capitale sono ricompense: regalato, non pagato da te. */
  regalato: number;
  /** Valore di mercato delle sole posizioni di cui conosciamo il prezzo. */
  marketValue: number;
  /** Utile/perdita: confronta solo le posizioni quotate, per non falsare il conto. */
  unrealized: number;
  unrealizedPct: number;
  realized: number;
  /** Variazione stimata del portafoglio nelle ultime 24 ore, in euro. */
  change24Eur: number;
  change24Pct: number;
  /** Posizioni aperte per cui non abbiamo un prezzo: il valore è incompleto. */
  unpriced: number;
  /** true se almeno un prezzo non è aggiornato (API non raggiungibile). */
  degraded: boolean;
};

export async function getPortfolio(opts: { force?: boolean } = {}): Promise<PortfolioSummary> {
  const assets = all<Asset>("SELECT * FROM assets ORDER BY kind, symbol");
  const trades = all<Trade>("SELECT * FROM trades");
  const quotes = assets.length ? await getQuotes(assets, opts) : {};

  const byAsset = new Map<number, Trade[]>();
  for (const t of trades) {
    const list = byAsset.get(t.asset_id);
    if (list) list.push(t);
    else byAsset.set(t.asset_id, [t]);
  }

  const holdings = assets.map((a) =>
    makeHolding(a, byAsset.get(a.id) ?? [], quotes[assetKey(a.kind, a.provider_id)] ?? null),
  );

  let invested = 0;
  let regalato = 0;
  // Il capitale delle sole posizioni quotate: confrontare un valore di mercato
  // parziale con l'investito totale darebbe una perdita inventata.
  let investedQuotate = 0;
  let marketValue = 0;
  let realized = 0;
  let change24Eur = 0;
  let unpriced = 0;
  let degraded = false;

  for (const h of holdings) {
    invested += h.invested;
    regalato += h.regalato;
    marketValue += h.marketValue;
    realized += h.realized;
    if (h.quote?.stale) degraded = true;
    if (!h.quote) {
      if (h.quantity > 0) {
        unpriced++;
        degraded = true;
      }
      continue;
    }
    investedQuotate += h.invested;
    if (h.quote.change24 !== null && h.quantity > 0) {
      const before = h.marketValue / (1 + h.quote.change24 / 100);
      change24Eur += h.marketValue - before;
    }
  }

  const unrealized = marketValue - investedQuotate;
  const prevValue = marketValue - change24Eur;

  // Ordine: prima le posizioni aperte più grandi, poi quelle chiuse.
  holdings.sort((a, b) => b.marketValue - a.marketValue || b.invested - a.invested);

  return {
    holdings,
    invested,
    regalato,
    marketValue,
    unrealized,
    unrealizedPct: investedQuotate > 0 ? (unrealized / investedQuotate) * 100 : 0,
    realized,
    change24Eur,
    change24Pct: prevValue > 0 ? (change24Eur / prevValue) * 100 : 0,
    unpriced,
    degraded,
  };
}

export { buildPosition };
