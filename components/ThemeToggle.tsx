"use client";

import { IconMoon, IconSun } from "./icons";

/**
 * Cambia tema chiaro/scuro. Non teniamo il tema nello stato di React: la
 * verità è la classe `.dark` sull'elemento <html>, e le due icone si
 * alternano da sole via CSS. Così non c'è differenza fra server e browser.
 */
function toggle() {
  const scuro = document.documentElement.classList.toggle("dark");
  localStorage.setItem("finanze-tema", scuro ? "scuro" : "chiaro");
}

export default function ThemeToggle({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <button
        onClick={toggle}
        aria-label="Cambia tema"
        className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
      >
        <IconMoon className="h-5 w-5 dark:hidden" />
        <IconSun className="hidden h-5 w-5 dark:block" />
      </button>
    );
  }

  return (
    <button
      onClick={toggle}
      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-ink"
    >
      <IconMoon className="h-[18px] w-[18px] dark:hidden" />
      <IconSun className="hidden h-[18px] w-[18px] dark:block" />
      <span className="dark:hidden">Tema scuro</span>
      <span className="hidden dark:inline">Tema chiaro</span>
    </button>
  );
}
