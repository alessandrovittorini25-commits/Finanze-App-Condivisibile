/**
 * Quanto aspettare fra un ascolto di Telegram e il successivo.
 *
 * Il filo che ascolta il bot gira in un ciclo continuo: di solito ogni giro
 * resta appeso fino a 25 secondi in attesa di un messaggio, e il ritmo lo dà
 * Telegram. Ma se un giro torna **subito** — bot scollegato, rete giù, errore
 * di Telegram — ripartire all'istante vuol dire girare a vuoto: con il bot
 * scollegato il ciclo non lasciava più spazio a nient'altro, e l'app smetteva
 * di rispondere a qualunque pagina con il Mac al 100%. Qui sta la regola, senza
 * rete e senza database, così si prova con `node --test`.
 */

export type StatoAscolto = "spento" | "ascoltato" | "errore";

/** Bot non collegato: si ricontrolla ogni tanto, nel caso lo colleghi. */
export const PAUSA_SENZA_BOT = 60_000;

/** Dopo un errore si rallenta, per non martellare Telegram a vuoto. */
export const PAUSA_DOPO_ERRORE = 30_000;

/**
 * La rete di sicurezza: qualunque cosa succeda, mai più di un giro al secondo.
 * Un messaggio appena arrivato aspetta al massimo questo, ed è impercettibile.
 */
export const GIRO_MINIMO = 1_000;

export function pausaDopo(stato: StatoAscolto, durataMs: number): number {
  if (stato === "spento") return PAUSA_SENZA_BOT;
  if (stato === "errore") return PAUSA_DOPO_ERRORE;
  return Math.max(0, GIRO_MINIMO - Math.max(0, durataMs));
}
