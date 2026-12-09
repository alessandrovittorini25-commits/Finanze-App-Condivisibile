/**
 * I comandi che il bot capisce, e gli indirizzi per aprire l'app dal telefono.
 *
 * Niente database e niente rete: così le regole si provano una per una.
 */

export type Comando = "apri" | "aiuto" | null;

/**
 * Che cosa ha chiesto, se ha chiesto qualcosa.
 *
 * Telegram aggiunge il nome del bot ai comandi nei gruppi («/apri@mio_bot»),
 * e la tastiera dei telefoni spesso mette la maiuscola all'inizio: senza
 * togliere l'uno e l'altra, metà dei comandi non verrebbero riconosciuti.
 */
export function interpretaComando(testo: string): Comando {
  const t = testo.trim().toLowerCase();
  if (!t.startsWith("/")) return null;
  const parola = t.slice(1).split(/[\s@]/)[0];
  if (["apri", "app", "link", "sito"].includes(parola)) return "apri";
  if (["start", "aiuto", "help"].includes(parola)) return "aiuto";
  return null;
}

export type Indirizzi = {
  /** Il nome del Mac in rete locale: non cambia quando cambia l'indirizzo. */
  nome: string | null;
  /** L'indirizzo numerico: brutto ma funziona anche dove il nome non risolve. */
  numero: string | null;
  porta: number;
};

/**
 * Il messaggio con cui aprire l'app dal telefono.
 *
 * Si danno **due** indirizzi di proposito: il nome `.local` è stabile e
 * sopravvive al cambio di indirizzo, ma su alcuni telefoni Android non si
 * risolve; il numero funziona sempre ma cambia quando il router lo rinnova.
 */
export function messaggioApri(i: Indirizzi): string {
  const righe: string[] = [];
  if (i.nome) righe.push(`http://${i.nome}:${i.porta}`);
  if (i.numero && i.numero !== i.nome) righe.push(`http://${i.numero}:${i.porta}`);

  if (righe.length === 0) {
    return "Non riesco a capire a che indirizzo sono raggiungibile. Apri l'app dal Mac e guarda in Impostazioni.";
  }

  // `null` marca le righe da togliere: le stringhe vuote sono spaziature
  // volute, e filtrarle tutte insieme appiattiva il messaggio in un muro.
  const parti: Array<string | null> = [
    "Ecco dove trovarmi, dalla stessa Wi-Fi di casa:",
    "",
    ...righe,
    "",
    righe.length > 1
      ? "Prova il primo: non cambia mai. Se il telefono non lo apre, usa il secondo."
      : null,
    righe.length > 1 ? "" : null,
    "Una volta aperto, dal menu del browser scegli «Aggiungi a schermata Home»: da lì in poi parte come un'app e non ti serve più questo comando.",
  ];
  return parti.filter((r): r is string => r !== null).join("\n");
}

export const MESSAGGIO_AIUTO = [
  "Scrivimi una spesa e la metto in lista, per esempio:",
  "",
  "· 12 spesa",
  "· caffè 1,20",
  "· 35 benzina revolut",
  "· +200 rimborso",
  "",
  "Nominando un conto i soldi vengono scalati da lì. Le trovi in cima a Movimenti, da confermare.",
  "",
  "/apri — ti do il link per aprire l'app dal telefono",
].join("\n");
