"use client";

import { useState, useTransition } from "react";
import { impostaVisibilita } from "@/lib/actions";

/**
 * Da dove si può aprire l'app. Non è una preferenza estetica: in «solo questo
 * Mac» il server non si affaccia proprio sulla rete, ed è l'unica cosa che
 * rende sicuro tenerla accesa su un Wi-Fi pubblico.
 */
export default function AccessoRete({
  soloLocale,
  ip,
  porta,
}: {
  soloLocale: boolean;
  ip: string | null;
  porta: string;
}) {
  const [scelta, setScelta] = useState(soloLocale);
  const [cambiato, setCambiato] = useState(false);
  const [, start] = useTransition();

  function cambia(solo: boolean) {
    if (solo === scelta) return;
    setScelta(solo);
    setCambiato(solo !== soloLocale);
    start(async () => {
      await impostaVisibilita(solo);
    });
  }

  return (
    <section className="card overflow-hidden">
      <div className="border-b px-4 py-3">
        <h2 className="text-[15px] font-bold">Da dove si apre</h2>
        <p className="text-[12.5px] text-muted">Chi può raggiungere l&apos;app</p>
      </div>

      <div className="space-y-2 p-4">
        <Scelta
          attiva={!scelta}
          onClick={() => cambia(false)}
          titolo="Anche dal telefono"
          testo="Raggiungibile da tutti i dispositivi sulla stessa Wi-Fi. Va bene a casa."
        />
        <Scelta
          attiva={scelta}
          onClick={() => cambia(true)}
          titolo="Solo su questo Mac"
          testo="Per chiunque altro l'app smette di esistere: niente porta aperta, niente traffico sulla rete. Da usare fuori casa."
        />

        {cambiato && (
          <p className="rounded-xl bg-accent-soft px-3 py-2.5 text-[12.5px] leading-relaxed text-accent">
            Scelta salvata. Ha effetto al <strong>prossimo avvio</strong>: premi{" "}
            <strong>⌘Q</strong> sull&apos;app e riaprila dal Dock.
          </p>
        )}

        {!scelta && (
          <div className="pt-1 text-[13.5px] leading-relaxed">
            {ip ? (
              <>
                <p className="text-muted">Dal telefono, sulla stessa Wi-Fi:</p>
                <p className="tabular select-all rounded-lg bg-accent-soft px-3 py-2.5 text-center text-[17px] font-bold text-accent">
                  http://{ip}:{porta}
                </p>
                <p className="mt-1.5 text-muted">
                  Su iPhone, dal menu Condividi di Safari scegli{" "}
                  <strong>Aggiungi alla schermata Home</strong>: da lì si apre come una vera app.
                  L&apos;indirizzo può cambiare se il router riassegna gli IP.
                </p>
              </>
            ) : (
              <p className="text-muted">
                Non risulti collegato a nessuna rete: connetti il Mac al Wi-Fi e ricarica.
              </p>
            )}
          </div>
        )}

        <p className="pt-1 text-[12px] leading-relaxed text-muted">
          L&apos;app viaggia in chiaro, senza il lucchetto del browser: su una rete di casa non è un
          problema, su un Wi-Fi pubblico chi ascolta leggerebbe tutto, PIN compreso. Per questo
          fuori casa la scelta giusta è la seconda.
        </p>
      </div>
    </section>
  );
}

function Scelta({
  attiva,
  onClick,
  titolo,
  testo,
}: {
  attiva: boolean;
  onClick: () => void;
  titolo: string;
  testo: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={attiva}
      className={`w-full rounded-xl border p-3 text-left transition ${
        attiva ? "border-accent bg-accent-soft" : "hover:bg-surface-2"
      }`}
    >
      <span className="flex items-center gap-2">
        <span
          className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 ${
            attiva ? "border-accent" : "border-[var(--bordo)]"
          }`}
        >
          {attiva && <span className="h-2 w-2 rounded-full bg-accent" />}
        </span>
        <span className={`text-[14px] font-semibold ${attiva ? "text-accent" : ""}`}>{titolo}</span>
      </span>
      <span className="mt-1 block pl-6 text-[12.5px] leading-relaxed text-muted">{testo}</span>
    </button>
  );
}
