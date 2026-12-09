"use client";

import { useEffect, useState, type ReactNode } from "react";
import { fmtEur, fmtPct } from "@/lib/money";
import { IconClose, IconTrash } from "./icons";

/* ------------------------------------------------------------------ modale */

export function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`animate-in relative flex max-h-[92vh] w-full flex-col overflow-hidden border bg-surface shadow-2xl
                    rounded-t-2xl sm:rounded-2xl ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}
      >
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <h2 className="text-[15px] font-bold">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Chiudi"
            className="grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
          >
            <IconClose className="h-[18px] w-[18px]" />
          </button>
        </div>
        <div className="safe-bottom overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- importi */

/** Importo colorato in verde o rosso a seconda del segno. */
export function Delta({
  value,
  pct,
  className = "",
  showSign = true,
}: {
  value: number;
  pct?: number | null;
  className?: string;
  showSign?: boolean;
}) {
  const tone = value > 0 ? "up" : value < 0 ? "down" : "text-muted";
  return (
    <span className={`tabular font-semibold ${tone} ${className}`}>
      {fmtEur(value, { sign: showSign })}
      {pct !== undefined && pct !== null && (
        <span className="ml-1.5 text-[0.85em] opacity-80">({fmtPct(pct)})</span>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------- varie */

export function Stat({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  tone?: "neutral" | "up" | "down" | "accent";
}) {
  const color =
    tone === "up" ? "up" : tone === "down" ? "down" : tone === "accent" ? "text-accent" : "";
  return (
    <div className="card p-4">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className={`tabular mt-1.5 text-[22px] font-bold leading-tight ${color}`}>{value}</div>
      {sub && <div className="mt-1 text-[13px] text-muted">{sub}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-bold">{children}</h2>
      {action}
    </div>
  );
}

export function Empty({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
      <div className="text-3xl">{icon}</div>
      <div className="font-semibold">{title}</div>
      {hint && <div className="max-w-xs text-[13px] text-muted">{hint}</div>}
    </div>
  );
}

/** Bottone elimina che chiede conferma prima di agire. */
export function DeleteButton({
  onConfirm,
  label = "Elimina",
  confirmLabel = "Confermi?",
  iconOnly = false,
}: {
  onConfirm: () => unknown | Promise<unknown>;
  label?: string;
  confirmLabel?: string;
  iconOnly?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  async function click() {
    if (!armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      setArmed(false);
    }
  }

  if (iconOnly && !armed) {
    return (
      <button
        onClick={click}
        disabled={busy}
        aria-label={label}
        className="grid h-10 w-10 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-[var(--down)]"
      >
        <IconTrash className="h-[17px] w-[17px]" />
      </button>
    );
  }

  return (
    <button onClick={click} disabled={busy} className="btn btn-danger px-3 py-1.5 text-[13px]">
      {busy ? "..." : armed ? confirmLabel : label}
    </button>
  );
}

/** Messaggio d'errore in linea sotto un form. */
export function FormError({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <p className="rounded-lg bg-[color-mix(in_srgb,var(--down)_12%,transparent)] px-3 py-2 text-[13px] font-medium down">
      {children}
    </p>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-semibold text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-muted">{hint}</span>}
    </label>
  );
}
