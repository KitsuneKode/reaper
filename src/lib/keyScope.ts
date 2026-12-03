import { isTyping } from "./dom";

const SHOWN = ":not([data-closed]):not([data-ending-style]):not([hidden])";

const OVERLAYS = [
  `[role="dialog"]${SHOWN}`,
  `[role="alertdialog"]${SHOWN}`,
  `[role="menu"]${SHOWN}`,
  `[role="listbox"][data-open]${SHOWN}`,
  "[data-key-owner]",
].join(", ");

const CONTROLS =
  'button, a[href], summary, input, select, textarea, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="menuitem"], [role="option"], [role="tab"], [role="slider"], [contenteditable="true"]';

export function overlayOwnsKeys(root: ParentNode = document): boolean {
  return root.querySelector(OVERLAYS) !== null;
}

export function shortcutMayAct(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return false;
  if (isTyping(e.target)) return false;
  return !overlayOwnsKeys();
}

export function spacePlays(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.closest || el === document.body || el === document.documentElement) return true;
  if (el.closest(CONTROLS)) return false;
  return el.closest("[data-space-plays]") !== null;
}
