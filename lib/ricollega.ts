import type { DatabaseSync } from "node:sqlite";

/**
 * Quando ricolleghi una banca — per rinnovare il permesso che scade ogni sei
 * mesi — la banca dà ai conti un codice nuovo. Senza questo passaggio l'app li
 * vedeva come conti mai visti: da abbinare di nuovo, con la data di partenza
 * persa, mentre quelli vecchi restavano attaccati al tuo conto a chiedere
 * movimenti a una sessione morta.
 *
 * Qui il conto vecchio si riconosce da IBAN e valuta — Fineco ha lo stesso IBAN
 * per euro, franchi, sterline e dollari — e prende il codice nuovo: restano
 * l'abbinamento al conto dell'app, la data di partenza, l'ultimo controllo e i
 * movimenti in attesa. Nel dubbio (due conti uguali) non si sceglie.
 *
 * Riceve il database da fuori, così si prova con `node --test`.
 */
export type ContoRicollegato = { uid: string; iban: string; valuta: string };

export function riprendiConti(db: DatabaseSync, linkId: number, conti: ContoRicollegato[]): number {
  const chiave = (c: { iban: string; valuta: string }) => `${c.iban}|${c.valuta}`;
  const quanti = new Map<string, number>();
  for (const c of conti) if (c.iban) quanti.set(chiave(c), (quanti.get(chiave(c)) ?? 0) + 1);

  const giaNoto = db.prepare("SELECT 1 FROM bank_accounts WHERE uid = ?");
  const vecchi = db.prepare(
    "SELECT id FROM bank_accounts WHERE iban = ? AND valuta = ? AND uid <> ?",
  );
  const sposta = db.prepare("UPDATE bank_accounts SET uid = ?, link_id = ? WHERE id = ?");

  let ripresi = 0;
  for (const c of conti) {
    if (!c.iban || quanti.get(chiave(c)) !== 1) continue;
    if (giaNoto.get(c.uid)) continue;
    const trovati = vecchi.all(c.iban, c.valuta, c.uid) as Array<{ id: number }>;
    if (trovati.length !== 1) continue;
    sposta.run(c.uid, linkId, trovati[0].id);
    ripresi++;
  }
  return ripresi;
}

/**
 * I collegamenti rimasti senza conti dopo un rinnovo: la sessione vecchia, che
 * non serve più. Quelli a metà (senza sessione) li gestisce chi collega.
 */
export function togliCollegamentiVuoti(db: DatabaseSync, tranne: number): void {
  db.prepare(
    `DELETE FROM bank_links
      WHERE id <> ? AND session_id <> ''
        AND NOT EXISTS (SELECT 1 FROM bank_accounts ba WHERE ba.link_id = bank_links.id)`,
  ).run(tranne);
}
