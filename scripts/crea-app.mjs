/**
 * Crea l'applicazione "Finanze.app" da tenere nel Dock.
 * Si esegue una volta sola: npm run crea-app
 *
 * È un vero applet AppleScript (non un semplice script shell): così compare
 * nel Dock con la sua icona e si chiude con ⌘Q, fermando anche il server.
 * Il lavoro vero lo fa `scripts/servizio.sh`.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { creaAppleScript } from "./apple-script.mjs";
import { installaApplicazione } from "./installazione-mac.mjs";

const PROGETTO = process.cwd();
const DESTINAZIONE =
  process.env.FINANZE_DESTINAZIONE ?? process.argv[2] ?? path.join(os.homedir(), "Applications");
const APP = path.join(DESTINAZIONE, "Finanze.app");
const APP_TEMPORANEA = path.join(DESTINAZIONE, `.Finanze-install-${Date.now()}.app`);
const SERVIZIO = path.join(PROGETTO, "scripts", "servizio.sh");
const ICONA = path.join(PROGETTO, "public", "icon-512.png");

fs.chmodSync(SERVIZIO, 0o755);

const APPLESCRIPT = creaAppleScript(PROGETTO, SERVIZIO);

const sorgente = path.join(os.tmpdir(), `finanze-${Date.now()}.applescript`);

fs.mkdirSync(DESTINAZIONE, { recursive: true });
fs.writeFileSync(sorgente, APPLESCRIPT);

try {
  execFileSync("osacompile", [
    "-l",
    "AppleScript",
    "-s",
    "-o",
    APP_TEMPORANEA,
    sorgente,
  ]);
  execFileSync("sips", [
    "-s",
    "format",
    "icns",
    ICONA,
    "--out",
    path.join(APP_TEMPORANEA, "Contents", "Resources", "applet.icns"),
  ]);

  const plist = path.join(APP_TEMPORANEA, "Contents", "Info.plist");
  for (const [chiave, valore] of [
    ["CFBundleName", "Finanze"],
    ["CFBundleDisplayName", "Finanze"],
    ["CFBundleIdentifier", "app.finanze.personale"],
    ["CFBundleShortVersionString", "1.0"],
  ]) {
    try {
      execFileSync("/usr/libexec/PlistBuddy", ["-c", `Set :${chiave} ${valore}`, plist], {
        stdio: "ignore",
      });
    } catch {
      execFileSync("/usr/libexec/PlistBuddy", [
        "-c",
        `Add :${chiave} string ${valore}`,
        plist,
      ]);
    }
  }

  execFileSync("touch", [APP_TEMPORANEA]);
  execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", APP_TEMPORANEA]);
  const { backup } = installaApplicazione(APP_TEMPORANEA, APP);
  console.log(`Creata: ${APP}`);
  if (backup) console.log(`Copia precedente conservata: ${backup}`);
  console.log(
    'Aprila con un doppio clic, poi tienila nel Dock (tasto destro → Opzioni → "Mantieni nel Dock").',
  );
} finally {
  fs.rmSync(sorgente, { force: true });
  fs.rmSync(APP_TEMPORANEA, { recursive: true, force: true });
}
