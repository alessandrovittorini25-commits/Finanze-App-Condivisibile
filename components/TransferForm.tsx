"use client";

import { useRef, useState, useTransition } from "react";
import { createTransfer } from "@/lib/actions";
import { todayIso } from "@/lib/money";
import type { Account } from "@/lib/types";
import { Field, FormError } from "./ui";

/**
 * Spostare soldi fra due conti tuoi. Non è una spesa e non è un'entrata:
 * il totale in tasca non cambia, cambia solo dove stanno i soldi.
 */
export default function TransferForm({
  accounts,
  onDone,
}: {
  accounts: Account[];
  onDone?: () => void;
}) {
  const [da, setDa] = useState<number | null>(accounts[0]?.id ?? null);
  const [a, setA] = useState<number | null>(accounts[1]?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function submit(fd: FormData) {
    setError(null);
    fd.set("from_account_id", da ? String(da) : "");
    fd.set("to_account_id", a ? String(a) : "");
    start(async () => {
      const res = await createTransfer(fd);
      if (!res.ok) {
        setError(res.error ?? "Qualcosa è andato storto.");
        return;
      }
      formRef.current?.reset();
      onDone?.();
    });
  }

  if (accounts.length < 2) {
    return (
      <p className="text-[13.5px] leading-relaxed text-muted">
        Per spostare dei soldi servono almeno due conti. Creane un altro in Impostazioni → I tuoi
        conti.
      </p>
    );
  }

  return (
    <form ref={formRef} action={submit} className="space-y-4">
      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-muted">Quanto sposti</span>
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[22px] font-bold text-muted">
            €
          </span>
          <input
            name="amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            required
            autoFocus
            className="field tabular !py-3 !pl-10 !text-[26px] !font-bold"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Da">
          <select
            value={da ?? ""}
            onChange={(e) => setDa(e.target.value ? Number(e.target.value) : null)}
            className="field"
          >
            {accounts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="A">
          <select
            value={a ?? ""}
            onChange={(e) => setA(e.target.value ? Number(e.target.value) : null)}
            className="field"
          >
            {accounts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Data">
        <input type="date" name="date" defaultValue={todayIso()} className="field tabular" />
      </Field>

      <Field label="Nota">
        <input
          name="note"
          placeholder="es. ricarica Revolut"
          autoComplete="off"
          className="field"
        />
      </Field>

      <FormError>{error}</FormError>

      <p className="text-[12.5px] leading-relaxed text-muted">
        Cambia solo il saldo dei due conti. Il giroconto non conta né fra le entrate né fra le
        uscite del mese: quei soldi non li hai guadagnati né spesi.
      </p>

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Sposto…" : "Sposta"}
      </button>
    </form>
  );
}
