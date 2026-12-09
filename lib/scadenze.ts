/**
 * Quando avvisare che il permesso di leggere una banca sta per scadere.
 *
 * Le banche danno il permesso per sei mesi. Scaduto quello, l'app smette di
 * vedere i movimenti di quel conto, e se ne accorge solo quando un controllo
 * fallisce: nel frattempo i conti sembrano fermi, non sbagliati. Meglio dirlo
 * prima, quando rinnovarlo è un minuto.
 *
 * Senza database, come `promemoria.ts`: così si prova con `node --test`.
 */

/** Quanti giorni prima della scadenza comincia l'avviso. */
export const GIORNI_PRIMA = 14;

export type Permesso = { banca: string; validoFino: string };
export type InScadenza = { banca: string; validoFino: string; giorni: number };

function giorniFra(da: string, a: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${da}T00:00:00Z`)) / 86_400_000);
}

/**
 * I permessi che scadono entro `GIORNI_PRIMA` giorni, o già scaduti. Una banca
 * con due conti collegati con lo stesso permesso compare una volta sola.
 */
export function permessiInScadenza(permessi: Permesso[], oggi: string): InScadenza[] {
  const visti = new Set<string>();
  const fuori: InScadenza[] = [];
  for (const p of permessi) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.validoFino)) continue;
    const giorni = giorniFra(oggi, p.validoFino);
    if (!Number.isFinite(giorni) || giorni > GIORNI_PRIMA) continue;
    const chiave = `${p.banca}|${p.validoFino}`;
    if (visti.has(chiave)) continue;
    visti.add(chiave);
    fuori.push({ banca: p.banca, validoFino: p.validoFino, giorni });
  }
  return fuori.sort((a, b) => a.giorni - b.giorni);
}
