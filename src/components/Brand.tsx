const SQUIRCLE = "M16 0C28.6 0 32 3.4 32 16S28.6 32 16 32 0 28.6 0 16 3.4 0 16 0Z";
const CRESCENT =
  "M53 7C28 5 7 24 7 48c0 23 18 41 42 41 21 0 38-15 42-34l-20 5c-4 7-12 12-22 12-14 0-25-10-25-24 0-13 9-23 23-24Z";

export function BrandMark({ size = 24, title }: { size?: number; title?: string }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path d={SQUIRCLE} fill="var(--mark-ink)" />
      <g transform="translate(5.4 5.4) scale(0.22)">
        <path d={CRESCENT} fill="var(--mark-ground)" />
        <circle cx="65" cy="41" r="11" fill="var(--mark-focal)" />
      </g>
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
