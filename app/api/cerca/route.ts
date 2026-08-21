import { searchAssets } from "@/lib/prices";

/** Ricerca di crypto e azioni per nome o ticker. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  try {
    return Response.json({ results: await searchAssets(q) });
  } catch {
    return Response.json(
      { results: [], error: "Ricerca non disponibile: controlla la connessione a internet." },
      { status: 200 },
    );
  }
}
