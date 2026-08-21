/**
 * Avvia l'app e stampa in chiaro l'indirizzo da digitare sul telefono.
 * Uso: npm run telefono
 */
import { spawn } from "node:child_process";
import os from "node:os";

const PORTA = process.env.PORT ?? "4400";

function ipLocale() {
  for (const schede of Object.values(os.networkInterfaces())) {
    for (const s of schede ?? []) {
      if (s.family === "IPv4" && !s.internal) return s.address;
    }
  }
  return null;
}

const ip = ipLocale();
const riga = ip ? `http://${ip}:${PORTA}` : "nessuna rete rilevata";
const larghezza = Math.max(riga.length, 34) + 4;
const bordo = "─".repeat(larghezza);

console.log(`
┌${bordo}┐
│${" ".repeat(larghezza)}│
│  Sul computer:  http://localhost:${PORTA}${" ".repeat(Math.max(0, larghezza - 34 - PORTA.length))}│
│  Sul telefono:  ${riga}${" ".repeat(Math.max(0, larghezza - 18 - riga.length))}│
│${" ".repeat(larghezza)}│
└${bordo}┘

Il telefono deve essere sulla stessa rete Wi-Fi del Mac.
Su iPhone: Safari → Condividi → "Aggiungi alla schermata Home".
Per fermare l'app premi Ctrl+C.
`);

const next = spawn(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["next", "dev", "--hostname", "0.0.0.0", "--port", PORTA],
  { stdio: "inherit", env: process.env },
);

next.on("exit", (code) => process.exit(code ?? 0));
