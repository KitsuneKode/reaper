import { describe, expect, test } from "bun:test";
import { DEFAULT_AUDIO_MIX } from "../src/lib/types";
import {
  DEFAULT_DUCK,
  duckPath,
  duckResponse,
  duckShape,
  SPEECH_MS,
} from "../src/editor/video/duckShape";

const at = (shape = DEFAULT_DUCK, ms: number) =>
  duckResponse(shape).find((p) => p.ms === ms)?.db ?? Number.NaN;

describe("duck shape", () => {
  test("a mix saved before the settings ducks as it always did", () => {
    expect(duckShape(DEFAULT_AUDIO_MIX)).toEqual({ depthDb: -12, attackMs: 150, releaseMs: 600 });
  });

  test("settings are clamped to the ranges the mixer accepts", () => {
    const mix = {
      ...DEFAULT_AUDIO_MIX,
      duck_depth_db: -60,
      duck_attack_ms: 1,
      duck_release_ms: Number.NaN,
    };
    expect(duckShape(mix)).toEqual({ depthDb: -24, attackMs: 20, releaseMs: 600 });
  });

  test("the music sits at full level until speech, then settles at the depth", () => {
    expect(at(DEFAULT_DUCK, SPEECH_MS[0])).toBe(0);
    expect(at(DEFAULT_DUCK, SPEECH_MS[1])).toBeCloseTo(-12, 0);
  });

  test("a shorter attack dips sooner and a shorter release comes back sooner", () => {
    const quick = { ...DEFAULT_DUCK, attackMs: 40, releaseMs: 200 };
    expect(at(quick, SPEECH_MS[0] + 100)).toBeLessThan(at(DEFAULT_DUCK, SPEECH_MS[0] + 100));
    expect(at(quick, SPEECH_MS[1] + 400)).toBeGreaterThan(at(DEFAULT_DUCK, SPEECH_MS[1] + 400));
  });

  test("the path spans the sketch and stays inside it", () => {
    const d = duckPath({ ...DEFAULT_DUCK, depthDb: -24 }, 200, 40);
    const ys = [...d.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    expect(d.startsWith("M0.0 2.0")).toBe(true);
    expect(Math.max(...ys)).toBeLessThanOrEqual(38);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(2);
  });
});
