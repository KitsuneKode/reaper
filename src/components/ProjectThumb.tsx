import { memo, useEffect, useRef } from "react";
import { renderShotComposite } from "../editor/annotations";
import { drawVideoComposite, onBackdropImageReady, outputGeometry } from "../editor/composite";
import { mediaUrl } from "../lib/bridge";
import { backdropCss } from "../lib/presets";
import type { ReaperProject } from "../lib/types";

const THUMB_W = 560;
const POSTER_MS = 6400;

function CanvasThumb({ project, scrub }: { project: ReaperProject; scrub: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const at = project.kind === "video" && scrub !== null ? scrub * project.duration_ms : POSTER_MS;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const draw = () => {
      if (project.kind === "video") {
        const geo = outputGeometry(project);
        c.width = THUMB_W;
        c.height = Math.round((THUMB_W * geo.outH) / geo.outW);
        drawVideoComposite(c, project, at);
      } else {
        renderShotComposite(c, project, null, THUMB_W);
      }
    };
    draw();
    if ("fonts" in document) void document.fonts.ready.then(draw);
    return project.kind === "video" && project.backdrop.kind === "image"
      ? onBackdropImageReady(draw)
      : undefined;
  }, [project, at]);
  return <canvas ref={ref} className="block h-full w-full object-cover" />;
}

export const ProjectThumb = memo(function ProjectThumb({
  project,
  scrub = null,
}: {
  project: ReaperProject;
  scrub?: number | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const sample = project.kind === "video" ? project.demo_mode : !project.image_path;
  const durationMs = project.kind === "video" ? project.duration_ms : 0;

  useEffect(() => {
    const v = videoRef.current;
    if (!v || scrub === null) return;
    const t = Math.max(0, Math.min(durationMs / 1000 - 0.05, (scrub * durationMs) / 1000));
    if (v.readyState >= 1 && Number.isFinite(t)) v.currentTime = t;
  }, [scrub, durationMs]);

  if (sample) {
    return (
      <div className="absolute inset-0" style={{ background: backdropCss(project.backdrop) }}>
        <CanvasThumb project={project} scrub={scrub} />
      </div>
    );
  }
  const src =
    project.kind === "video"
      ? mediaUrl(project.proxy_path || project.video_path)
      : mediaUrl(project.image_path);
  const padPct = Math.min(14, (project.frame.padding / Math.max(1, project.width)) * 100 * 1.2);
  return (
    <div
      className="absolute inset-0 flex items-center justify-center"
      style={{ background: backdropCss(project.backdrop), padding: `${Math.max(5, padPct)}%` }}
    >
      {src &&
        (project.kind === "video" ? (
          <video
            ref={videoRef}
            src={`${src}#t=0.5`}
            width={project.width}
            height={project.height}
            muted
            preload={scrub === null ? "metadata" : "auto"}
            playsInline
            className="thumb-media"
          />
        ) : (
          <img
            src={src}
            alt=""
            width={project.width}
            height={project.height}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="thumb-media"
          />
        ))}
    </div>
  );
});
