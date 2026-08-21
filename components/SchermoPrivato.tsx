"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Lo schermo privato.
 *
 * Quando torni sull'app dopo esserne uscito — altra scheda, altra finestra,
 * telefono ripreso in mano — la pagina è già sfocata: chi si affaccia alle tue
 * spalle non fa in tempo a leggere niente. Un tocco e torna.
 *
 * Sfoca **tutta** la pagina invece dei singoli importi. Gli importi si stampano
 * in centoventotto punti diversi: taggarli uno per uno vuol dire prima o poi
 * dimenticarne uno, e un importo dimenticato è esattamente il buco che questa
 * cosa dovrebbe chiudere.
 *
 * Lo stato vero non sta in React: sta nella classe sul documento (che ci mette
 * lo script nel layout, prima del primo disegno) e in `localStorage`. Per
 * questo si legge con `useSyncExternalStore` invece di copiarlo in uno stato.
 */

const CHIAVE = "finanze-schermo-privato";
const CLASSE = "privato";

const ascoltatori = new Set<() => void>();

function iscriviti(avvisa: () => void) {
  ascoltatori.add(avvisa);
  return () => {
    ascoltatori.delete(avvisa);
  };
}

function avvisaTutti() {
  for (const a of ascoltatori) a();
}

/** Se l'utente ha acceso lo schermo privato. Acceso è il valore di partenza. */
function leggiAcceso(): boolean {
  try {
    return localStorage.getItem(CHIAVE) !== "0";
  } catch {
    return true;
  }
}

function impostaAcceso(acceso: boolean) {
  try {
    localStorage.setItem(CHIAVE, acceso ? "1" : "0");
  } catch {
    /* niente localStorage: vale per questa sessione */
  }
  if (!acceso) copri(false);
  avvisaTutti();
}

function leggiCoperto(): boolean {
  return document.documentElement.classList.contains(CLASSE);
}

function copri(sì: boolean) {
  document.documentElement.classList.toggle(CLASSE, sì);
  avvisaTutti();
}

/* --------------------------------------------------------------- pulsante */

export default function SchermoPrivato() {
  // Sul server non c'è niente da coprire: la sfocatura in quel momento la sta
  // già facendo la classe messa dallo script, che non passa da React.
  const coperto = useSyncExternalStore(iscriviti, leggiCoperto, () => false);
  const acceso = useSyncExternalStore(iscriviti, leggiAcceso, () => true);

  useEffect(() => {
    if (!acceso) return;

    // `visibilitychange` copre il cambio di scheda e il telefono che si blocca;
    // `blur` copre il passaggio a un'altra finestra sulla stessa scrivania,
    // che non fa scattare il primo.
    const suVisibilita = () => document.visibilityState === "hidden" && copri(true);
    const suUscita = () => copri(true);
    document.addEventListener("visibilitychange", suVisibilita);
    window.addEventListener("blur", suUscita);
    return () => {
      document.removeEventListener("visibilitychange", suVisibilita);
      window.removeEventListener("blur", suUscita);
    };
  }, [acceso]);

  if (!coperto || !acceso) return null;

  return (
    <button
      onClick={() => copri(false)}
      aria-label="Mostra gli importi"
      className="fixed inset-0 z-40 grid place-items-center bg-transparent"
    >
      <span className="rounded-full border bg-surface/90 px-5 py-2.5 text-[14px] font-semibold shadow-lg backdrop-blur-sm">
        Tocca per mostrare
      </span>
    </button>
  );
}

/* ------------------------------------------------------------ interruttore */

export function PannelloSchermoPrivato() {
  const acceso = useSyncExternalStore(iscriviti, leggiAcceso, () => true);

  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold">Schermo privato</h2>
          <p className="text-[12.5px] text-muted">{acceso ? "Acceso" : "Spento"}</p>
        </div>
        <button
          onClick={() => impostaAcceso(!acceso)}
          role="switch"
          aria-checked={acceso}
          aria-label="Schermo privato"
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${
            acceso ? "bg-accent" : "border bg-surface-2"
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
              acceso ? "left-[22px]" : "left-0.5"
            }`}
          />
        </button>
      </div>

      <p className="px-4 py-3.5 text-[13px] leading-relaxed text-muted">
        Ogni volta che torni sull&apos;app — da un&apos;altra scheda, da un&apos;altra finestra, o
        riprendendo in mano il telefono — la pagina è già <strong>sfocata</strong>. Un tocco e torna
        leggibile. Serve contro chi ti passa dietro le spalle: non fa in tempo a leggere niente.
      </p>
    </section>
  );
}
