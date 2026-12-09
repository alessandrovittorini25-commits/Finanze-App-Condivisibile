import os from "node:os";
import { headers } from "next/headers";
import AccessoRete from "@/components/AccessoRete";
import Sezione from "@/components/Sezione";
import AccountManager from "@/components/AccountManager";
import BackupPanel from "@/components/BackupPanel";
import Banche from "@/components/Banche";
import CategoryManager from "@/components/CategoryManager";
import KrakenPanel from "@/components/KrakenPanel";
import PinPanel from "@/components/PinPanel";
import SezioniInPausa from "@/components/SezioniInPausa";
import { PannelloSchermoPrivato } from "@/components/SchermoPrivato";
import TelegramPanel from "@/components/TelegramPanel";
import { statoBanca, statoTelegram } from "@/lib/actions";
import { pinAttivo, proteggi } from "@/lib/blocco";
import { DB_PATH } from "@/lib/db";
import { statoKraken } from "@/lib/kraken";
import { fmtCents, todayIso } from "@/lib/money";
import { permessiInScadenza } from "@/lib/scadenze";
import { getAccountBalances, getCategories, getContiCollegati, getScartati } from "@/lib/queries";
import { soloQuestoMac } from "@/lib/rete";
import { riassunto, statoSezioni } from "@/lib/dormienti";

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
  const inScadenza = permessiInScadenza(
    contiCollegati.filter((c) => c.accountId !== null),
    todayIso(),
  );
  const scartati = getScartati();
  const kraken = statoKraken();
  const banca = await statoBanca();
  const telegram = await statoTelegram();
  const ip = indirizzoRete();
  // La porta la leggiamo dall'indirizzo che il browser sta già usando.
  const host = (await headers()).get("host") ?? "";
  const porta = host.includes(":") ? host.split(":").pop() : "3000";
  const attive = categories.filter((c) => !c.archived).length;
  // Le coppie si contano a due a due: ogni abbinamento è scritto su entrambe.
  const coppie = categories.filter((c) => c.opposta_id !== null && !c.archived).length / 2;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight">Impostazioni</h1>
        <p className="text-[13.5px] text-muted">
          Tocca una sezione per aprirla: sotto al titolo c&apos;è già com&apos;è messa adesso.
        </p>
      </div>

      <Sezione
        titolo="Da dove si apre"
        stato={
          soloQuestoMac()
            ? "Solo da questo Mac — dal telefono non si raggiunge"
            : `Anche dal telefono, sulla Wi-Fi di casa${ip ? ` · ${ip}:${porta}` : ""}`
        }
      >
        <AccessoRete soloLocale={soloQuestoMac()} ip={ip} porta={porta ?? "4400"} />
      </Sezione>

      <Sezione titolo="Schermo privato" stato="Nasconde gli importi finché non tocchi">
        <PannelloSchermoPrivato />
      </Sezione>

      <Sezione
        titolo="Conti"
        stato={`${accounts.length} ${accounts.length === 1 ? "conto" : "conti"} · ${fmtCents(
          accounts.reduce((somma, a) => somma + a.balance_cents, 0),
        )} in tutto`}
      >
        <AccountManager accounts={accounts} />
      </Sezione>

      <Sezione
        titolo="Banche"
        stato={
          contiCollegati.length === 0
            ? "Nessuna banca collegata"
            : inScadenza.length > 0
              ? // Il riquadro è chiuso: l'avviso deve vedersi anche da qui.
                `Permesso ${inScadenza.some((s) => s.giorni < 0) ? "scaduto" : "in scadenza"}: ${inScadenza.map((s) => s.banca).join(", ")}`
              : `${contiCollegati.length} ${contiCollegati.length === 1 ? "conto collegato" : "conti collegati"}`
        }
      >
        <Banche
          conti={contiCollegati}
          contiApp={accounts.map((a) => ({ id: a.id, name: a.name }))}
          scartati={scartati}
          stato={banca}
        />
      </Sezione>

      <Sezione
        titolo="Kraken"
        stato={
          kraken.collegato
            ? kraken.errore
              ? "Collegato · l'ultimo controllo non è riuscito"
              : "Collegato · gli acquisti entrano da soli"
            : "Non collegato"
        }
      >
        <KrakenPanel
          stato={kraken}
          conti={accounts.filter((a) => !a.archived).map((a) => ({ id: a.id, name: a.name }))}
        />
      </Sezione>

      <Sezione
        titolo="Spese da Telegram"
        stato={
          telegram.acceso
            ? `Attivo${telegram.nome ? ` · @${telegram.nome}` : ""} — scrivigli /apri per il link dal telefono`
            : "Non collegato"
        }
      >
        <TelegramPanel acceso={telegram.acceso} nome={telegram.nome} pronto={telegram.pronto} />
      </Sezione>

      <Sezione
        titolo="Categorie"
        stato={`${attive} in uso${coppie > 0 ? ` · ${coppie} ${coppie === 1 ? "coppia letta" : "coppie lette"} al netto` : ""}`}
      >
        <CategoryManager categories={categories} />
      </Sezione>

      <Sezione
        titolo="Blocco con PIN"
        stato={pinAttivo() ? "Attivo" : "Non impostato — chiunque apra l'app vede tutto"}
      >
        <PinPanel attivo={pinAttivo()} />
      </Sezione>

      <Sezione titolo="Sezioni in pausa" stato={riassunto()}>
        <SezioniInPausa sezioni={statoSezioni()} />
      </Sezione>

      <Sezione titolo="Backup e dati" stato="Scarica una copia di tutto, o ripristina">
        <BackupPanel dbPath={DB_PATH} />
      </Sezione>

    </div>
  );
}
