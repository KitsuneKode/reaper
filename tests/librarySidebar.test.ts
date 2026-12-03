import { describe, expect, test } from "bun:test";
import { recentProjects } from "../src/components/dashboard/model";
import type { ReaperProject } from "../src/lib/types";

const video = (id: string, at: string, demo = false) =>
  ({ id, kind: "video", title: id, created_at: at, demo_mode: demo }) as unknown as ReaperProject;
const shot = (id: string, at: string, image: string | null) =>
  ({
    id,
    kind: "screenshot",
    title: id,
    created_at: at,
    image_path: image,
  }) as unknown as ReaperProject;

describe("recent captures in the sidebar", () => {
  test("newest first, samples left out, capped", () => {
    const list = [
      video("old", "2026-11-01T10:00:00Z"),
      video("sample", "2026-12-02T10:00:00Z", true),
      shot("shot-sample", "2026-12-02T11:00:00Z", null),
      shot("shot", "2026-12-01T10:00:00Z", "/m/a.png"),
      video("new", "2026-12-02T09:00:00Z"),
    ];
    expect(recentProjects(list).map((p) => p.id)).toEqual(["new", "shot", "old"]);
    expect(recentProjects(list, 1).map((p) => p.id)).toEqual(["new"]);
    expect(recentProjects([])).toEqual([]);
  });
});

describe("recent captures with bad clocks", () => {
  test("unparseable dates sink, future dates count as now", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    const list = [
      video("broken", "not a date"),
      video("future", "2026-12-02T12:05:00Z"),
      video("earlier", "2026-12-02T11:00:00Z"),
    ];
    expect(recentProjects(list, 5, now).map((p) => p.id)).toEqual(["future", "earlier", "broken"]);
  });
});
