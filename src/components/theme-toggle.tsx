"use client";

import { Moon, Sun } from "lucide-react";

/** Light / dark switch. The saved choice is applied before first paint by the script in layout.tsx. */
export function ThemeToggle() {
  function toggle() {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem("inno_theme", dark ? "dark" : "light");
    } catch {
      /* storage unavailable — the choice just won't persist */
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="تبديل الوضع (فاتح / داكن)"
      title="تبديل الوضع (فاتح / داكن)"
      className="flex size-10 items-center justify-center rounded-xl border border-border bg-card/80 text-muted backdrop-blur transition-colors hover:text-fg"
    >
      <Moon className="size-5 dark:hidden" aria-hidden />
      <Sun className="hidden size-5 dark:block" aria-hidden />
    </button>
  );
}
