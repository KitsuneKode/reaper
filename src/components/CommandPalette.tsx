import { lazy, Suspense, useEffect, useState } from "react";
import { loadCommandMenu, whenIdle } from "../lib/chunks";
import { isShortcutsKey } from "../lib/keymap";
import { isTyping } from "../lib/dom";
import { isPaletteShortcut } from "../lib/shortcuts";
import type { CommandActions } from "./CommandMenu";

const CommandMenu = lazy(loadCommandMenu);

export function CommandPalette(props: CommandActions) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { onShowShortcuts } = props;

  useEffect(() => whenIdle(() => setLoaded(true), 2500), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isShortcutsKey(e, isTyping(e.target))) {
        e.preventDefault();
        onShowShortcuts();
        return;
      }
      if (!isPaletteShortcut(e)) return;
      e.preventDefault();
      setLoaded(true);
      setOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onShowShortcuts]);

  if (!loaded) return null;
  return (
    <Suspense fallback={null}>
      <CommandMenu {...props} open={open} onOpenChange={setOpen} />
    </Suspense>
  );
}
