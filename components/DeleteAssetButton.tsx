"use client";

import { useRouter } from "next/navigation";
import { deleteAsset } from "@/lib/actions";
import { DeleteButton } from "./ui";

export default function DeleteAssetButton({ id, symbol }: { id: number; symbol: string }) {
  const router = useRouter();
  return (
    <DeleteButton
      label={`Rimuovi ${symbol} dal portafoglio`}
      confirmLabel="Tocca di nuovo: cancella anche le operazioni"
      onConfirm={async () => {
        await deleteAsset(id);
        router.push("/investimenti");
      }}
    />
  );
}
