import { all } from "./db";
import { assetKey, getQuotes } from "./prices";
import type { Asset, Holding, Quote, Trade } from "./types";

/**
 * Calcolo delle posizioni con il metodo del **costo medio ponderato**:
 * a ogni acquisto il prezzo di carico si media, a ogni vendita si realizza
 * l'utile o la perdita sulla quota venduta. È il criterio usato anche dal
 * fisco italiano per i titoli in regime dichiarativo.
 */
export function buildPosition(trades: Trade[]) {
  const ordered = [...trades].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

  let quantity = 0;
  let costBasis = 0; // costo totale, commissioni incluse
  let realized = 0;

  for (const t of ordered) {
    const qty = Math.abs(t.quantity);
    if (qty <= 0) continue;
    if (t.side === "buy") {
      quantity += qty;
      costBasis += qty * t.unit_price + t.fee;
    } else {
      const sold = Math.min(qty, quantity);
      if (sold <= 0) continue;
      const avg = quantity > 0 ? costBasis / quantity : 0;
      const costRemoved = avg * sold;
      realized += sold * t.unit_price - t.fee - costRemoved;
      quantity -= sold;
      costBasis -= costRemoved;
    }
  }

  // Sotto una soglia minima consideriamo la posizione chiusa (errori di virgola mobile).
  if (quantity < 1e-12) {
    quantity = 0;
    costBasis = 0;
  }

  return {
    quantity,
    invested: costBasis,
    avgCost: quantity > 0 ? costBasis / quantity : 0,
    realized,
  };
}

export function makeHolding(asset: Asset, trades: Trade[], quote: Quote | null): Holding {
  const pos = buildPosition(trades);
  const marketValue = quote ? pos.quantity * quote.priceEur : 0;
  const unrealized = quote ? marketValue - pos.invested : 0;
  return {
    asset,
    quantity: pos.quantity,
    avgCost: pos.avgCost,
    invested: pos.invested,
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
