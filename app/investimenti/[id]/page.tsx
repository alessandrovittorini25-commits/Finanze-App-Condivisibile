import Link from "next/link";
import { notFound } from "next/navigation";
import AddTrade from "@/components/AddTrade";
import AssetChart from "@/components/AssetChart";
import AutoRefresh from "@/components/AutoRefresh";
import ClasseTitolo from "@/components/ClasseTitolo";
import DeleteAssetButton from "@/components/DeleteAssetButton";
import TradeList from "@/components/TradeList";
import { SectionTitle } from "@/components/ui";
import { IconChevron } from "@/components/icons";
import { proteggi } from "@/lib/blocco";
import { all, getDb, one } from "@/lib/db";
import { contoFinecoUnivoco } from "@/lib/investimenti-conti";
import { fmtEur, fmtPct, fmtPrice, fmtQty } from "@/lib/money";
import { makeHolding } from "@/lib/portfolio";
import { assetKey, getQuotes } from "@/lib/prices";
import { getAccounts } from "@/lib/queries";
import type { Asset, TradeWithAccount } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DettaglioAsset({ params }: { params: Promise<{ id: string }> }) {
  await proteggi();

  const { id } = await params;
  const assetId = Number(id);
  if (!Number.isInteger(assetId)) notFound();

  const asset = one<Asset>("SELECT * FROM assets WHERE id = ?", assetId);
  if (!asset) notFound();

  const trades = all<TradeWithAccount>(
    `SELECT t.*, tx.account_id AS payment_account_id
       FROM trades t
       LEFT JOIN transactions tx ON tx.investment_trade_id = t.id
      WHERE t.asset_id = ?
      ORDER BY t.date DESC, t.id DESC`,
    assetId,
  );
  const quotes = await getQuotes([asset]);
  const quote = quotes[assetKey(asset.kind, asset.provider_id)] ?? null;
  const h = makeHolding(asset, trades, quote);
  const accounts = getAccounts();
  const finecoAccountId = contoFinecoUnivoco(getDb());

  const assetOptions = [
    {
      id: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      kind: asset.kind,
      providerId: asset.provider_id,
      isin: asset.isin,
      price: quote?.priceEur ?? null,
      owned: h.quantity,
      defaultAccountId:
        asset.isin === "IE00B4L5Y983" ? (finecoAccountId ?? undefined) : undefined,
    },
  ];

  return (
    <div className="space-y-5">
      <Link
        href="/investimenti"
        className="inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-ink"
      >
        <IconChevron className="h-4 w-4 rotate-180" />
        Investimenti
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[26px] font-bold tracking-tight">{asset.symbol}</h1>
            <span
              className={`rounded px-1.5 py-0.5 text-[10.5px] font-bold uppercase ${
                asset.kind === "crypto"
                  ? "bg-[color-mix(in_srgb,#f59e0b_20%,transparent)] text-[#b45309] dark:text-[#fbbf24]"
                  : "bg-accent-soft text-accent"
              }`}
            >
              {asset.kind === "crypto" ? "crypto" : "azione / ETF"}
            </span>
          </div>
          <p className="text-[13.5px] text-muted">{asset.name}</p>
        </div>
        <div className="text-right">
          <div className="tabular text-[24px] font-bold leading-tight">
            {quote ? fmtPrice(quote.priceEur) : "—"}
          </div>
          {quote?.change24 != null && (
            <div
              className={`tabular text-[13px] font-semibold ${quote.change24 >= 0 ? "up" : "down"}`}
            >
              {fmtPct(quote.change24)} oggi
            </div>
          )}
          {quote && quote.currency !== "EUR" && (
            <div className="text-[11.5px] text-muted">
              quotato {quote.priceNative.toLocaleString("it-IT", { maximumFractionDigits: 2 })}{" "}
              {quote.currency}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <AutoRefresh seconds={60} />
        <AddTrade
          assets={assetOptions}
          accounts={accounts}
          defaultAssetId={asset.id}
          label="Nuova operazione"
        />
      </div>

      <ClasseTitolo assetId={asset.id} kind={asset.kind} classe={asset.classe} />

      <section className="card p-4">
        <SectionTitle>Andamento del prezzo</SectionTitle>
        <AssetChart
          kind={asset.kind}
          providerId={asset.provider_id}
          isin={asset.isin}
          positive={(quote?.change24 ?? 0) >= 0}
        />
      </section>

      {h.quantity > 0 && (
        <section className="card divide-y overflow-hidden">
          <div className="grid grid-cols-2 divide-x">
            <Cell label="Quantità" value={`${fmtQty(h.quantity)} ${asset.symbol}`} />
            <Cell label="Prezzo medio di carico" value={fmtPrice(h.avgCost)} />
          </div>
          <div className="grid grid-cols-2 divide-x">
            <Cell label="Capitale investito" value={fmtEur(h.invested)} />
            <Cell label="Valore attuale" value={fmtEur(h.marketValue)} />
          </div>
          <div className="px-4 py-3.5">
            <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
              {h.unrealized >= 0 ? "Ci stai guadagnando" : "Ci stai perdendo"}
            </div>
            <div
              className={`tabular mt-0.5 text-[22px] font-bold ${h.unrealized >= 0 ? "up" : "down"}`}
            >
              {fmtEur(Math.abs(h.unrealized))}{" "}
              <span className="text-[15px]">({fmtPct(h.unrealizedPct)})</span>
            </div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              Solo sulla carta: diventa{" "}
              {h.unrealized >= 0 ? "un guadagno vero" : "una perdita vera"} quando vendi.
            </p>
          </div>
        </section>
      )}

      {h.realized !== 0 && (
        <div className="card px-4 py-3.5">
          {/* Non parliamo di "vendite": qui dentro finiscono anche i regali e
              le uscite verso altri conti, registrati al valore del giorno. */}
          <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
            Su quello che è già uscito dal portafoglio
          </div>
          <div className={`tabular mt-0.5 text-[19px] font-bold ${h.realized >= 0 ? "up" : "down"}`}>
            {h.realized >= 0 ? "hai guadagnato " : "hai perso "}
            {fmtEur(Math.abs(h.realized))}
          </div>
        </div>
      )}

      <section>
        <SectionTitle>Le tue operazioni</SectionTitle>
        <TradeList
          trades={trades}
          assets={assetOptions}
          accounts={accounts}
          symbol={asset.symbol}
        />
      </section>

      <div className="flex justify-end pt-2">
        <DeleteAssetButton id={asset.id} symbol={asset.symbol} />
      </div>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-4 py-3.5">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="tabular mt-0.5 text-[17px] font-bold">{value}</div>
    </div>
  );
}
