"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconBond, IconChart, IconHome, IconList, IconReceipt, IconScale, IconSettings, IconWallet } from "./icons";
import ThemeToggle from "./ThemeToggle";

/**
 * `corto` è l'etichetta della barra del telefono: lì ogni voce ha una sesta
 * parte dello schermo, e «Investimenti» per intero non ci sta.
 */
const LINKS = [
  { href: "/", label: "Riepilogo", corto: "Riepilogo", Icon: IconHome },
  { href: "/movimenti", label: "Movimenti", corto: "Movimenti", Icon: IconList },
  { href: "/investimenti", label: "Investimenti", corto: "Titoli", Icon: IconChart },
  { href: "/andamento", label: "Come vanno i soldi", corto: "Come va", Icon: IconScale },
  {
    href: "/obbligazioni",
    label: "Obbligazioni",
    corto: "Bond",
    Icon: IconBond,
    sezione: "obbligazioni",
  },
  { href: "/fisco", label: "Fisco", corto: "Fisco", Icon: IconReceipt },
  { href: "/impostazioni", label: "Impostazioni", corto: "Opzioni", Icon: IconSettings },
];

/**
 * Le voci da mostrare: quelle delle sezioni in pausa spariscono. La barra è il
 * posto dove si sente di più il peso di una funzione che non si usa — su
 * telefono sono sei icone in fondo allo schermo, e una che non apri mai è
 * spazio rubato a quelle che apri.
 */
function visibili(dormienti: string[]) {
  return LINKS.filter((l) => !l.sezione || !dormienti.includes(l.sezione));
}

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** Barra laterale su computer. */
export function Sidebar({ dormienti = [] }: { dormienti?: string[] }) {
  const pathname = usePathname();
  const links = visibili(dormienti);
  return (
    <aside className="hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 md:border-r bg-surface px-4 py-6">
      <div className="flex items-center gap-2.5 px-2 pb-6">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-white">
          <IconWallet className="h-5 w-5" />
        </span>
        <span className="text-[17px] font-bold tracking-tight">Finanze</span>
      </div>

      <nav className="flex flex-col gap-1">
        {links.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-semibold transition-colors ${
                active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-ink"
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto px-1 pt-6">
        <ThemeToggle />
      </div>
    </aside>
  );
}

/** Barra in basso su telefono. */
export function BottomNav({ dormienti = [] }: { dormienti?: string[] }) {
  const pathname = usePathname();
  const links = visibili(dormienti);
  return (
    <nav className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t bg-surface/95 backdrop-blur safe-bottom">
      {/* Le colonne si contano da sole: scritte a mano, la voce in più finiva
          a capo da sola su una seconda riga. */}
      <div className="grid" style={{ gridTemplateColumns: `repeat(${LINKS.length}, minmax(0, 1fr))` }}>
        {links.map(({ href, corto, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              className={`flex min-w-0 flex-col items-center gap-1 py-2.5 text-[10px] font-semibold transition-colors ${
                active ? "text-accent" : "text-muted"
              }`}
            >
              <Icon className="h-[21px] w-[21px]" />
              <span className="w-full truncate text-center">{corto}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/** Intestazione visibile solo su telefono. */
export function MobileHeader() {
  return (
    <header className="md:hidden sticky top-0 z-30 flex items-center justify-between border-b bg-surface/95 px-4 py-3 backdrop-blur">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent text-white">
          <IconWallet className="h-[18px] w-[18px]" />
        </span>
        <span className="font-bold tracking-tight">Finanze</span>
      </div>
      <ThemeToggle compact />
    </header>
  );
}
