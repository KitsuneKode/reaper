import { useEffect, useState } from "react";
import { fetchAppearance } from "../lib/bridge";
import { readRawPref, writeRawPref } from "../lib/prefs";
import type { ThemeMode, ThemePref } from "../lib/types";
import { useMediaQuery } from "./useMediaQuery";

const PREF_KEY = "reaper:theme";
/** The desktop's last answer, so Auto opens in the right theme before the bridge replies. */
const DESKTOP_KEY = "reaper:theme:desktop";
const DESKTOP_POLL_MS = 15_000;

const isPref = (v: unknown): v is ThemePref => v === "auto" || v === "dark" || v === "light";
const isCached = (v: unknown): v is ThemeMode | "none" =>
  v === "dark" || v === "light" || v === "none";

/**
 * The desktop's light or dark mode through the bridge (`reaper/appearance.json`, or kuwai's),
 * read while Auto is on: at once, when the window comes back, and every 15 s while it shows.
 * Null when the desktop doesn't say.
 */
function useDesktopAppearance(enabled: boolean): ThemeMode | null {
  const [mode, setMode] = useState<ThemeMode | null>(() => {
    const cached = readRawPref<ThemeMode | "none">(DESKTOP_KEY, isCached, "none");
    return cached === "none" ? null : cached;
  });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void fetchAppearance().then((next) => {
        if (!live) return;
        setMode(next);
        writeRawPref(DESKTOP_KEY, next ?? "none");
      });
    };
    read();
    const timer = window.setInterval(read, DESKTOP_POLL_MS);
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [enabled]);
  return enabled ? mode : null;
}

/** The theme to show: a pinned choice, else the desktop's mode, else the system's. */
export function resolveTheme(
  pref: ThemePref,
  desktop: ThemeMode | null,
  systemDark: boolean,
): ThemeMode {
  if (pref !== "auto") return pref;
  return desktop ?? (systemDark ? "dark" : "light");
}

/**
 * The studio's theme. Auto (the default) follows the desktop through the bridge, and the
 * system colour scheme when the desktop doesn't say; Dark and Light pin it.
 */
export function useAppearance() {
  const [pref, setPref] = useState<ThemePref>(() => readRawPref(PREF_KEY, isPref, "auto"));
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const desktop = useDesktopAppearance(pref === "auto");
  const theme = resolveTheme(pref, desktop, systemDark);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    delete root.dataset.accent;
    root.classList.toggle("dark", theme === "dark");
  }, [theme]);

  useEffect(() => {
    writeRawPref(PREF_KEY, pref);
  }, [pref]);

  return { theme, pref, setPref, setTheme: setPref as (theme: ThemeMode) => void };
}
