import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "finanze-vuota-"));
const port = "4411";
const next = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
const server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", port], {
  cwd: process.cwd(),
  env: { ...process.env, FINANZE_DATA_DIR: dataDir },
  stdio: "ignore",
});

async function waitForApp() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("L'app vuota non si è avviata entro 10 secondi.");
}

try {
  await waitForApp();
  const db = new DatabaseSync(path.join(dataDir, "finanze.db"), { readOnly: true });
  for (const table of ["accounts", "transactions", "assets", "trades", "wallets", "bank_links"]) {
    const row = db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get();
    if (row.total !== 0) throw new Error(`${table} non parte vuota.`);
  }
  const categories = db.prepare("SELECT COUNT(*) AS total FROM categories").get();
  if (categories.total === 0) throw new Error("Mancano le categorie iniziali.");
  if (fs.existsSync(path.join(dataDir, "telegram.json"))) {
    throw new Error("Il primo avvio ha creato una configurazione Telegram.");
  }
  console.log("Primo avvio vuoto verificato.");
} finally {
  if (server.exitCode === null) {
    server.kill("SIGTERM");
    await new Promise((resolve) => server.once("exit", resolve));
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
}
