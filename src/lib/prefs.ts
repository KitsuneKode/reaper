export function readRawPref<T extends string>(
  key: string,
  valid: (v: unknown) => v is T,
  fallback: T,
): T {
  try {
    const raw = window.localStorage.getItem(key);
    return valid(raw) ? raw : fallback;
  } catch {
    return fallback;
  }
}

export function writeRawPref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function readJsonPref<T>(key: string, valid: (v: unknown) => v is T, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return valid(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function writeJsonPref(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export const isBool = (v: unknown): v is boolean => typeof v === "boolean";
