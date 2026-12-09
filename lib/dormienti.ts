import { getSetting, one, setSetting } from "./db";
import { CHIAVE, INIZIALI, SEZIONI, type Sezione, normalizza } from "./sezioni";

/**
 * Chi sta dormendo in questo momento.
 *
 * Sta separato da `lib/sezioni.ts` perché quello è un elenco e delle regole, e
 * si prova senza database; qui c'è l'unica cosa che ha bisogno di leggere e
 * scrivere, cioè la scelta che hai fatto tu.
 */

export function leggiDormienti(): string[] {
  // `getSetting` non distingue «vuoto» da «mai scritto», e qui la differenza
  // conta: vuoto vuol dire «le voglio tutte sveglie», mai scritto vuol dire
  // «è la prima volta, parti dalle quattro che non apre mai».
  const riga = one<{ value: string }>("SELECT value FROM settings WHERE key = ?", CHIAVE);
  if (!riga) {
    const iniziali = normalizza(INIZIALI);
    setSetting(CHIAVE, iniziali.join(","));
    return iniziali;
  }
  return normalizza(riga.value.split(","));
}

export function dorme(nome: string): boolean {
  return leggiDormienti().includes(nome);
}

/** Mette a dormire o risveglia una sezione. Torna com'è rimasta. */
export function cambiaSonno(nome: string, dormi: boolean): string[] {
  if (normalizza([nome]).length === 0) return leggiDormienti();

  const ora = new Set(leggiDormienti());
  if (dormi) ora.add(nome);
  else ora.delete(nome);

  const esito = normalizza([...ora]);
  setSetting(CHIAVE, esito.join(","));
  return esito;
}

/** Com'è messa adesso, per la schermata delle impostazioni. */
export function statoSezioni(): Array<Sezione & { dorme: boolean }> {
  const dormienti = leggiDormienti();
  return SEZIONI.map((s) => ({ ...s, dorme: dormienti.includes(s.nome) }));
}

/** Quante dormono, per il riassunto sotto al titolo della sezione. */
export function riassunto(): string {
  const n = leggiDormienti().length;
  if (n === 0) return "Tutte attive";
  if (n === SEZIONI.length) return `Tutte e ${n} in pausa`;
  return `${n} in pausa su ${SEZIONI.length}`;
}

/** Solo per le verifiche: com'è scritta la riga nel database. */
export function rigaGrezza(): string {
  return getSetting(CHIAVE);
}
