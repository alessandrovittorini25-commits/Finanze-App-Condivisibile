"use client";

import { useRef, useState, useTransition } from "react";
import { sbloccaConPin } from "@/lib/actions";
import { FormError } from "./ui";

/** Quello che si vede prima di entrare, quando il PIN è attivo. */
export default function SchermataBlocco() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const res = await sbloccaConPin(fd);
      if (!res.ok) {
        setError(res.error ?? "PIN sbagliato.");
        formRef.current?.reset();
      }
    });
  }

  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <form ref={formRef} action={submit} className="card w-full max-w-xs space-y-4 p-6 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent text-[22px] text-white">
          🔒
        </div>
        <div>
          <h1 className="text-[19px] font-bold">Finanze</h1>
          <p className="text-[13px] text-muted">Inserisci il PIN per entrare.</p>
        </div>

        <input
          name="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={8}
          placeholder="••••"
          className="field tabular text-center !text-[26px] !tracking-[0.5em]"
        />

        <FormError>{error}</FormError>

        <button type="submit" disabled={pending} className="btn btn-primary w-full">
          {pending ? "Controllo…" : "Entra"}
        </button>

        <p className="text-[11.5px] leading-relaxed text-muted">
          Se l&apos;hai dimenticato: il PIN si toglie cancellando la riga <code>pin_hash</code> dal
          file dei dati, oppure ripristinando un backup.
        </p>
      </form>
    </div>
  );
}
