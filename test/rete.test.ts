import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const progetto = fileURLToPath(new URL("..", import.meta.url));

function leggiHostServizio(dataDir: string): string {
  return execFileSync(
    "bash",
    [path.join(progetto, "scripts", "servizio.sh"), "indirizzo"],
    {
      cwd: progetto,
      env: { ...process.env, FINANZE_DATA_DIR: dataDir },
      encoding: "utf8",
    },
  ).trim();
}

test("senza configurazione la rete parte soltanto su questo Mac", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "finanze-rete-default-"));
  try {
    assert.equal(leggiHostServizio(dataDir), "127.0.0.1");
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("abilitare e disabilitare il telefono sono scelte esplicite e reversibili", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "finanze-rete-scelta-"));
  try {
    fs.writeFileSync(path.join(dataDir, "rete"), "0.0.0.0\n");
    assert.equal(leggiHostServizio(dataDir), "0.0.0.0");
    fs.writeFileSync(path.join(dataDir, "rete"), "127.0.0.1\n");
    assert.equal(leggiHostServizio(dataDir), "127.0.0.1");
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("il servizio usa davvero l'host scelto e resta locale senza file", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "finanze-rete-servizio-"));
  try {
    assert.equal(leggiHostServizio(dataDir), "127.0.0.1");
    fs.writeFileSync(path.join(dataDir, "rete"), "0.0.0.0\n");
    assert.equal(leggiHostServizio(dataDir), "0.0.0.0");
    fs.writeFileSync(path.join(dataDir, "rete"), "valore-non-valido\n");
    assert.equal(leggiHostServizio(dataDir), "127.0.0.1");
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("i comandi predefiniti di Next espongono solo il loopback", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(progetto, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  };
  for (const nome of ["dev", "start", "avvia"]) {
    assert.match(pkg.scripts[nome], /(?:-H|--hostname) 127\.0\.0\.1(?:\s|$)/);
  }
  assert.match(pkg.scripts["anche-dal-telefono"], /0\.0\.0\.0/);
});
