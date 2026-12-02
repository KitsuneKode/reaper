import { describe, expect, test } from "bun:test";
import {
  loadTokens,
  oklchToRgba,
  renderCss,
  renderOverlay,
  springCurve,
  staleOutputs,
} from "../scripts/gen-tokens";
import { legacyCounts, nativeTitleAttributes, ratchetErrors, scan } from "../scripts/token-ratchet";

const tokens = loadTokens();

describe("design tokens", () => {
  test("type scale is five whole-pixel steps", () => {
    const sizes = Object.values(tokens.text).map((t) => t.size);
    expect(sizes).toEqual([11, 12, 13, 15, 20]);
    for (const t of Object.values(tokens.text)) {
      expect(Number.isInteger(t.size)).toBe(true);
      expect(Number.isInteger(t.line)).toBe(true);
    }
  });

  test("bundled Geist leads every stack and SF fonts are gone", () => {
    expect(tokens.font.sans[0]).toBe("Geist Variable");
    expect(tokens.font.display[0]).toBe("Geist Variable");
    expect(tokens.font.mono[0]).toBe("Geist Mono Variable");
    expect(JSON.stringify(tokens.font)).not.toMatch(/SF ?(Pro|Mono)|SFMono/);
  });

  test("primary is iOS blue in both themes", () => {
    const dark = tokens.color.dark.primary;
    const light = tokens.color.light.primary;
    if (!dark || !light) throw new Error("primary missing");
    const [dr, dg, db] = oklchToRgba(dark);
    const [lr, lg, lb] = oklchToRgba(light);
    expect(Math.abs(dr - 10) + Math.abs(dg - 132) + Math.abs(db - 255)).toBeLessThanOrEqual(3);
    expect(Math.abs(lr - 0) + Math.abs(lg - 122) + Math.abs(lb - 255)).toBeLessThanOrEqual(3);
  });

  test("four concentric radii and three springs", () => {
    const radii = Object.values(tokens.radius).map((r) => r.px);
    expect(radii).toHaveLength(4);
    expect(radii.toSorted((a, b) => a - b)).toEqual(radii);
    expect(Object.keys(tokens.spring)).toEqual(["snappy", "smooth", "gentle"]);
  });

  test("spring curves settle in order and run from 0 to 1", () => {
    const [snappy, smooth, gentle] = (["snappy", "smooth", "gentle"] as const).map((k) => {
      const s = tokens.spring[k];
      if (!s) throw new Error(k);
      return springCurve(s);
    });
    if (!snappy || !smooth || !gentle) throw new Error("springs");
    expect(snappy.durationMs).toBeLessThan(smooth.durationMs);
    expect(smooth.durationMs).toBeLessThan(gentle.durationMs);
    for (const c of [snappy, smooth, gentle]) {
      expect(c.points[0]).toBe(0);
      expect(c.points.at(-1)).toBe(1);
    }
  });

  test("every role exists in both themes and every alias resolves", () => {
    expect(Object.keys(tokens.color.light).toSorted()).toEqual(
      Object.keys(tokens.color.dark).toSorted(),
    );
    for (const role of Object.values(tokens.semantic)) {
      expect(tokens.color.dark[role]).toBeDefined();
    }
  });

  test("generated CSS is Tailwind v4 theme plus semantic roots, with no raw literals", () => {
    const css = renderCss(tokens);
    expect(css).toContain("@theme inline");
    expect(css).toContain(':root[data-theme="light"]');
    expect(css).toContain("--color-primary: var(--primary);");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });

  test("overlay tokens are GTK colours for both themes", () => {
    const overlay = renderOverlay(tokens);
    expect(overlay).toContain("@define-color reaper_dark_primary rgb(10, 132, 255);");
    expect(overlay).toContain("@define-color reaper_light_primary");
  });

  test("generated files are up to date", () => {
    expect(staleOutputs(tokens)).toEqual([]);
  });
});

describe("token ratchet", () => {
  test("flags native title attributes only", () => {
    const src = `export const A = () => (
      <>
        <button title="x" />
        <m.div title="y" />
        <Section title="ok" />
        <InspectorGroup title="ok"><span /></InspectorGroup>
      </>
    );`;
    const found = nativeTitleAttributes("a.tsx", src);
    expect(found.map((f) => f.line)).toEqual([3, 4]);
  });

  test("counts legacy colour and font-size literals", () => {
    const css = ".a{color:#fff;background:rgba(0,0,0,.5);font-size:12px}.b{color:var(--ink-1)}";
    expect(legacyCounts(css)).toEqual({ colorLiterals: 2, fontSizeLiterals: 1 });
  });

  test("the ceiling only moves down", () => {
    const base = { colorLiterals: 3, fontSizeLiterals: 0 };
    expect(ratchetErrors({ colorLiterals: 3, fontSizeLiterals: 0 }, base)).toEqual([]);
    expect(ratchetErrors({ colorLiterals: 4, fontSizeLiterals: 0 }, base)).toHaveLength(1);
    expect(ratchetErrors({ colorLiterals: 1, fontSizeLiterals: 1 }, base)).toHaveLength(1);
  });

  test("the studio source has no findings", () => {
    expect(scan().findings).toEqual([]);
  });
});
