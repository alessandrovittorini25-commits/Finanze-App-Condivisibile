/**
 * Indovina quale conto dell'app corrisponde a un conto della banca.
 *
 * La banca dice «esiste il conto IT77…791»: che quello sia il conto che tu
 * chiami «Fineco» lo sa solo chi ha scritto i due elenchi. Quasi sempre però
 * i nomi si somigliano, e allora tanto vale proporlo.
 *
 * Funzione pura, senza database: si può provare da sola.
 */

/** Toglie tutto ciò che non è una lettera e la parola «bank», che non distingue. */
function normalizza(nome: string): string {
  return nome
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .replace(/bank$/, "");
}

export type ContoApp = { id: number; name: string };

/**
 * Restituisce il conto dell'app da proporre, o null se non c'è una risposta
 * ovvia. Nel dubbio non si sceglie: sbagliare conto sposta soldi che non
 * tornano più, e correggerlo a mano dopo è peggio che sceglierlo prima.
 */
export function proponiAbbinamento(
  bancaNome: string,
  valuta: string,
  contiApp: ContoApp[],
  giaPresi: ReadonlySet<number>,
): number | null {
  // Le valute secondarie di un conto multivaluta restano fuori: chi le usa
  // davvero saprà scegliersele.
  if (valuta.toUpperCase() !== "EUR") return null;

  const banca = normalizza(bancaNome);
  if (!banca) return null;

  // L'ambiguità si giudica su **tutti** i conti, non solo su quelli ancora
  // liberi: se «Revolut» è già preso, il candidato non diventa «Revolut 2»,
  // che è un secondo conto vero e proprio. Meglio non scegliere.
  const unico = (candidati: ContoApp[]): number | null =>
    candidati.length === 1 && !giaPresi.has(candidati[0].id) ? candidati[0].id : null;

  // Prima il nome identico: fra «Revolut» e «Revolut 2» vince quello esatto.
  const esatti = contiApp.filter((c) => normalizza(c.name) === banca);
  if (esatti.length > 0) return unico(esatti);

  // Poi uno che comincia come l'altro: «FinecoBank» sta a «Fineco».
  const simili = contiApp.filter((c) => {
    const n = normalizza(c.name);
    return n.length >= 3 && (n.startsWith(banca) || banca.startsWith(n));
  });
  return unico(simili);
}
