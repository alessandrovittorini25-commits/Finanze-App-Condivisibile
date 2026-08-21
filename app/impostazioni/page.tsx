import os from "node:os";
import { headers } from "next/headers";
import AccessoRete from "@/components/AccessoRete";
import AccountManager from "@/components/AccountManager";
import BackupPanel from "@/components/BackupPanel";
import Banche from "@/components/Banche";
import CategoryManager from "@/components/CategoryManager";
import PinPanel from "@/components/PinPanel";
import { PannelloSchermoPrivato } from "@/components/SchermoPrivato";
import TelegramPanel from "@/components/TelegramPanel";
import { statoBanca, statoTelegram } from "@/lib/actions";
import { pinAttivo, proteggi } from "@/lib/blocco";
import { DB_PATH } from "@/lib/db";
import { getAccountBalances, getCategories, getContiCollegati } from "@/lib/queries";
import { soloQuestoMac } from "@/lib/rete";

export const dynamic = "force-dynamic";

/** Indirizzo IP del Mac sulla rete di casa, per aprire l'app dal telefono. */
function indirizzoRete(): string | null {
  for (const schede of Object.values(os.networkInterfaces())) {
    for (const s of schede ?? []) {
      if (s.family === "IPv4" && !s.internal) return s.address;
    }
  }
  return null;
}

export default async function Impostazioni() {
  await proteggi();

  const categories = getCategories(true);
  const accounts = getAccountBalances();
  const contiCollegati = getContiCollegati();
  const banca = await statoBanca();
  const telegram = await statoTelegram();
  const ip = indirizzoRete();
  // La porta la leggiamo dall'indirizzo che il browser sta già usando.
  const host = (await headers()).get("host") ?? "";
  const porta = host.includes(":") ? host.split(":").pop() : "3000";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight">Impostazioni</h1>
        <p className="text-[13.5px] text-muted">Categorie, conti e copie di sicurezza.</p>
      </div>

      <section>
        <AccessoRete soloLocale={soloQuestoMac()} ip={ip} porta={porta ?? "4400"} />
      </section>

      <section>
        <PannelloSchermoPrivato />
      </section>

      <section>
        <AccountManager accounts={accounts} />
      </section>

      <section>
        <Banche
          conti={contiCollegati}
          contiApp={accounts.map((a) => ({ id: a.id, name: a.name }))}
          stato={banca}
        />
      </section>

      <section>
        <TelegramPanel acceso={telegram.acceso} nome={telegram.nome} pronto={telegram.pronto} />
      </section>

      <section>
        <CategoryManager categories={categories} />
      </section>

      <section>
        <PinPanel attivo={pinAttivo()} />
      </section>

      <section>
        <BackupPanel dbPath={DB_PATH} />
      </section>
    </div>
  );
}
