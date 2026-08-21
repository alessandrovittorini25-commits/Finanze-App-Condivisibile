import { redirect } from "next/navigation";
import SchermataBlocco from "@/components/SchermataBlocco";
import { sbloccato } from "@/lib/blocco";

export const dynamic = "force-dynamic";

/**
 * Dove finiscono tutte le pagine quando il PIN è attivo e non l'hai ancora
 * inserito. Se invece l'app è già sbloccata, qui non c'è niente da fare.
 */
export default async function Sblocca() {
  if (await sbloccato()) redirect("/");
  return <SchermataBlocco />;
}
