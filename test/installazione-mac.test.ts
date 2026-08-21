import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { creaAppleScript } from "../scripts/apple-script.mjs";
import { installaApplicazione } from "../scripts/installazione-mac.mjs";

const progetto = fileURLToPath(new URL("..", import.meta.url));

test("conserva l'app precedente prima di installare quella nuova", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "finanze-installa-"));
  const source = path.join(root, "nuova.app");
  const destination = path.join(root, "Finanze.app");
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, "versione"), "nuova");
  fs.mkdirSync(destination);
  fs.writeFileSync(path.join(destination, "versione"), "vecchia");
  const result = installaApplicazione(source, destination, new Date("2026-08-21T12:34:56Z"));
  assert.equal(fs.readFileSync(path.join(destination, "versione"), "utf8"), "nuova");
  assert.ok(result.backup);
  assert.equal(fs.readFileSync(path.join(result.backup, "versione"), "utf8"), "vecchia");
  fs.rmSync(root, { recursive: true, force: true });
});

test("ripristina l'app precedente se l'installazione non riesce", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "finanze-ripristina-"));
  const source = path.join(root, "inesistente.app");
  const destination = path.join(root, "Finanze.app");
  fs.mkdirSync(destination);
  fs.writeFileSync(path.join(destination, "versione"), "vecchia");

  assert.throws(() => installaApplicazione(source, destination));
  assert.equal(fs.readFileSync(path.join(destination, "versione"), "utf8"), "vecchia");
  assert.deepEqual(
    fs.readdirSync(root).filter((file) => file.startsWith("Finanze.backup-")),
    [],
  );
  fs.rmSync(root, { recursive: true, force: true });
});

test(
  "l'AppleScript dell'app nativa compila su macOS",
  { skip: process.platform !== "darwin" },
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "finanze-applescript-"));
    const source = path.join(root, "Finanze.applescript");
    const application = path.join(root, "Finanze.app");
    const script = creaAppleScript("/private/tmp/progetto", "/private/tmp/servizio.sh");

    fs.writeFileSync(source, script);
    try {
      execFileSync("/usr/bin/osacompile", ["-l", "AppleScript", "-s", "-o", application, source]);
      assert.ok(fs.statSync(application).isDirectory());
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);

test(
  "crea e aggiorna l'app nativa conservando una copia recuperabile",
  { skip: process.platform !== "darwin" },
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "finanze-app-nativa-"));
    const application = path.join(root, "Finanze.app");

    try {
      for (let tentativo = 0; tentativo < 2; tentativo += 1) {
        execFileSync(process.execPath, [path.join(progetto, "scripts", "crea-app.mjs")], {
          cwd: progetto,
          env: { ...process.env, FINANZE_DESTINAZIONE: root },
        });
      }

      assert.ok(fs.statSync(application).isDirectory());
      assert.equal(
        execFileSync(
          "/usr/libexec/PlistBuddy",
          ["-c", "Print :CFBundleIdentifier", path.join(application, "Contents", "Info.plist")],
          { encoding: "utf8" },
        ).trim(),
        "app.finanze.personale",
      );
      const backups = fs
        .readdirSync(root)
        .filter((file) => /^Finanze\.backup-.+\.app$/.test(file));
      assert.equal(backups.length, 1);
      assert.ok(fs.statSync(path.join(root, backups[0])).isDirectory());
      execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", application]);
      execFileSync("/usr/bin/codesign", [
        "--verify",
        "--deep",
        "--strict",
        path.join(root, backups[0]),
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);

test("installer e servizi non contengono identificativi del proprietario", () => {
  for (const file of [
    "../scripts/crea-app.mjs",
    "../scripts/avvio-automatico.sh",
    "../scripts/servizio.sh",
    "../Installa Finanze.command",
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /vitto|\/Users\//i);
  }
});
