import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Indirizzi } from "./comandi";
import { DATA_DIR } from "./db";

/**
 * Su quali reti l'app si fa trovare.
 *
 * È la difesa più solida che abbia, ed è anche la più semplice: se il server
 * ascolta solo su 127.0.0.1, per chiunque non sia questo Mac l'app **non
 * esiste** — non c'è una porta da bussare, e il traffico non passa nemmeno
 * dalla scheda di rete, quindi non c'è niente da intercettare.
 *
 * Lo legge `scripts/servizio.sh` all'avvio: qui si scrive solo la scelta.
 */

const FILE = path.join(DATA_DIR, "rete");

export function soloQuestoMac(): boolean {
  try {
    // Solo il valore esplicito per il telefono apre l'ascolto sulla rete di casa.
    // File assenti, vuoti o corrotti restano quindi su questo Mac.
    return fs.readFileSync(FILE, "utf8").trim() !== "0.0.0.0";
  } catch {
    return true;
  }
}

export function impostaRete(soloLocale: boolean) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, `${soloLocale ? "127.0.0.1" : "0.0.0.0"}\n`);
}

/**
 * Come raggiungere l'app dal telefono, adesso.
 *
 * Si danno due indirizzi: il nome Bonjour del Mac (`qualcosa.local`), che
 * **non cambia** quando il router rinnova l'indirizzo, e il numero, che è
 * brutto ma funziona anche dove il nome non si risolve.
 *
 * Se l'app è in «solo su questo Mac» non c'è niente da dare: da fuori non è
 * raggiungibile, e mandare un link che non funziona è peggio che non mandarlo.
 */
export function indirizziPerIlTelefono(): Indirizzi {
  const porta = Number(process.env.PORT ?? 4400);
  if (soloQuestoMac()) return { nome: null, numero: null, porta };

  let nome: string | null = null;
  try {
    // `scutil` è la via ufficiale su macOS per il nome Bonjour.
    const letto = execFileSync("scutil", ["--get", "LocalHostName"], {
      encoding: "utf8",
      timeout: 2000,
    }).trim();
    if (letto) nome = `${letto.toLowerCase()}.local`;
  } catch {
    /* non su macOS, o comando non disponibile: resta il numero */
  }

  let numero: string | null = null;
  for (const schede of Object.values(os.networkInterfaces())) {
    for (const s of schede ?? []) {
      if (s.family === "IPv4" && !s.internal) {
        numero = s.address;
        break;
      }
    }
    if (numero) break;
  }

  return { nome, numero, porta };
}
