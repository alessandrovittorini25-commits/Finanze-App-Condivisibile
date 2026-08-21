/**
 * Controlla che ogni titolo del catalogo interno abbia davvero un prezzo.
 * Uso: npm run verifica-catalogo
 *
 * Serve perché i simboli di borsa cambiano nel tempo (un ETF si sposta, cambia
 * emittente, viene fuso): se uno smette di funzionare, qui lo vedi subito.
 */
import { readFileSync } from "node:fs";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// Leggiamo i simboli dal catalogo senza compilare TypeScript.
const sorgente = readFileSync(new URL("../lib/catalogo.ts", import.meta.url), "utf8");
const simboli = [...sorgente.matchAll(/symbol:\s*"([^"]+)"/g)].map((m) => m[1]);

const attesa = (ms) => new Promise((r) => setTimeout(r, ms));

const ok = [];
const errori = [];
const bloccati = [];

for (const s of simboli) {
  let esito = null;
  for (const host of ["query1", "query2"]) {
    try {
      const r = await fetch(
        `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?interval=1d&range=5d`,
        { headers: { "User-Agent": UA, Accept: "application/json" } },
      );
      if (r.status === 429) {
        esito = "bloccato";
        await attesa(1200);
        continue;
      }
      if (!r.ok) {
        esito = `HTTP ${r.status}`;
        break;
      }
      const meta = (await r.json())?.chart?.result?.[0]?.meta;
      if (typeof meta?.regularMarketPrice === "number") {
        esito = { prezzo: meta.regularMarketPrice, valuta: meta.currency, nome: meta.longName ?? meta.shortName };
      } else {
        esito = "nessun prezzo";
      }
      break;
    } catch (e) {
      esito = e.message;
    }
  }

  if (esito && typeof esito === "object") {
    ok.push(s);
    console.log(`✓ ${s.padEnd(11)} ${String(esito.prezzo).padEnd(10)} ${esito.valuta ?? ""}  ${esito.nome ?? ""}`);
  } else if (esito === "bloccato") {
    bloccati.push(s);
    console.log(`… ${s.padEnd(11)} Yahoo sta limitando le richieste, riprova più tardi`);
  } else {
    errori.push(`${s} (${esito})`);
    console.log(`✗ ${s.padEnd(11)} ${esito}`);
  }

  await attesa(900); // gentili con Yahoo, altrimenti blocca l'indirizzo IP
}

console.log(`\nFunzionanti: ${ok.length} · Da correggere: ${errori.length} · Non verificati: ${bloccati.length}`);
if (errori.length) console.log("Da correggere in lib/catalogo.ts: " + errori.join(", "));
if (bloccati.length) console.log("Riprova fra un'ora per: " + bloccati.join(", "));
process.exit(errori.length ? 1 : 0);
