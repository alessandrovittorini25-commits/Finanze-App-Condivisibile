import { getPriceOn } from "@/lib/prices";
import type { AssetKind } from "@/lib/types";

/**
 * Quanto valeva un titolo in una certa data.
 * Serve a registrare un acquisto vecchio senza ricordarsi il prezzo pagato.
 */
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  const kind: AssetKind = p.get("tipo") === "crypto" ? "crypto" : "stock";
  const providerId = p.get("id") ?? "";
  const data = p.get("data") ?? "";
  const isin = p.get("isin") ?? undefined;

  if (!providerId || !data) return Response.json({ prezzo: null });

  try {
    return Response.json({ prezzo: await getPriceOn(kind, providerId, data, isin) });
  } catch {
    return Response.json({ prezzo: null });
  }
}
