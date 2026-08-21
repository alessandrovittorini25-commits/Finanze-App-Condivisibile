"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmtAxisEur, fmtEur, monthLabel } from "@/lib/money";
import type { CategorySlice, MonthPoint } from "@/lib/queries";

// Colori fissi (non variabili CSS): Recharts disegna su SVG e ha bisogno di
// valori reali. Questi tre funzionano bene sia su sfondo chiaro sia scuro.
const UP = "#10b981";
const DOWN = "#f43f5e";
const ACCENT = "#6366f1";

const axis = {
  stroke: "currentColor",
  tick: { fill: "currentColor", fontSize: 11, opacity: 0.55 },
  tickLine: false,
  axisLine: false,
} as const;

function Box({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-surface px-3 py-2 text-[12.5px] shadow-lg">{children}</div>
  );
}

/* -------------------------------------------- entrate e uscite per mese */

export function CashflowChart({ data }: { data: MonthPoint[] }) {
  const rows = data.map((d) => ({
    label: monthLabel(d.month, true),
    Entrate: d.income / 100,
    Uscite: d.expense / 100,
  }));

  return (
    <div className="h-56 w-full text-muted">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={3}>
          <XAxis dataKey="label" {...axis} />
          <YAxis {...axis} width={76} tickFormatter={fmtAxisEur} />
          <Tooltip
            cursor={{ fill: "currentColor", opacity: 0.06 }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <Box>
                  <div className="mb-1 font-bold text-ink">{label}</div>
                  {payload.map((p) => (
                    <div key={p.name} className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: p.color as string }}
                      />
                      <span className="text-muted">{p.name}</span>
                      <span className="tabular ml-auto font-semibold text-ink">
                        {fmtEur(Number(p.value))}
                      </span>
                    </div>
                  ))}
                </Box>
              ) : null
            }
          />
          <Bar dataKey="Entrate" fill={UP} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
          <Bar dataKey="Uscite" fill={DOWN} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------ spese per categoria */

export function CategoryDonut({ slices }: { slices: CategorySlice[] }) {
  const top = slices.slice(0, 8);
  const rest = slices.slice(8).reduce((s, c) => s + c.total, 0);
  const data = [
    ...top.map((c) => ({ name: c.name, value: c.total / 100, color: c.color })),
    ...(rest > 0 ? [{ name: "Altre", value: rest / 100, color: "#94a3b8" }] : []),
  ];

  return (
    <div className="h-52 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius="58%"
            outerRadius="88%"
            paddingAngle={2}
            stroke="none"
            isAnimationActive={false}
          >
            {data.map((d) => (
              <Cell key={d.name} fill={d.color} />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) =>
              active && payload?.length ? (
                <Box>
                  <span className="font-semibold text-ink">{payload[0].name}</span>
                  <span className="tabular ml-2 font-bold text-ink">
                    {fmtEur(Number(payload[0].value))}
                  </span>
                </Box>
              ) : null
            }
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------- andamento */

export function LineArea({
  points,
  color = ACCENT,
  height = 220,
  formatX,
}: {
  points: { t: number; v: number }[];
  color?: string;
  height?: number;
  formatX?: (t: number) => string;
}) {
  if (points.length < 2) {
    return (
      <div
        className="grid place-items-center text-[13px] text-muted"
        style={{ height }}
      >
        Servono almeno due rilevazioni per disegnare il grafico.
      </div>
    );
  }

  const fmtX =
    formatX ??
    ((t: number) =>
      new Date(t).toLocaleDateString("it-IT", { day: "2-digit", month: "short" }));

  return (
    <div className="w-full text-muted" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 6, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`grad-${color.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="t" {...axis} tickFormatter={fmtX} minTickGap={40} />
          {/* "auto" lascia scegliere a Recharts valori tondi (60.000 invece di 61.282) */}
          <YAxis {...axis} width={76} domain={["auto", "auto"]} tickFormatter={fmtAxisEur} />
          <Tooltip
            cursor={{ stroke: "currentColor", strokeOpacity: 0.25 }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <Box>
                  <div className="text-muted">
                    {new Date(Number(payload[0].payload.t)).toLocaleDateString("it-IT", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </div>
                  <div className="tabular font-bold text-ink">
                    {fmtEur(Number(payload[0].value))}
                  </div>
                </Box>
              ) : null
            }
          />
          <Area
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={2}
            fill={`url(#grad-${color.replace("#", "")})`}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
