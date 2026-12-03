import { describe, expect, test } from "bun:test";
import {
  loadTokens,
  oklchToRgba,
  renderCss,
  renderOverlay,
  renderRust,
  renderSite,
  springCurve,
  staleOutputs,
} from "../scripts/gen-tokens";
import { readFileSync } from "node:fs";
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

  test("the accent is indigo in both themes", () => {
    const dark = tokens.color.dark.primary;
    const light = tokens.color.light.primary;
    if (!dark || !light) throw new Error("primary missing");
    const [dr, dg, db] = oklchToRgba(dark);
    const [lr, lg, lb] = oklchToRgba(light);
    expect(Math.abs(dr - 104) + Math.abs(dg - 128) + Math.abs(db - 248)).toBeLessThanOrEqual(3);
    expect(Math.abs(lr - 69) + Math.abs(lg - 86) + Math.abs(lb - 217)).toBeLessThanOrEqual(3);
  });

  test("raised keys have a theme for every surface", () => {
    for (const theme of ["dark", "light"] as const) {
      for (const key of ["elev-key", "elev-key-soft", "elev-key-line", "elev-key-accent"]) {
        expect(tokens.color[theme][key]).toContain("inset 0 ");
      }
    }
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
    expect(overlay).toContain("@define-color reaper_dark_primary rgb(104, 128, 248);");
    expect(overlay).toContain("@define-color reaper_light_primary");
  });

  test("the overlay gets warn and every glass role, in GTK CSS and in Rust", () => {
    const glass = Object.keys(tokens.color.dark).filter((r) => r.startsWith("glass-"));
    expect(glass.length).toBeGreaterThanOrEqual(7);
    for (const role of ["warn", "primary-line", "danger-soft", ...glass]) {
      expect(tokens.overlay).toContain(role);
      expect(tokens.color.light[role]).toBeDefined();
    }
    const rust = renderRust(tokens);
    for (const role of tokens.overlay) {
      expect(
        rust.match(new RegExp(`\\b${role.replaceAll("-", "_")}: TokenRgba \\{`, "g"))?.length,
      ).toBe(2);
    }
    expect(rust).toContain("pub const DUR_EXIT_FAST_MS: u64 = 90;");
  });

  test("exits are one step faster than entries, and presses scale down a little", () => {
    const d = tokens.duration;
    expect([d["exit-fast"], d["exit-base"], d["exit-slow"]]).toEqual([90, 120, 180]);
    expect(d["exit-fast"]).toBeLessThan(d.fast ?? 0);
    expect(d["exit-slow"]).toBeLessThan(d.slow ?? 0);
    expect(tokens.scale).toEqual({ press: 0.985, "press-ghost": 0.97 });
  });

  test("the studio and the site share the plate and the key values in both themes", () => {
    const css = renderCss(tokens);
    const site = renderSite(tokens);
    for (const out of [css, site]) {
      expect(out.match(/--brand-plate-a: oklch\(/g)?.length).toBe(2);
      expect(out.match(/--key-soft-fill: /g)?.length).toBe(2);
      expect(out).toContain("--scale-press: 0.985;");
    }
    expect(site).toContain("@media (prefers-color-scheme: light)");
  });

  test("the key utilities have no theme selector and the accent key uses the fill", () => {
    const keys = readFileSync(new URL("../tokens/key-utilities.css", import.meta.url), "utf8");
    expect(keys).not.toMatch(/data-theme|prefers-color-scheme/);
    expect(keys).toMatch(/@utility key-accent \{\n {2}--key-fill: var\(--primary-fill\);/);
    for (const css of ["../src/styles/app.css", "../site/app/globals.css"]) {
      const src = readFileSync(new URL(css, import.meta.url), "utf8");
      expect(src).toContain('@import "../../tokens/key-utilities.css";');
      expect(src).not.toContain("@utility key");
    }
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
