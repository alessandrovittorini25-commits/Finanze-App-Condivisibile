import { sbloccato } from "@/lib/blocco";
import { calcolaFisco } from "@/lib/fisco";

function cella(v: string | number) {
  const s = String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const euro = (n: number) => n.toFixed(2).replace(".", ",");

/** Il riepilogo fiscale in un foglio di calcolo, da consegnare al commercialista. */
export async function GET(request: Request) {
  if (!(await sbloccato())) return new Response("Bloccato", { status: 401 });

  const anno = Number(new URL(request.url).searchParams.get("anno")) || new Date().getFullYear();
  const r = await calcolaFisco(anno);

  const righe: string[][] = [
    [`Riepilogo fiscale cripto-attività — anno d'imposta ${anno}`],
    ["Criterio di calcolo", "LIFO (art. 67 co. 1-bis TUIR, regime dichiarativo)"],
    ["Aliquota applicata", `${r.aliquota}%`],
    [],
    ["CESSIONI (quadro RT)"],
    ["Data", "Cripto", "Quantità", "Valore di realizzo", "Costo (LIFO)", "Plus/minusvalenza", "Causale"],
    ...r.cessioni.map((c) => [
      c.data,
      c.simbolo,
      String(c.quantita),
      euro(c.corrispettivo),
      euro(c.costo),
      euro(c.plusvalenza),
      c.motivo,
    ]),
    [],
    ["Totale plusvalenze", euro(r.plusvalenzeLorde)],
    ["Totale minusvalenze", euro(r.minusvalenze)],
    ["Saldo netto", euro(r.saldoNetto)],
    ["Imposta sostitutiva stimata", euro(r.impostaStimata)],
    [],
    ["DETTAGLIO LOTTI CONSUMATI (giustificativo del costo)"],
    ["Data cessione", "Cripto", "Quantità dal lotto", "Data acquisto del lotto", "Costo unitario"],
    ...r.cessioni.flatMap((c) =>
      c.lotti.map((l) => [c.data, c.simbolo, String(l.quantita), l.dataAcquisto, euro(l.costoUnitario)]),
    ),
    [],
    [`GIACENZE AL 31/12/${anno} (quadro RW)`],
    ["Cripto", "Quantità", "Prezzo", "Controvalore"],
    ...r.giacenze.map((g) => [
      g.simbolo,
      String(g.quantita),
      g.prezzoFine !== null ? euro(g.prezzoFine) : "n.d.",
      g.valoreFine !== null ? euro(g.valoreFine) : "n.d.",
    ]),
    ["Totale", "", "", euro(r.valoreFineAnno)],
    ["Imposta di bollo 2‰ (stima)", "", "", euro(r.valoreFineAnno * 0.002)],
  ];

  if (r.escluse.length > 0) {
    righe.push(
      [],
      ["USCITE NON TASSABILI (spostamenti fra portafogli propri)"],
      ["Data", "Cripto", "Quantità", "Causale"],
      ...r.escluse.map((e) => [e.data, e.simbolo, String(e.quantita), e.motivo]),
    );
  }

  if (r.daControllare.length > 0) {
    righe.push([], ["DA VERIFICARE CON IL COMMERCIALISTA"], ...r.daControllare.map((d) => [d]));
  }

  righe.push(
    [],
    ["Prospetto generato dall'app Finanze a partire dagli estratti conto originali."],
    ["Non sostituisce una consulenza fiscale: i dati vanno verificati da un professionista."],
  );

  // Il BOM fa leggere correttamente gli accenti a Excel.
  const csv = "﻿" + righe.map((r) => r.map(cella).join(";")).join("\r\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="fisco-cripto-${anno}.csv"`,
    },
  });
}
