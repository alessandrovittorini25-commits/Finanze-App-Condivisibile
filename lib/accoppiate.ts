/**
 * Categorie che vanno lette **insieme**, perché la stessa attività produce
 * movimenti nei due versi.
 *
 * Esempio: «Prestiti agli amici» segna 1.000 € di uscite in due mesi, e quello
 * che torna indietro sta in «Restituzioni», che è un'entrata. Nessuna schermata
 * metteva insieme i due numeri, quindi il Riepilogo mostrava 1.000 € quando il
 * netto vero era 250 €. Vale per qualsiasi cosa che va e torna.
 *
 * Sta in un file a parte, senza database, così le regole si provano da sole.
 */

export type Voce = {
  /** `null` è la riga «Senza categoria»: non si abbina a niente. */
  id: number | null;
  name: string;
  icon: string;
  color: string;
  /** Somma dei movimenti, sempre positiva. */
  total: number;
  count: number;
  /** La categoria dell'altro verso, se l'hai abbinata. */
  oppostaId?: number | null;
};

export type Netto = {
  id: number | null;
  nome: string;
  icon: string;
  color: string;
  /** Quanto è uscito. */
  uscito: number;
  /** Quanto è rientrato dalla categoria abbinata (0 se non c'è). */
  rientrato: number;
  /** Uscito meno rientrato: il costo vero. Può essere negativo se ci guadagni. */
  netto: number;
  movimenti: number;
  /** true se questa riga somma due categorie. */
  accoppiata: boolean;
  /** Come si chiama l'altra metà, per poterlo dire in chiaro. */
  nomeOpposta: string;
};

export type Risultato = {
  /** Le uscite, con le accoppiate già nette. Ordinate dalla più pesante. */
  nette: Netto[];
  /** Le entrate che **non** sono state assorbite da un'uscita abbinata. */
  entrateRimaste: Voce[];
};

/**
 * Fonde ogni uscita con la sua entrata abbinata.
 *
 * L'abbinamento vale in tutti e due i sensi: basta averlo impostato da una
 * parte. L'entrata assorbita sparisce dal suo elenco, altrimenti lo stesso
 * denaro comparirebbe due volte — una come entrata, una come sconto sull'uscita.
 */
export function uniscoAccoppiate(uscite: Voce[], entrate: Voce[]): Risultato {
  const perId = new Map(entrate.filter((e) => e.id !== null).map((e) => [e.id, e]));
  const assorbite = new Set<number>();

  const nette: Netto[] = uscite.map((u) => {
    // L'abbinamento può essere scritto sull'uscita o sull'entrata: si guarda
    // da tutt'e due le parti, così non conta chi l'ha impostato per primo.
    const dallUscita = u.oppostaId != null ? perId.get(u.oppostaId) : undefined;
    const dallEntrata = u.id === null ? undefined : entrate.find((e) => e.oppostaId === u.id);
    const altra = dallUscita ?? dallEntrata;

    if (!altra) {
      return {
        id: u.id, nome: u.name, icon: u.icon, color: u.color,
        uscito: u.total, rientrato: 0, netto: u.total,
        movimenti: u.count, accoppiata: false, nomeOpposta: "",
      };
    }

    if (altra.id !== null) assorbite.add(altra.id);
    return {
      id: u.id, nome: u.name, icon: u.icon, color: u.color,
      uscito: u.total, rientrato: altra.total, netto: u.total - altra.total,
      movimenti: u.count + altra.count, accoppiata: true, nomeOpposta: altra.name,
    };
  });

  // Si ordina sul **netto**: è quello che conta per capire dove vanno i soldi.
  // Con le restituzioni dentro, i prestiti scivolano al loro posto vero.
  nette.sort((a, b) => b.netto - a.netto);

  return { nette, entrateRimaste: entrate.filter((e) => e.id === null || !assorbite.has(e.id)) };
}

/** La coppia è valida solo fra versi opposti, e una categoria non si abbina a sé. */
export function abbinamentoValido(
  a: { id: number; kind: string },
  b: { id: number; kind: string } | null,
): boolean {
  if (!b) return true; // togliere l'abbinamento è sempre lecito
  if (a.id === b.id) return false;
  return a.kind !== b.kind;
}

/**
 * Le voci da mostrare: le più pesanti, più **tutte** le accoppiate.
 *
 * Un'accoppiata può finire in fondo proprio perché l'abbinamento ha fatto il
 * suo lavoro — se al netto è in attivo, sarebbe sparito dall'elenco. Ma è la riga che più vale la pena guardare:
 * è quella dove il numero lordo diceva tutt'altro.
 */
export function daMostrare(voci: Netto[], quante = 8): Netto[] {
  const principali = voci.slice(0, quante);
  const dentro = new Set(principali.map((v) => v.id));
  return [...principali, ...voci.filter((v) => v.accoppiata && !dentro.has(v.id))];
}
