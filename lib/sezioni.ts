/**
 * Le parti dell'app che si possono **mettere a dormire** — l'elenco e le
 * regole, senza database: così si provano una per una con `node --test`.
 * Chi dorme davvero lo dice `lib/dormienti.ts`.
 *
 * Un'app personale si riempie di cose costruite per un'esigenza di un giorno e
 * poi mai aperte: il pianificatore della scala di obbligazioni, il riparto in
 * percentuali, i budget, le ricorrenze. Lasciarle lì non è gratis — occupano la
 * barra, allungano le pagine e fanno sembrare complicato quello che si usa
 * davvero. Cancellarle però è irreversibile, e una cosa che non serve oggi può
 * servire fra sei mesi.
 *
 * Quindi dormono: spariscono dalla vista, il codice resta dov'è e i dati non si
 * toccano. Si risvegliano da Impostazioni con un tocco, e tutto torna com'era.
 */

export const CHIAVE = "sezioni_dormienti";

export type Sezione = {
  nome: string;
  titolo: string;
  /** Cosa smetti di vedere. */
  dove: string;
  /** A cosa serviva, per decidere se risvegliarla. */
  aCosaServe: string;
};

export const SEZIONI: Sezione[] = [
  {
    nome: "obbligazioni",
    titolo: "Obbligazioni",
    dove: "la voce «Bond» nella barra",
    aCosaServe:
      "Spiega BOT e BTP e pianifica una scala di scadenze, per tenere i soldi fermi al riparo invece che sul conto.",
  },
  {
    nome: "allocazione",
    titolo: "Riparto in percentuali",
    dove: "il riquadro in fondo a Investimenti",
    aCosaServe:
      "Decidi quanta parte in azioni, obbligazioni e crypto e quanto comprare al mese per arrivarci. Nello stesso riquadro c'è il calcolo del fondo emergenze.",
  },
  {
    nome: "ricorrenze",
    titolo: "Pagamenti ricorrenti",
    dove: "il riquadro in fondo a Movimenti",
    aCosaServe:
      "Le spese che tornano ogni mese — abbonamenti, assicurazione — registrate da sole alla scadenza.",
  },
  {
    nome: "budget",
    titolo: "Budget per categoria",
    dove: "il riquadro dei budget nel Riepilogo",
    aCosaServe: "Un tetto di spesa al mese per categoria, con l'avviso su Telegram quando lo sfori.",
  },
];

/**
 * Quelle che dormono di partenza: le quattro che in tre mesi d'uso non sono
 * mai state aperte. La prima volta si semina l'impostazione, così la scelta è
 * scritta e non dedotta — e da lì in poi comanda solo quello che c'è scritto.
 */
export const INIZIALI = ["obbligazioni", "allocazione", "ricorrenze", "budget"];

/** Toglie i nomi che non esistono e i doppioni: una riga storta non deve rompere l'app. */
export function normalizza(nomi: string[]): string[] {
  const buoni = new Set(SEZIONI.map((s) => s.nome));
  return [...new Set(nomi.map((n) => n.trim()).filter((n) => buoni.has(n)))];
}

/** Il nome leggibile, per la pagina che si trova addormentata. */
export function titoloDi(nome: string): string {
  return SEZIONI.find((s) => s.nome === nome)?.titolo ?? nome;
}

/** La riga di una sezione, per chi deve disegnarla. */
export function sezioneDi(nome: string): Sezione | null {
  return SEZIONI.find((s) => s.nome === nome) ?? null;
}
