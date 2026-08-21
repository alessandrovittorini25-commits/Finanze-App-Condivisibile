import fs from "node:fs";
import path from "node:path";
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
    // Solo il valore esplicito per il telefono apre l'ascolto sulla LAN.
    // File assenti, vuoti o corrotti restano quindi sul loopback.
    return fs.readFileSync(FILE, "utf8").trim() !== "0.0.0.0";
  } catch {
    return true;
  }
}

export function impostaRete(soloLocale: boolean) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, `${soloLocale ? "127.0.0.1" : "0.0.0.0"}\n`);
}
