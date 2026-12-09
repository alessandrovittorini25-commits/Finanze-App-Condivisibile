/**
 * Quando un avviso vale la pena di essere ripetuto.
 *
 * Sta in un file a parte — come `autoconferma.ts` — perché è la parte dove si
 * sbaglia, e qui si può provare senza aprire il database.
 *
 * Il difetto che ha fatto nascere questo file: la firma di un avviso includeva
 * la data, quindi una situazione che **persiste** (un conto che non quadra, un
 * movimento in attesa) ripartiva da zero ogni mattina. In due mesi sono partiti
 * 195 messaggi, più di quattro al giorno. Un bot che ripete la stessa cosa
 * tutti i giorni smette di essere letto, e allora tanto vale non averlo.
 */

export type Detto = { firma: string; il: string };

/**
 * Ogni quanto ripetere un avviso la cui situazione non è cambiata. Serve solo
 * a non farlo dimenticare: se un conto non quadra da tre settimane, una volta
 * a settimana è un promemoria, ogni giorno è rumore.
 */
export const GIORNI_PROMEMORIA = 7;

/** Legge una riga del registro, accettando anche il formato vecchio "data·firma". */
export function letto(v: Detto | string | undefined): Detto | null {
  if (!v) return null;
  if (typeof v === "string") {
    const i = v.indexOf("·");
    // Senza separatore non si sa cosa sia: meglio trattarlo come «mai detto».
    if (i < 0) return null;
    // Si spezza solo sul **primo** separatore: le firme dei budget contengono
    // a loro volta dei «·», e spezzarle tutte le farebbe sembrare sempre nuove.
    return { il: v.slice(0, i), firma: v.slice(i + 1) };
  }
  return typeof v.firma === "string" && typeof v.il === "string" ? v : null;
}

function giorniDa(iso: string, oggi: string): number {
  const quando = Date.parse(`${iso}T00:00:00Z`);
  const adesso = Date.parse(`${oggi}T00:00:00Z`);
  // Una data illeggibile non deve zittire l'avviso per sempre.
  if (!Number.isFinite(quando) || !Number.isFinite(adesso)) return Number.POSITIVE_INFINITY;
  return (adesso - quando) / 86_400_000;
}

/**
 * Un avviso parte se non è mai stato detto, se dice qualcosa di **diverso** da
 * prima, o se è passata una settimana dall'ultima volta.
 */
export function daRipetere(
  prima: Detto | string | undefined,
  firma: string,
  oggi: string,
): boolean {
  const vecchio = letto(prima);
  if (!vecchio) return true;
  if (vecchio.firma !== firma) return true;
  return giorniDa(vecchio.il, oggi) >= GIORNI_PROMEMORIA;
}
