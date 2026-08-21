import { getHistory, type HistoryRange } from "@/lib/prices";
import type { AssetKind } from "@/lib/types";

const RANGES: HistoryRange[] = ["1mo", "6mo", "1y", "5y"];

/** Serie storica dei prezzi (in euro) per il grafico di dettaglio. */
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  const kind: AssetKind = p.get("tipo") === "crypto" ? "crypto" : "stock";
  const providerId = p.get("id") ?? "";
  const rangeParam = p.get("periodo") as HistoryRange | null;
  const range = rangeParam && RANGES.includes(rangeParam) ? rangeParam : "6mo";

  const isin = p.get("isin") ?? undefined;

  if (!providerId) return Response.json({ points: [] });

  try {
    return Response.json({ points: await getHistory(kind, providerId, range, isin) });
  } catch {
    return Response.json({ points: [] });
  }
}
