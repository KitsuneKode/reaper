import { describe, expect, test } from "bun:test";
import {
  formatFrameTimecode,
  isPreviewQuality,
  nextQuality,
  previewCanvasWidth,
} from "../src/editor/video/previewSettings";
import { videoSources } from "../src/editor/video/media";
import type { VideoProject } from "../src/lib/types";

describe("preview quality", () => {
  test("cycles Auto, Half, Full and rejects anything else", () => {
    expect(nextQuality("auto")).toBe("half");
    expect(nextQuality("half")).toBe("full");
    expect(nextQuality("full")).toBe("auto");
    expect(isPreviewQuality("full")).toBe(true);
    expect(isPreviewQuality("ultra")).toBe(false);
  });

  test("Half draws half the pixels per side; nothing draws above the output size", () => {
    expect(previewCanvasWidth(800, 2, 1920, "auto")).toBe(1600);
    expect(previewCanvasWidth(800, 2, 1920, "full")).toBe(1600);
    expect(previewCanvasWidth(800, 2, 1920, "half")).toBe(800);
    expect(previewCanvasWidth(800, 4, 1920, "auto")).toBe(1920);
    expect(previewCanvasWidth(800, 0, 1920, "auto")).toBe(800);
  });

  test("Full plays the original; Auto and Half play the proxy and the packed camera preview", () => {
    const p = {
      id: "t",
      demo_mode: false,
      video_path: "/m/take.mp4",
      proxy_path: "/m/take.proxy.mp4",
      webcam_path: "/m/take.cam.mp4",
      preview_video: { path: "/m/take.preview.mp4" },
      preview_audio_path: null,
    } as unknown as VideoProject;
    const auto = videoSources(p, 0, "auto");
    expect(auto.playbackSrc).toContain("take.preview.mp4");
    expect(auto.webcamFileSrc).toBeNull();
    const full = videoSources(p, 0, "full");
    expect(full.playbackSrc).toContain("take.mp4");
    expect(full.playbackSrc).not.toContain("proxy");
    expect(full.webcamFileSrc).toContain("take.cam.mp4");
  });
});

describe("frame timecode", () => {
  test("counts frames within the second", () => {
    expect(formatFrameTimecode(0, 60)).toBe("00:00:00");
    expect(formatFrameTimecode(61_500, 60)).toBe("01:01:30");
    expect(formatFrameTimecode(1000 / 30, 30)).toBe("00:00:01");
    expect(formatFrameTimecode(999, 30)).toBe("00:00:29");
    expect(formatFrameTimecode(5000, 0)).toBe("00:05:00");
  });
});
