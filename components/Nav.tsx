"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IconBond,
  IconChart,
  IconHome,
  IconList,
  IconReceipt,
  IconSettings,
  IconWallet,
} from "./icons";
import ThemeToggle from "./ThemeToggle";

/**
 * `corto` è l'etichetta della barra del telefono: lì ogni voce ha una sesta
 * parte dello schermo, e «Investimenti» per intero non ci sta.
 */
const LINKS = [
  { href: "/", label: "Riepilogo", corto: "Riepilogo", Icon: IconHome },
  { href: "/movimenti", label: "Movimenti", corto: "Movimenti", Icon: IconList },
  { href: "/investimenti", label: "Investimenti", corto: "Titoli", Icon: IconChart },
  { href: "/obbligazioni", label: "Obbligazioni", corto: "Bond", Icon: IconBond },
  { href: "/fisco", label: "Fisco", corto: "Fisco", Icon: IconReceipt },
  { href: "/impostazioni", label: "Impostazioni", corto: "Opzioni", Icon: IconSettings },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** Barra laterale su computer. */
export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 md:border-r bg-surface px-4 py-6">
      <div className="flex items-center gap-2.5 px-2 pb-6">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-white">
          <IconWallet className="h-5 w-5" />
        </span>
        <span className="text-[17px] font-bold tracking-tight">Finanze</span>
      </div>

      <nav className="flex flex-col gap-1">
        {LINKS.map(({ href, label, Icon }) => {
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
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t bg-surface/95 backdrop-blur safe-bottom">
      <div className="grid grid-cols-6">
        {LINKS.map(({ href, corto, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              className={`flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-semibold transition-colors ${
                active ? "text-accent" : "text-muted"
              }`}
            >
              <Icon className="h-[21px] w-[21px]" />
              <span className="w-full truncate px-0.5 text-center">{corto}</span>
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
