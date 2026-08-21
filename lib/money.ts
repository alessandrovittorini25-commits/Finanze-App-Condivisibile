/** Formattazione e parsing in stile italiano (1.234,56 €). */

// `useGrouping: "always"` perché di default l'italiano non separa le migliaia
// nei numeri a quattro cifre (1850 invece di 1.850): su degli importi confonde.
const eur = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: "always",
});

const eurCompact = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  notation: "compact",
  maximumFractionDigits: 1,
});

const interi = new Intl.NumberFormat("it-IT", {
  maximumFractionDigits: 0,
  useGrouping: "always",
});

/** Etichette degli assi dei grafici: corte e senza decimali (es. "1.500 €"). */
export function fmtAxisEur(value: number) {
  if (!Number.isFinite(value)) return "";
  if (Math.abs(value) >= 1_000_000) return `${interi.format(value / 1_000_000)} Mln €`;
  return `${interi.format(Math.round(value))} €`;
}

/** Formatta un importo in euro. */
export function fmtEur(value: number, opts: { compact?: boolean; sign?: boolean } = {}) {
  const n = Number.isFinite(value) ? value : 0;
  const base = opts.compact && Math.abs(n) >= 10_000 ? eurCompact.format(n) : eur.format(n);
  if (opts.sign && n > 0) return `+${base}`;
  return base;
}

/** Formatta un importo salvato in centesimi. */
export function fmtCents(cents: number, opts: { compact?: boolean; sign?: boolean } = {}) {
  return fmtEur(cents / 100, opts);
}

export function fmtPct(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const s = value.toLocaleString("it-IT", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${value > 0 ? "+" : ""}${s}%`;
}

/** Quantità di un asset: le crypto possono avere molti decimali, le azioni pochi. */
export function fmtQty(qty: number) {
  if (!Number.isFinite(qty)) return "0";
  const digits = Math.abs(qty) >= 1000 ? 2 : Math.abs(qty) >= 1 ? 4 : 8;
  return qty
    .toLocaleString("it-IT", { minimumFractionDigits: 0, maximumFractionDigits: digits })
    .replace(/,?0+$/, (m) => (m.startsWith(",") ? "" : m));
}

/** Prezzo unitario: mostra più decimali per gli asset molto economici. */
export function fmtPrice(price: number) {
  if (!Number.isFinite(price)) return "—";
  const digits = Math.abs(price) >= 1 ? 2 : Math.abs(price) >= 0.01 ? 4 : 8;
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(price);
}

/**
 * Converte quello che l'utente scrive in un numero.
 * Accetta sia "1.234,56" (italiano) sia "1234.56" (inglese).
 */
export function parseAmount(input: string): number {
  if (typeof input !== "string") return NaN;
  const raw = input.trim().replace(/[€\s ]/g, "");
  if (!raw) return NaN;
  const lastComma = raw.lastIndexOf(",");
  const lastDot = raw.lastIndexOf(".");
  let normalized: string;
  if (lastComma > lastDot) {
    // La virgola è il separatore decimale: 1.234,56
    normalized = raw.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > lastComma) {
    // Il punto è il separatore decimale: 1,234.56
    normalized = raw.replace(/,/g, "");
  } else {
    normalized = raw.replace(/[.,]/g, "");
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}

export function toCents(value: number) {
  return Math.round(value * 100);
}

const MESI = [
  "gennaio",
  "febbraio",
  "marzo",
  "aprile",
  "maggio",
  "giugno",
  "luglio",
  "agosto",
  "settembre",
  "ottobre",
  "novembre",
  "dicembre",
];

/** "2026-08" → "agosto 2026" */
export function monthLabel(ym: string, short = false) {
  const [y, m] = ym.split("-");
  const name = MESI[Number(m) - 1] ?? "";
  const label = short ? name.slice(0, 3) : name;
  return `${label}${short ? "" : " "}${short ? ` ${y.slice(2)}` : y}`;
}

/** "2026-08-03" → "3 ago" oppure "3 agosto 2026" */
export function fmtDate(iso: string, long = false) {
  const [y, m, d] = iso.split("-");
  const name = MESI[Number(m) - 1] ?? "";
  if (long) return `${Number(d)} ${name} ${y}`;
  return `${Number(d)} ${name.slice(0, 3)}`;
}

export function todayIso() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 10);
}

export function currentMonth() {
  return todayIso().slice(0, 7);
}

/** Elenco degli ultimi `n` mesi, dal più vecchio al più recente. */
export function lastMonths(n: number, from = currentMonth()): string[] {
  const [y, m] = from.split("-").map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Dove porta una pressione della freccia dei mesi.
 *
 * `intenzione` è dove ci hanno già portato le pressioni precedenti, quelle per
 * cui la pagina nuova non è ancora arrivata. Serve perché tre pressioni rapide
 * devono spostare di **tre** mesi: partendo ogni volta da quello che si vede —
 * che dentro una raffica di click è ancora il mese vecchio — si sposterebbe di
 * uno solo, e le altre due andrebbero perse.
 *
 * Da «tutti i movimenti» si riparte dal mese corrente: è l'unico punto di
 * partenza sensato quando non si era su un mese.
 */
export function prossimoMese(
  intenzione: string | null,
  mese: string,
  passo: number,
  oggi = currentMonth(),
): string {
  const partenza = intenzione ?? (mese === "tutti" ? oggi : mese);
  return shiftMonth(partenza, passo);
}
