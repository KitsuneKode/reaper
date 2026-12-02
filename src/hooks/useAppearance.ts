import { useEffect, useState } from "react";
import { readRawPref, writeRawPref } from "../lib/prefs";
import { DEFAULT_ACCENT, isAccentId } from "../lib/presets";
import type { AccentId, ThemeMode } from "../lib/types";

const isTheme = (v: unknown): v is ThemeMode => v === "dark" || v === "light";

export function useAppearance() {
  const [theme, setTheme] = useState<ThemeMode>(() => readRawPref("reaper:theme", isTheme, "dark"));
  const [accent, setAccent] = useState<AccentId>(() =>
    readRawPref("reaper:accent", isAccentId, DEFAULT_ACCENT),
  );

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.accent = accent;
    root.classList.toggle("dark", theme === "dark");
    writeRawPref("reaper:theme", theme);
    writeRawPref("reaper:accent", accent);
  }, [theme, accent]);

  return { theme, accent, setTheme, setAccent };
}
