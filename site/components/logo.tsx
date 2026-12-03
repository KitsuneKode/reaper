import { cn } from "@/lib/utils";

const R =
  "M0 56V0h25c11 0 18 7 18 17 0 8-4 14-11 17l14 22H33L20 36h-9v20Zm11-30h13c5 0 8-3 8-8s-3-8-8-8H11Z";
const E = "M0 0h37v10H11v12h23v10H11v14h28v10H0Z";
const A = "M0 56 21 0h12l21 56H42l-4-12H16l-4 12Zm19-22h16L27 12Z";
const P = "M0 56V0h25c11 0 19 8 19 18s-8 18-19 18H11v20Zm11-30h13c5 0 9-3 9-8s-4-8-9-8H11Z";
const LETTERS: [string, number][] = [
  [R, 0],
  [E, 54],
  [A, 100],
  [P, 162],
  [E, 215],
  [R, 263],
];

export function Logo({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Reaper"
      className={cn("inline-flex items-center gap-2", className)}
    >
      <svg viewBox="0 0 96 96" className="size-6 shrink-0" aria-hidden="true">
        <path
          fill="currentColor"
          d="M53 7C28 5 7 24 7 48c0 23 18 41 42 41 21 0 38-15 42-34l-20 5c-4 7-12 12-22 12-14 0-25-10-25-24 0-13 9-23 23-24Z"
        />
        <circle cx="65" cy="41" r="11" className="fill-mark-focal" />
      </svg>
      <svg viewBox="0 0 317 64" className="h-4 w-auto" aria-hidden="true">
        <g transform="translate(4 4)" fill="currentColor" fillRule="evenodd">
          {LETTERS.map(([d, x]) => (
            <path key={x} transform={`translate(${x} 0)`} d={d} />
          ))}
        </g>
      </svg>
    </span>
  );
}
