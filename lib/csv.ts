/**
 * Una cella di CSV per Excel o Numbers, col punto e virgola come separatore.
 *
 * Le descrizioni arrivano dalla banca, cioè da un negozio qualunque: un testo
 * che comincia con «=», «+», «-» o «@» Excel lo prende per una formula e lo
 * esegue appena apri il file. Davanti a quelli si mette un apostrofo, che
 * Excel non mostra e che lo fa restare testo. I numeri veri, anche negativi,
 * restano numeri.
 */
export function cellaCsv(v: string | number): string {
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s) && !/^-?[\d.,]+$/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
