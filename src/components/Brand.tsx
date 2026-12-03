const CRESCENT =
  "M53 7C28 5 7 24 7 48c0 23 18 41 42 41 21 0 38-15 42-34l-20 5c-4 7-12 12-22 12-14 0-25-10-25-24 0-13 9-23 23-24Z";

/**
 * The standalone Sweep mark (brand/logo-mark-*.svg): crescent and dot in one neutral ink,
 * Ink on light and Paper on dark. The red dot is kept for an active recording
 * (brand/BRAND.md), so the interface never shows it here.
 */
export function BrandMark({ size = 24, title }: { size?: number; title?: string }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 96 96"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path d={CRESCENT} fill="var(--mark-ink)" />
      <circle cx="65" cy="41" r="11" fill="var(--mark-ink)" />
    </svg>
  );
}

export function Wordmark({ size = 24, version }: { size?: number; version?: string }) {
  return (
    <span className="brand">
      <BrandMark size={size} />
      <span className="brand-word">Reaper</span>
      {version && <span className="mono text-2xs text-ink-3">{version}</span>}
    </span>
  );
}
