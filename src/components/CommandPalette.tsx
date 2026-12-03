import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { loadCommandMenu, whenIdle } from "../lib/chunks";
import { isShortcutsKey } from "../lib/keymap";
import { overlayOwnsKeys, shortcutMayAct } from "../lib/keyScope";
import { isPaletteShortcut } from "../lib/shortcuts";
import type { CommandActions } from "./CommandMenu";

const CommandMenu = lazy(loadCommandMenu);

export function CommandPalette(props: CommandActions) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { onShowShortcuts } = props;
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => whenIdle(() => setLoaded(true), 2500), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isShortcutsKey(e, false) && shortcutMayAct(e)) {
        e.preventDefault();
        onShowShortcuts();
        return;
      }
      if (!isPaletteShortcut(e) || e.defaultPrevented) return;
      if (!openRef.current && overlayOwnsKeys()) return;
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
