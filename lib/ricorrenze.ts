import { aggiungiPeriodi, alMese, prossimaScadenza } from "./cadenze";
import { all, run } from "./db";
import { todayIso } from "./money";
import type { Recurring, RecurringRow } from "./types";
import { dorme } from "./dormienti";

/**
 * Pagamenti che tornano da soli: rate, abbonamenti, affitto, stipendio.
 * I conti sulle date stanno in `cadenze.ts`, che serve anche al browser.
 */

const MAX_ARRETRATI = 60; // se la data di partenza è molto vecchia, non ne creiamo all'infinito

/**
 * Registra i movimenti arrivati a scadenza. La chiamano le pagine prima di
 * mostrare i conti: costa una SELECT e non fa nulla se non c'è niente da
 * registrare. Ogni movimento creato porta `recurring_id`, e il contatore della
 * regola avanza: ripassarci sopra due volte non lo duplica.
 */
export function applicaRicorrenze(oggi = todayIso()): number {
  // Sezione in pausa: le regole restano scritte, ma non generano movimenti.
  // Una cosa messa via non deve continuare a toccare i conti di nascosto.
  if (dorme("ricorrenze")) return 0;

  const regole = all<Recurring>("SELECT * FROM recurring WHERE active = 1");
  let creati = 0;

  for (const r of regole) {
    const ogni = Math.max(1, r.every);
    let volte = r.count;
    let scadenza = aggiungiPeriodi(r.start_date, volte * ogni, r.unit);

    for (let i = 0; i < MAX_ARRETRATI && scadenza <= oggi; i++) {
      // Una regola può avere una fine: l'ultima rata del finanziamento.
      if (r.end_date && scadenza > r.end_date) break;

      run(
        `INSERT INTO transactions (kind, amount_cents, date, category_id, account_id, note, recurring_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        r.kind,
        r.amount_cents,
        scadenza,
        r.category_id,
        r.account_id,
        (r.note || r.name).slice(0, 300),
        r.id,
      );
      creati++;
      volte++;
      scadenza = aggiungiPeriodi(r.start_date, volte * ogni, r.unit);
    }

    if (volte !== r.count) {
      run("UPDATE recurring SET count = ? WHERE id = ?", volte, r.id);
      // Finita l'ultima rata la regola si spegne da sola.
      if (r.end_date && scadenza > r.end_date) {
        run("UPDATE recurring SET active = 0 WHERE id = ?", r.id);
      }
    }
  }

  return creati;
}

export function getRicorrenze(): RecurringRow[] {
  const righe = all<RecurringRow>(
    `SELECT r.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color,
            a.name AS account_name
       FROM recurring r
       LEFT JOIN categories c ON c.id = r.category_id
       LEFT JOIN accounts   a ON a.id = r.account_id
      ORDER BY r.active DESC, r.kind, r.name COLLATE NOCASE`,
  );
  return righe.map((r) => ({
    ...r,
    prossima: prossimaScadenza(r),
    al_mese_cents: alMese(r),
  }));
}
