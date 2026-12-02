import { lazy, Suspense, useEffect, useState } from "react";
import { isPaletteShortcut } from "../lib/shortcuts";
import type { CommandActions } from "./CommandMenu";

const CommandMenu = lazy(() => import("./CommandMenu"));

export function CommandPalette(props: CommandActions) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPaletteShortcut(e)) return;
      e.preventDefault();
      setLoaded(true);
      setOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!loaded) return null;
  return (
    <Suspense fallback={null}>
      <CommandMenu {...props} open={open} onOpenChange={setOpen} />
    </Suspense>
  );
}
