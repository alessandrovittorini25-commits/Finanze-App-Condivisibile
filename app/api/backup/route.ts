import { sbloccato } from "@/lib/blocco";
import { esportaTutto } from "@/lib/backup";
import { getDb } from "@/lib/db";
import { todayIso } from "@/lib/money";

/** Scarica tutti i dati in un unico file JSON, da conservare come copia di sicurezza. */
export async function GET() {
  // Il PIN non servirebbe a niente se poi il backup si scaricasse lo stesso.
  if (!(await sbloccato())) return new Response("Bloccato", { status: 401 });

  // Tutto il database, tabella per tabella: l'elenco lo dà il database stesso,
  // così una tabella nuova non resta fuori come era successo a tredici.
  const backup = esportaTutto(getDb());

  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="finanze-backup-${todayIso()}.json"`,
    },
  });
}
