import { sbloccato } from "@/lib/blocco";
import { todayIso } from "@/lib/money";
import { getTransactions } from "@/lib/queries";

function csvCell(value: string | number) {
  const s = String(value);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Esporta i movimenti in CSV per aprirli con Excel o Numbers.
 * Usiamo il punto e virgola e la virgola decimale: è il formato che
 * Excel in italiano riconosce senza dover importare a mano.
 */
export async function GET() {
  if (!(await sbloccato())) return new Response("Bloccato", { status: 401 });

  const rows = getTransactions({ limit: 100_000 });
  const header = ["Data", "Tipo", "Importo", "Categoria", "Conto", "Nota"];

  const body = rows.map((t) =>
    [
      t.date,
      t.kind === "income" ? "Entrata" : "Uscita",
      (t.amount_cents / 100).toFixed(2).replace(".", ","),
      t.category_name ?? "",
      t.account_name ?? "",
      t.note,
    ]
      .map(csvCell)
      .join(";"),
  );

  // Il BOM iniziale fa sì che Excel legga correttamente gli accenti.
  const csv = "﻿" + [header.join(";"), ...body].join("\r\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="movimenti-${todayIso()}.csv"`,
    },
  });
}
