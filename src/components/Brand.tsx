const SQUIRCLE = "M16 0C28.6 0 32 3.4 32 16S28.6 32 16 32 0 28.6 0 16 3.4 0 16 0Z";
const APERTURE = "M16 11.8L19.64 13.9L19.64 18.1L16 20.2L12.36 18.1L12.36 13.9Z";
const BLADES =
  "M16 11.8Q19.57 8.35 23.58 7.42M19.64 13.9Q24.41 15.27 27.22 18.28M19.64 18.1Q20.84 22.92 19.64 26.86M16 20.2Q12.43 23.65 8.42 24.58M12.36 18.1Q7.59 16.73 4.78 13.72M12.36 13.9Q11.16 9.08 12.36 5.14";

export function BrandMark({ size = 24, title }: { size?: number; title?: string }) {
  const fine = size >= 22;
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
      <circle cx="16" cy="16" r="10.6" fill="var(--mark-ground)" />
      <path d={BLADES} fill="none" stroke="var(--mark-ink)" strokeWidth={fine ? 1.2 : 1.45} />
      <path d={APERTURE} fill="var(--mark-ink)" />
      <circle cx="16" cy="16" r={fine ? 2.15 : 2.5} fill="var(--mark-focal)" />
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
