import { peakIn } from "./timeline";

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const finiteOr = (value: number, fallback: number): number =>
  Number.isFinite(value) ? value : fallback;

/** The part of the zoomed timeline in view, as percentages of the whole take. */
export function computeViewportWindow(
  scrollLeft: number,
  clientWidth: number,
  contentWidth: number,
): { leftPct: number; widthPct: number } {
  const cw = finiteOr(clientWidth, 0);
  const tw = finiteOr(contentWidth, 0);
  if (tw <= 0 || cw <= 0 || cw >= tw) {
    return { leftPct: 0, widthPct: 100 };
  }
  const widthPct = clamp((cw / tw) * 100, 0, 100);
  const maxScroll = Math.max(0, tw - cw);
  const sl = clamp(finiteOr(scrollLeft, 0), 0, maxScroll);
  const leftPct = clamp((sl / tw) * 100, 0, 100 - widthPct);
  return { leftPct, widthPct };
}

/** The scroll position that centres the view on `clickRatio` of the take. */
export function scrollLeftFromOverviewClick(
  clickRatio: number,
  clientWidth: number,
  contentWidth: number,
): number {
  const cw = finiteOr(clientWidth, 0);
  const tw = finiteOr(contentWidth, 0);
  const maxScroll = Math.max(0, tw - cw);
  if (maxScroll <= 0 || cw <= 0) return 0;
  const ratio = clamp(finiteOr(clickRatio, 0), 0, 1);
  const targetLeft = ratio * tw - cw / 2;
  return clamp(targetLeft, 0, maxScroll);
}

/** The take's loudness as `barCount` bars in one SVG path, for the overview strip. */
export function buildOverviewWavePath(
  peaks: number[] | null,
  barCount = 96,
  width = 960,
  height = 20,
): string | null {
  if (!peaks || peaks.length === 0 || barCount <= 0) return null;
  const count = Math.max(1, Math.round(barCount));
  const slotW = width / count;
  const barW = Math.max(1, slotW * 0.62);
  const padX = (slotW - barW) / 2;
  let d = "";
  for (let i = 0; i < count; i++) {
    const amp = clamp(peakIn(peaks, i / count, (i + 1) / count), 0, 1);
    const barH = Math.max(1.5, amp * height);
    const x = (i * slotW + padX).toFixed(2);
    const y = (height - barH).toFixed(2);
    d += `M${x} ${y}h${barW.toFixed(2)}v${barH.toFixed(2)}h-${barW.toFixed(2)}z`;
  }
  return d;
}
