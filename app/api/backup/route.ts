import { sbloccato } from "@/lib/blocco";
import { all } from "@/lib/db";
import { todayIso } from "@/lib/money";

/** Scarica tutti i dati in un unico file JSON, da conservare come copia di sicurezza. */
export async function GET() {
  // Il PIN non servirebbe a niente se poi il backup si scaricasse lo stesso.
  if (!(await sbloccato())) return new Response("Bloccato", { status: 401 });

  const backup = {
    app: "finanze",
    versione: 1,
    esportato_il: new Date().toISOString(),
    accounts: all("SELECT * FROM accounts"),
    categories: all("SELECT * FROM categories"),
    transactions: all("SELECT * FROM transactions"),
    pending_income: all("SELECT * FROM pending_income"),
    recurring: all("SELECT * FROM recurring"),
    assets: all("SELECT * FROM assets"),
    trades: all("SELECT * FROM trades"),
  };

  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="finanze-backup-${todayIso()}.json"`,
    },
  });
}
