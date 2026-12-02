import { useEffect, useState } from "react";
import { readRawPref, writeRawPref } from "../lib/prefs";
import type { ThemeMode } from "../lib/types";

const isTheme = (v: unknown): v is ThemeMode => v === "dark" || v === "light";

export function useAppearance() {
  const [theme, setTheme] = useState<ThemeMode>(() => readRawPref("reaper:theme", isTheme, "dark"));

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    delete root.dataset.accent;
    root.classList.toggle("dark", theme === "dark");
    writeRawPref("reaper:theme", theme);
  }, [theme]);

  return { theme, setTheme };
}
