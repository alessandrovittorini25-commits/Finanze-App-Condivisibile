/**
 * Legge una spesa scritta di getto: «12 spesa», «caffè 1,20», «+200 rimborso».
 *
 * Qui dentro non si apre il database e non si chiama niente: è una funzione
 * pura, così la possono usare sia il server sia una pagina, e si può provare
 * da sola.
 */

// «regalo» sta fuori di proposito: quasi sempre è un regalo che compri, non uno
// che ricevi. Nel dubbio si sbaglia verso l'uscita, tanto poi confermi tu.
const ENTRATE = /\b(entrat[ao]|incass|stipendio|rimbors|bonific.*ricevut|vendut[oa])/i;

/** Un numero con virgola o punto, anche attaccato a «€», non dentro una parola. */
const NUMERO = /(?<![\w.,])[+-]?\d{1,7}(?:[.,]\d{1,2})?(?![\w])/g;

export type FraseLetta = {
  /** Positivo = entrata, negativo = uscita. Null se l'importo non si è capito. */
  centesimi: number | null;
  descrizione: string;
  /** Il conto nominato nel messaggio, se ce n'è uno. */
  contoId: number | null;
};

export type ContoNominabile = { id: number; name: string };

/** Toglie gli accenti senza cambiare la lunghezza delle parole di base, così
    le posizioni trovate qui valgono anche sul testo originale. */
const senzaAccenti = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Cerca il nome di un conto dentro la frase e lo toglie dalla descrizione:
 * «12 spesa revolut» è una spesa di 12 € sul conto Revolut, e la descrizione
 * è «spesa», non «spesa revolut».
 *
 * Vince il nome più lungo, altrimenti «Revolut 2» non si distinguerebbe mai
 * da «Revolut».
 */
function trovaConto(testo: string, conti: ContoNominabile[]): { id: number | null; resto: string } {
  const cercabile = senzaAccenti(testo).toLowerCase();

  const candidati = [...conti].sort((a, b) => b.name.length - a.name.length);
  for (const c of candidati) {
    const nome = senzaAccenti(c.name).toLowerCase().trim();
    if (!nome) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${nome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu");
    const dove = cercabile.search(re);
    if (dove < 0) continue;
    // Si taglia sul testo originale, alla stessa posizione: la versione senza
    // accenti ha la stessa lunghezza, quindi gli indici combaciano.
    const resto = testo.slice(0, dove) + " " + testo.slice(dove + nome.length);
    return { id: c.id, resto };
  }
  return { id: null, resto: testo };
}

export function interpreta(testo: string, conti: ContoNominabile[] = []): FraseLetta {
  const { id: contoId, resto } = trovaConto(testo, conti);

  const pulito = resto
    .replace(/€|\beuro\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const trovati = [...pulito.matchAll(NUMERO)];
  if (trovati.length === 0) {
    return { centesimi: null, descrizione: pulito.slice(0, 200) || "Spesa", contoId };
  }

  // Con più numeri («benzina 95 ottani 40,20») vince quello con i decimali:
  // è quasi sempre l'importo. Altrimenti il primo.
  const scelto = trovati.find((m) => /[.,]/.test(m[0])) ?? trovati[0];

  const valore = Number(scelto[0].replace(",", "."));
  if (!Number.isFinite(valore) || valore === 0) {
    return { centesimi: null, descrizione: pulito.slice(0, 200) || "Spesa", contoId };
  }

  const indice = scelto.index ?? 0;
  const descrizione =
    (pulito.slice(0, indice) + " " + pulito.slice(indice + scelto[0].length))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200) || "Spesa";

  // Il segno si dichiara col «+», oppure lo si intuisce dalle parole.
  const entrata = scelto[0].startsWith("+") || ENTRATE.test(descrizione);
  return {
    centesimi: Math.round(Math.abs(valore) * 100) * (entrata ? 1 : -1),
    descrizione,
    contoId,
  };
}
