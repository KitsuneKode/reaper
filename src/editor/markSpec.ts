/**
 * The look of every screenshot mark, in one place. The studio preview, the studio export and
 * Quick Annotate (Cairo) all draw from these numbers; `tests/fixtures/mark-spec.json` is the
 * same table for the Rust side, and `tests/markSpec.test.ts` keeps the two equal.
 *
 * Lengths are in units of `u = max(max(width, height) / unitBasis, unitMin)` of the picture the
 * marks sit on, so a mark keeps its size relative to the screenshot at any resolution and stays
 * legible on a small one. `stroke_width` (3, 4 or 6) is a mark's size: it sets the stroke, and
 * text and step numbers scale their whole box by `sizes`. Colours are sRGB.
 */
export const MARK_SPEC = {
  unitBasis: 1440,
  unitMin: 0.75,
  strokePerWidth: 1.5,
  strokeWidths: { thin: 3, regular: 4, bold: 6 },
  sizes: { thin: 0.75, regular: 1, bold: 1.4 },
  shadow: { dy: 1.1, alpha: 0.32 },
  arrow: {
    head: 4.2,
    headMaxOfLength: 0.6,
    wing: 2,
    wingMaxOfLength: 0.45,
    wingMin: 0.9,
    sweep: 0.14,
    tail: 0.22,
    neck: 0.5,
    shadowSpread: 1.4,
  },
  rect: { radius: 8 },
  highlight: { alpha: 0.34, radius: 4 },
  spotlight: {
    dim: "rgba(8, 8, 12, 0.56)",
    radius: 10,
    line: "rgba(255, 255, 255, 0.28)",
    lineWidth: 1.5,
  },
  redact: {
    radius: 6,
    solid: "#000000",
    pending: "#1B1B1F",
    pixelateCell: 20,
    pixelateCellMin: 12,
    blurCoarse: 24,
    blurCoarseMin: 12,
    blurFine: 10,
    blurFineMin: 6,
  },
  step: {
    radius: 17,
    ring: 2.5,
    ringColor: "#FFFFFF",
    fontSize: 17,
    fontWeight: 700,
    longNumberScale: 0.78,
    baselineNudge: 1,
    shadows: [
      { spread: 2.4, alpha: 0.1 },
      { spread: 1.3, alpha: 0.16 },
      { spread: 0.5, alpha: 0.22 },
    ],
    shadowDy: 1.4,
    sheenTop: 0.22,
    sheenStop: 0.55,
  },
  text: {
    fontSize: 20,
    lineHeight: 25,
    height: 38,
    padX: 12,
    radius: 9,
    baselineNudge: 1,
    shadows: [
      { spread: 2.9, dy: 2, alpha: 0.05 },
      { spread: 1.6, dy: 1.3, alpha: 0.08 },
      { spread: 0.6, dy: 0.6, alpha: 0.12 },
    ],
    sheenTop: 0.16,
    sheenStop: 0.6,
    outline: { color: "rgba(0, 0, 0, 0.55)", widthOfFont: 0.16 },
    faces: {
      sans: { label: "Sans", weight: 600, tracking: -0.01, mono: false },
      display: { label: "Bold", weight: 800, tracking: -0.025, mono: false },
      mono: { label: "Mono", weight: 600, tracking: 0, mono: true },
    },
  },
  ink: { lumaThreshold: 0.6, dark: "#0A0A0A", light: "#FFFFFF" },
  fontFamily: `"Geist Variable", "Geist", "Inter", ui-sans-serif, system-ui, sans-serif`,
  monoFamily: `"Geist Mono Variable", "Geist Mono", ui-monospace, monospace`,
  colors: [
    { value: "#F5A524", label: "Amber" },
    { value: "#FF453A", label: "Red" },
    { value: "#7FBF7A", label: "Green" },
    { value: "#9D8CF0", label: "Iris" },
    { value: "#0A0A0A", label: "Black" },
    { value: "#FFFFFF", label: "White" },
  ],
} as const;

export type MarkSpec = typeof MARK_SPEC;
