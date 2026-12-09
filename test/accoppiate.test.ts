import assert from "node:assert/strict";
import { test } from "node:test";
import { abbinamentoValido, daMostrare, uniscoAccoppiate, type Voce } from "../lib/accoppiate.ts";

const v = (id: number, name: string, total: number, count = 1, oppostaId: number | null = null): Voce =>
  ({ id, name, icon: "x", color: "#000", total, count, oppostaId });

test("i prestiti si leggono al netto delle restituzioni", () => {
  // 917 € usciti, 654,97 € rientrati.
  const { nette } = uniscoAccoppiate([v(16, "Prestiti agli amici", 91700, 38, 19)], [v(19, "Restituzioni", 65497, 14)]);
  assert.equal(nette.length, 1);
  assert.equal(nette[0].netto, 26203);
  assert.equal(nette[0].accoppiata, true);
  assert.equal(nette[0].nomeOpposta, "Restituzioni");
  assert.equal(nette[0].movimenti, 52, "conta i movimenti di tutte e due");
});

test("l'entrata assorbita sparisce dal suo elenco", () => {
  // Senza questo lo stesso denaro comparirebbe due volte.
  const { entrateRimaste } = uniscoAccoppiate(
    [v(16, "Prestiti", 1000, 1, 19)],
    [v(19, "Restituzioni", 400), v(1, "Stipendio", 500000)],
  );
  assert.deepEqual(entrateRimaste.map((e) => e.name), ["Stipendio"]);
});

test("l'abbinamento vale anche se impostato dall'altra parte", () => {
  const { nette } = uniscoAccoppiate([v(16, "Prestiti", 1000)], [v(19, "Restituzioni", 400, 1, 16)]);
  assert.equal(nette[0].netto, 600);
  assert.equal(nette[0].accoppiata, true);
});

test("una categoria senza coppia resta com'è", () => {
  const { nette } = uniscoAccoppiate([v(12, "Shopping", 202796, 31)], [v(1, "Stipendio", 500000)]);
  assert.equal(nette[0].netto, 202796);
  assert.equal(nette[0].rientrato, 0);
  assert.equal(nette[0].accoppiata, false);
});

test("se rientra più di quanto è uscito il netto diventa negativo", () => {
  // Un mese fortunato non deve diventare una spesa: dev'essere un guadagno.
  const { nette } = uniscoAccoppiate([v(16, "Prestiti", 1000, 1, 19)], [v(19, "Restituzioni", 2500)]);
  assert.equal(nette[0].netto, -1500);
});

test("l'ordine segue il netto, non il lordo", () => {
  // È il punto: col lordo i prestiti sembravano la seconda voce di spesa.
  const { nette } = uniscoAccoppiate(
    [v(16, "Prestiti", 108000, 51, 19), v(12, "Shopping", 202796, 31), v(21, "Macchina", 38750, 11)],
    [v(19, "Restituzioni", 65497, 14)],
  );
  assert.deepEqual(nette.map((n) => n.nome), ["Shopping", "Prestiti", "Macchina"]);
});

test("un abbinamento che punta a una categoria assente non rompe niente", () => {
  const { nette } = uniscoAccoppiate([v(16, "Prestiti", 1000, 1, 999)], []);
  assert.equal(nette[0].netto, 1000);
  assert.equal(nette[0].accoppiata, false);
});

test("si abbinano solo versi opposti, e mai una categoria a sé stessa", () => {
  const uscita = { id: 16, kind: "expense" };
  assert.equal(abbinamentoValido(uscita, { id: 19, kind: "income" }), true);
  assert.equal(abbinamentoValido(uscita, { id: 12, kind: "expense" }), false);
  assert.equal(abbinamentoValido(uscita, { id: 16, kind: "expense" }), false);
  assert.equal(abbinamentoValido(uscita, null), true, "togliere l'abbinamento si può");
});

test("un'accoppiata si vede anche se è scivolata in fondo", () => {
  // Al netto delle restituzioni i prestiti sono in attivo, quindi
  // finisce ultimo — ed è proprio la riga che vale la pena guardare, perché
  // il numero lordo diceva tutt'altro.
  const { nette } = uniscoAccoppiate(
    [
      v(12, "Shopping", 202796, 31),
      v(14, "Tasse", 85295, 2),
      v(16, "Prestiti", 108000, 51, 19),
    ],
    [v(19, "Restituzioni", 114497, 18)],
  );
  assert.equal(nette.at(-1)?.nome, "Prestiti", "sta in fondo, col netto negativo");
  const mostrate = daMostrare(nette, 2).map((n) => n.nome);
  assert.deepEqual(mostrate, ["Shopping", "Tasse", "Prestiti"]);
});

test("un'accoppiata già fra le prime non si ripete", () => {
  const { nette } = uniscoAccoppiate([v(16, "Prestiti", 108000, 51, 19)], [v(19, "Restituzioni", 1000)]);
  assert.equal(daMostrare(nette, 8).length, 1);
});
