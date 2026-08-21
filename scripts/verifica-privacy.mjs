import fs from "node:fs";
import path from "node:path";
import { problemiPrivacy } from "../lib/privacy.ts";

const root = process.cwd();
const ignora = new Set([".git", ".next", "node_modules"]);

function raccogli(dir, prefix = "") {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignora.has(entry.name)) continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...raccogli(absolute, relative));
      continue;
    }
    const buffer = fs.readFileSync(absolute);
    const content = buffer.includes(0) ? null : buffer.toString("utf8");
    files.push({ path: relative, content });
  }
  return files;
}

const termini = (process.env.FINANZE_PRIVACY_TERMS ?? "")
  .split("|")
  .map((value) => value.trim())
  .filter(Boolean);
const problemi = problemiPrivacy(raccogli(root), termini);

if (problemi.length > 0) {
  console.error("Controllo privacy non superato:");
  for (const problema of problemi) console.error(`- ${problema.type}: ${problema.path}`);
  process.exitCode = 1;
} else {
  console.log("Controllo privacy superato.");
}
