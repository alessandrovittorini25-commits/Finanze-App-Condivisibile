import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSetting, setSetting } from "./db";

/**
 * Blocco con PIN.
 *
 * L'app gira in casa e non è raggiungibile da internet, quindi il PIN non
 * difende da un attacco vero: serve perché chiunque sia sulla stessa Wi-Fi —
 * un ospite, un coinquilino — non apra i tuoi conti digitando un indirizzo.
 * Per quello basta e avanza: il PIN non è salvato in chiaro (si conserva solo
 * la sua impronta con un sale casuale) e il confronto è a tempo costante.
 */

const COOKIE = "finanze-sblocco";
const GIORNI = 30;

function impronta(pin: string, sale: string): string {
  return createHash("sha256").update(`${sale}:${pin}`).digest("hex");
}

export function pinAttivo(): boolean {
  return getSetting("pin_hash") !== "";
}

export function impostaPin(pin: string) {
  const sale = randomBytes(16).toString("hex");
  setSetting("pin_sale", sale);
  setSetting("pin_hash", impronta(pin, sale));
  // Cambiando il PIN i vecchi sblocchi decadono, anche sugli altri dispositivi.
  setSetting("pin_sessione", randomBytes(16).toString("hex"));
  tentativoRiuscito();
}

export function togliPin() {
  setSetting("pin_hash", "");
  setSetting("pin_sale", "");
  setSetting("pin_sessione", "");
  tentativoRiuscito();
}

/* --------------------------------------------------------- tentativi */

/**
 * Un PIN di quattro cifre sono diecimila combinazioni: senza un freno, chi è
 * sulla stessa rete le prova tutte in pochi minuti. Dopo qualche errore si
 * aspetta, e più si insiste più si aspetta.
 *
 * L'attesa sta nel database e non in memoria: riavviare l'app non la azzera.
 */
const SCALINI: Array<[number, number]> = [
  [12, 15 * 60],
  [8, 2 * 60],
  [5, 30],
];

/** Quanti secondi manca da aspettare, zero se si può provare. */
export function attesaPin(): number {
  const fino = Number(getSetting("pin_attesa_fino", "0"));
  return fino > Date.now() ? Math.ceil((fino - Date.now()) / 1000) : 0;
}

export function tentativoSbagliato() {
  const n = Number(getSetting("pin_tentativi", "0")) + 1;
  setSetting("pin_tentativi", String(n));
  const scalino = SCALINI.find(([soglia]) => n >= soglia);
  if (scalino) setSetting("pin_attesa_fino", String(Date.now() + scalino[1] * 1000));
}

export function tentativoRiuscito() {
  setSetting("pin_tentativi", "0");
  setSetting("pin_attesa_fino", "0");
}

export function pinCorretto(pin: string): boolean {
  const atteso = getSetting("pin_hash");
  if (!atteso) return true;
  const dato = impronta(pin, getSetting("pin_sale"));
  const a = Buffer.from(atteso);
  const b = Buffer.from(dato);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Il valore che finisce nel cookie: cambia se cambi PIN. */
function gettone(): string {
  return createHash("sha256")
    .update(`${getSetting("pin_hash")}:${getSetting("pin_sessione")}`)
    .digest("hex");
}

export async function sbloccato(): Promise<boolean> {
  if (!pinAttivo()) return true;
  return gettoneValido((await cookies()).get(COOKIE)?.value);
}

/** Il nome del cookie, per chi deve leggerlo senza passare da `next/headers`. */
export const COOKIE_SBLOCCO = COOKIE;

/**
 * Come `sbloccato`, ma partendo dal valore del cookie invece che dalla
 * richiesta: serve al proxy, che riceve la richiesta grezza.
 */
export function gettoneValido(valore: string | undefined): boolean {
  if (!pinAttivo()) return true;
  if (typeof valore !== "string" || valore.length === 0) return false;
  const atteso = Buffer.from(gettone());
  const dato = Buffer.from(valore);
  return atteso.length === dato.length && timingSafeEqual(atteso, dato);
}

/**
 * Da chiamare in cima a ogni pagina che mostra dati.
 *
 * Non basta che il layout disegni la schermata di blocco al posto del
 * contenuto: la pagina verrebbe comunque eseguita e il suo HTML — saldi
 * compresi — finirebbe nella risposta. Qui invece la pagina si ferma prima
 * di produrre qualsiasi cosa.
 */
export async function proteggi() {
  if (!(await sbloccato())) redirect("/sblocca");
}

export async function ricordaSblocco() {
  (await cookies()).set(COOKIE, gettone(), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: GIORNI * 24 * 60 * 60,
  });
}

export async function dimenticaSblocco() {
  (await cookies()).delete(COOKIE);
}
