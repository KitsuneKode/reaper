import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inspectorShownAtStart } from "../editor/video/useInspectorLayout";
import type { ReaperProject } from "../lib/types";
import { BrandMark } from "./Brand";

/**
 * What an editor looks like while its code loads: the same header, stage, inspector and
 * timeline boxes in the same places, as still wells, so nothing moves when it arrives.
 * Back works already.
 */
export function EditorSkeleton({
  project,
  onBack,
}: {
  project: ReaperProject;
  onBack: () => void;
}) {
  const title = project.title || "Untitled";
  const back = (
    <Button variant="ghost" size="icon" aria-label="Back to library" onClick={onBack}>
      <ArrowLeft strokeWidth={1.75} />
    </Button>
  );
  if (project.kind === "screenshot") {
    return (
      <div
        className="shell editor-skeleton flex h-full w-full flex-col gap-2.5 overflow-hidden"
        aria-busy="true"
      >
        <header className="flex h-11 shrink-0 items-center gap-1.5 pl-1 pr-1 md:gap-2">
          {back}
          <span className="truncate text-sm font-medium">{title}</span>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 lg:flex-row">
          <div className="card stage h-59 shrink-0 sm:h-78 lg:h-auto lg:min-w-0 lg:flex-1" />
          <div className="card min-h-0 w-full flex-1 lg:w-70 lg:flex-none lg:shrink-0" />
        </div>
      </div>
    );
  }
  return (
    <div
      className="ve editor-skeleton"
      data-inspector={inspectorShownAtStart() ? "open" : "closed"}
      aria-busy="true"
    >
      <header className="ve-header">
        <div className="ve-header-l">
          {back}
          <BrandMark size={22} />
          <span className="ve-crumb ve-hide-sm">Recordings</span>
          <span className="ve-crumb-sep ve-hide-sm" aria-hidden="true">
            /
          </span>
          <span className="ve-title block truncate leading-7.5">{title}</span>
        </div>
      </header>
      <div className="ve-body">
        <section className="ve-player" aria-label="Player">
          <div className="ve-stage" />
        </section>
        <div className="ve-inspector" />
        <div className="ve-timeline" />
      </div>
    </div>
  );
}
