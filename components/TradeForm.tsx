"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { saveTrade } from "@/lib/actions";
import { fmtDate, fmtEur, fmtQty, parseAmount, todayIso } from "@/lib/money";
import type { Side, TradeWithAccount } from "@/lib/types";
import { Field, FormError } from "./ui";

export type AssetOption = {
  id: number;
  symbol: string;
  name: string;
  kind: string;
  /** Identificativo presso la fonte dei prezzi (es. "bitcoin", "SWDA.MI"). */
  providerId: string;
  isin?: string;
  price: number | null;
  owned: number;
  defaultAccountId?: number;
};

export default function TradeForm({
  assets,
  accounts,
  initial,
  defaultAssetId,
  onDone,
}: {
  assets: AssetOption[];
  accounts: Array<{ id: number; name: string }>;
  initial?: TradeWithAccount | null;
  defaultAssetId?: number;
  onDone?: () => void;
}) {
  const [assetId, setAssetId] = useState<number>(
    initial?.asset_id ?? defaultAssetId ?? assets[0]?.id ?? 0,
  );
  const asset = assets.find((option) => option.id === assetId) ?? null;
  const [side, setSide] = useState<Side>(initial?.side ?? "buy");
  const [quantity, setQuantity] = useState(initial ? String(initial.quantity).replace(".", ",") : "");
  const [price, setPrice] = useState(
    initial ? String(initial.unit_price).replace(".", ",") : "",
  );
  const [fee, setFee] = useState(initial ? String(initial.fee).replace(".", ",") : "");
  const [accountId, setAccountId] = useState(
    initial?.payment_account_id ?? asset?.defaultAccountId ?? 0,
  );
  const [date, setDate] = useState(initial?.date ?? todayIso());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // Ricerca del prezzo storico ("non ricordo quanto l'ho pagato").
  const [cercandoPrezzo, setCercandoPrezzo] = useState(false);
  const [notaPrezzo, setNotaPrezzo] = useState<string | null>(null);

  const oggi = todayIso();

  async function prezzoDelGiorno() {
    if (!asset) return;
    setCercandoPrezzo(true);
    setNotaPrezzo(null);
    try {
      const res = await fetch(
        `/api/prezzo-storico?tipo=${asset.kind}&id=${encodeURIComponent(asset.providerId)}&data=${date}` +
          (asset.isin ? `&isin=${encodeURIComponent(asset.isin)}` : ""),
      );
      const { prezzo } = (await res.json()) as { prezzo: number | null };
      if (typeof prezzo === "number" && prezzo > 0) {
        setPrice(prezzo.toFixed(prezzo < 1 ? 6 : 2).replace(".", ","));
        setNotaPrezzo(`Prezzo di ${fmtDate(date, true)}: ${fmtEur(prezzo)}`);
      } else {
        setNotaPrezzo(
          "Non ho trovato il prezzo di quel giorno (può succedere per date molto lontane). Scrivilo a mano, anche approssimativo.",
        );
      }
    } catch {
      setNotaPrezzo("Non sono riuscito a recuperare il prezzo: controlla la connessione.");
    } finally {
      setCercandoPrezzo(false);
    }
  }

  const totale = useMemo(() => {
    const q = parseAmount(quantity);
    const p = parseAmount(price);
    const parsedFee = parseAmount(fee);
    const commissione = Number.isFinite(parsedFee) && parsedFee > 0 ? parsedFee : 0;
    if (!Number.isFinite(q) || !Number.isFinite(p)) return null;
    return side === "buy" ? q * p + commissione : Math.max(0, q * p - commissione);
  }, [fee, price, quantity, side]);

  function submit(fd: FormData) {
    setError(null);
    fd.set("asset_id", String(assetId));
    fd.set("side", side);
    fd.set("account_id", side === "buy" && accountId > 0 ? String(accountId) : "");
    start(async () => {
      const res = await saveTrade(fd);
      if (!res.ok) {
        setError(res.error ?? "Non è stato possibile salvare l'operazione.");
        return;
      }
      formRef.current?.reset();
      setQuantity("");
      setPrice("");
      setFee("");
      setAccountId(asset?.defaultAccountId ?? 0);
      setDate(todayIso());
      setNotaPrezzo(null);
      onDone?.();
    });
  }

  if (assets.length === 0) {
    return (
      <p className="py-6 text-center text-[13.5px] text-muted">
        Prima aggiungi almeno una crypto o un&apos;azione al portafoglio.
      </p>
    );
  }

  return (
    <form ref={formRef} action={submit} className="space-y-4">
      {initial && <input type="hidden" name="id" value={initial.id} />}

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-1">
        {(
          [
            ["buy", "Acquisto", "var(--up)"],
            ["sell", "Vendita", "var(--down)"],
          ] as const
        ).map(([value, label, color]) => (
          <button
            key={value}
            type="button"
            onClick={() => setSide(value)}
            className="rounded-lg py-2 text-[14px] font-bold transition-colors"
            style={side === value ? { background: color, color: "#fff" } : { color: "var(--muted)" }}
          >
            {label}
          </button>
        ))}
      </div>

      <Field label="Titolo">
        <select
          value={assetId}
          onChange={(e) => {
            const nextId = Number(e.target.value);
            const next = assets.find((option) => option.id === nextId);
            setAssetId(nextId);
            setAccountId(next?.defaultAccountId ?? 0);
          }}
          className="field"
        >
          {assets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.symbol} — {a.name}
            </option>
          ))}
        </select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field
          label="Quantità"
          hint={
            side === "sell" && asset ? `Possiedi ${fmtQty(asset.owned)} ${asset.symbol}` : undefined
          }
        >
          <input
            name="quantity"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,5"
            required
            className="field tabular"
          />
        </Field>

        <Field label="Prezzo unitario (€)">
          <input
            name="unit_price"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            required
            className="field tabular"
          />
        </Field>
      </div>

      {/* Non serve ricordarsi quanto si è pagato: basta la data. */}
      <div className="rounded-xl bg-surface-2 p-3">
        <p className="mb-2 text-[12.5px] leading-relaxed text-muted">
          Non ricordi il prezzo? Metti la <strong>data dell&apos;acquisto</strong> qui sotto e
          premi il secondo pulsante: lo cerco io.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {asset?.price != null && (
            <button
              type="button"
              onClick={() => {
                setPrice(asset.price!.toFixed(asset.price! < 1 ? 6 : 2).replace(".", ","));
                setNotaPrezzo(null);
              }}
              className="chip"
            >
              Prezzo di oggi · {fmtEur(asset.price)}
            </button>
          )}
          <button
            type="button"
            onClick={prezzoDelGiorno}
            disabled={cercandoPrezzo || date >= oggi}
            className="chip disabled:opacity-50"
          >
            {cercandoPrezzo ? "Cerco…" : `Prezzo del ${fmtDate(date)}`}
          </button>
        </div>
        {notaPrezzo && <p className="mt-2 text-[12.5px] text-accent">{notaPrezzo}</p>}
      </div>

      {totale !== null && totale > 0 && (
        <div className="rounded-xl bg-surface-2 px-3 py-2.5 text-[13.5px]">
          <span className="text-muted">
            {side === "buy" ? "Totale addebitato" : "Totale incassato"}
          </span>
          <span className="tabular float-right font-bold">{fmtEur(totale)}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Data dell'operazione">
          <input
            type="date"
            name="date"
            value={date}
            max={oggi}
            onChange={(e) => {
              setDate(e.target.value);
              setNotaPrezzo(null);
            }}
            className="field tabular"
          />
        </Field>
        <Field label="Commissioni (€)">
          <input
            name="fee"
            value={fee}
            onChange={(event) => setFee(event.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            className="field tabular"
          />
        </Field>
      </div>

      {side === "buy" && (
        <Field label="Pagato dal conto" hint="Facoltativo: serve a mantenere aggiornato il saldo.">
          <select
            value={accountId}
            onChange={(event) => setAccountId(Number(event.target.value))}
            className="field"
          >
            <option value={0}>Nessun conto</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Field label="Nota">
        <input
          name="note"
          defaultValue={initial?.note ?? ""}
          placeholder="es. acquisto su Binance"
          autoComplete="off"
          className="field"
        />
      </Field>

      <FormError>{error}</FormError>

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Salvataggio…" : initial ? "Salva modifiche" : "Registra operazione"}
      </button>
    </form>
  );
}
