"use client";

import { useState } from "react";
import TradeForm, { type AssetOption } from "./TradeForm";
import { IconPlus } from "./icons";
import { Modal } from "./ui";

export default function AddTrade({
  assets,
  accounts,
  defaultAssetId,
  label = "Nuova operazione",
  variant = "button",
}: {
  assets: AssetOption[];
  accounts: Array<{ id: number; name: string }>;
  defaultAssetId?: number;
  label?: string;
  variant?: "button" | "ghost" | "fab";
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {variant === "fab" ? (
        <button
          onClick={() => setOpen(true)}
          aria-label={label}
          className="md:hidden fixed bottom-[76px] right-4 z-40 grid h-14 w-14 place-items-center rounded-full bg-accent text-white shadow-lg shadow-black/25 active:scale-95"
        >
          <IconPlus className="h-6 w-6" />
        </button>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className={`btn ${variant === "ghost" ? "btn-ghost" : "btn-primary"}`}
        >
          <IconPlus className="h-[18px] w-[18px]" />
          {label}
        </button>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Operazione">
        <TradeForm
          assets={assets}
          accounts={accounts}
          defaultAssetId={defaultAssetId}
          onDone={() => setOpen(false)}
        />
      </Modal>
    </>
  );
}
