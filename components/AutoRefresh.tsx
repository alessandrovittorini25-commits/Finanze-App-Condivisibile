"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { IconRefresh } from "./icons";

/**
 * Tiene i prezzi aggiornati: ricarica i dati della pagina ogni `seconds`
 * secondi, ma solo mentre la scheda è visibile (così sul telefono in tasca
 * non consuma batteria né chiamate alle API).
 */
export default function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [last, setLast] = useState<Date | null>(null);

  function aggiorna() {
    start(() => {
      router.refresh();
      setLast(new Date());
    });
  }

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
        setLast(new Date());
      }
    }, seconds * 1000);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        router.refresh();
        setLast(new Date());
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, seconds]);

  return (
    <button
      onClick={aggiorna}
      className="flex items-center gap-1.5 text-[12.5px] font-semibold text-muted transition-colors hover:text-ink"
      title="Aggiorna i prezzi adesso"
    >
      <IconRefresh className={`h-[15px] w-[15px] ${pending ? "animate-spin" : ""}`} />
      {last
        ? `Aggiornato alle ${last.toLocaleTimeString("it-IT", {
            hour: "2-digit",
            minute: "2-digit",
          })}`
        : "Prezzi live"}
    </button>
  );
}
