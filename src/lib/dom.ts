export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(el.isContentEditable);
}

export function isActivatable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(
    el?.closest?.("button, a[href], [role='button'], [role='radio'], [role='switch']"),
  );
}

/** An HTTP reason phrase on its own ("Not Found", "Bad Gateway"): every word capitalised. */
const REASON_PHRASE = /^[A-Z][\w'-]*(?: [A-Z][\w'-]*)*$/;
/** Paths, code, status numbers and the like, which a person can't act on. */
const TECHNICAL = /[/\\(){}<>=_`|]|:\s|\bHTTP\b|\b\d{3}\b|\bnull\b|\bundefined\b/;

/** Whether `text` reads as a sentence for people: capitalised, three words or more, no code. */
export function isPlainSentence(text: string): boolean {
  const t = text.trim();
  return (
    /^[A-Z“"]/.test(t) && t.split(/\s+/).length >= 3 && !REASON_PHRASE.test(t) && !TECHNICAL.test(t)
  );
}

/**
 * What to tell the person when `err` stopped an action: its own message when that was
 * written for people, else `fallback` ("Couldn’t … . <next step>"). Never a status line,
 * a network error or a developer message.
 */
export function errorText(err: unknown, fallback: string): string {
  if (!(err instanceof Error) || err.name === "TypeError" || err.name === "SyntaxError") {
    return fallback;
  }
  return isPlainSentence(err.message) ? err.message : fallback;
}

/** `text` ending in a full stop, so sentences can be joined. */
export function asSentence(text: string): string {
  const t = text.trim();
  return /[.!?…]$/.test(t) ? t : `${t}.`;
}
