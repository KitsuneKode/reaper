import { Camera } from "lucide-react";
import type { ReactElement } from "react";
import { LIBRARY_FOLDERS } from "../../lib/files";
import type { ScreenshotProject, VideoProject } from "../../lib/types";
import { Empty, ReplayStrip, SpaceHeading } from "./LibraryParts";
import { type LibraryView, libraryView } from "./model";
import { RecordingCard } from "./RecordingCard";
import { ScreenshotCard } from "./ScreenshotCard";
import type { DashboardProps, Space } from "./types";

interface LibraryContentProps extends DashboardProps {
  space: Space;
  query: string;
  onClearQuery: () => void;
  recordings: VideoProject[];
  shots: ScreenshotProject[];
  totals: Record<Space, number>;
}

function NoMatches({ space, query, onClearQuery }: LibraryContentProps) {
  const q = query.trim();
  return (
    <Empty
      title="No matches"
      body={
        space === "screenshot"
          ? `No screenshot title or recognised text contains “${q}”.`
          : `No recording is called “${q}”.`
      }
      actions={
        <button type="button" className="btn btn-secondary pressable" onClick={onClearQuery}>
          Clear search
        </button>
      }
    />
  );
}

function EmptyLibrary(props: LibraryContentProps) {
  const video = props.space === "video";
  const folder = LIBRARY_FOLDERS[props.space].path;
  return (
    <Empty
      title={video ? "No recordings yet" : "No screenshots yet"}
      body={
        video
          ? `Record from the header or the desktop pill. Each take lands here, ready to edit; exports save to ${folder}.`
          : `Capture from the header or the desktop pill. Click a shot to copy it; files save to ${folder}.`
      }
      actions={
        <>
          <button
            type="button"
            className="btn btn-primary pressable"
            disabled={props.busy || (!video && props.status.recording)}
            onClick={video ? props.onQuickRecord : props.onQuickScreenshot}
          >
            {video ? <span className="rec-dot" /> : <Camera strokeWidth={1.75} />}
            {video ? "Record" : "Capture"}
          </button>
          <button
            type="button"
            className="btn btn-secondary pressable"
            onClick={video ? props.onOpenSampleVideo : props.onOpenSampleScreenshot}
          >
            Open a sample
          </button>
        </>
      }
    />
  );
}

function RecordingGrid(props: LibraryContentProps) {
  const canReveal = props.capabilities.bridge_connected;
  return (
    <>
      <SpaceHeading count={props.recordings.length} total={props.totals.video} noun="recording" />
      <ul className="rec-grid">
        {props.recordings.map((p) => (
          <RecordingCard
            key={p.id}
            project={p}
            canReveal={canReveal}
            onOpen={() => props.onOpenProject(p.id)}
            onExport={() => props.onExportProject(p.id)}
            onDelete={() => props.onDeleteProject(p.id)}
            onToast={props.onToast}
          />
        ))}
      </ul>
    </>
  );
}

function ShotSheet(props: LibraryContentProps) {
  const canReveal = props.capabilities.bridge_connected;
  return (
    <>
      <SpaceHeading
        count={props.shots.length}
        total={props.totals.screenshot}
        noun="screenshot"
        hint="Click to copy · double-click to edit · drag out to share"
      />
      <ul className="shot-sheet">
        {props.shots.map((p) => (
          <ScreenshotCard
            key={p.id}
            project={p}
            canReveal={canReveal}
            onOpen={() => props.onOpenProject(p.id)}
            onDelete={() => props.onDeleteProject(p.id)}
            onUpdate={props.onUpdateProject}
            onToast={props.onToast}
          />
        ))}
      </ul>
    </>
  );
}

const VIEWS: Record<Space, Record<LibraryView, (p: LibraryContentProps) => ReactElement>> = {
  video: { grid: RecordingGrid, "no-matches": NoMatches, empty: EmptyLibrary },
  screenshot: { grid: ShotSheet, "no-matches": NoMatches, empty: EmptyLibrary },
};

export function LibraryContent(props: LibraryContentProps) {
  const visible = props.space === "video" ? props.recordings.length : props.shots.length;
  const View = VIEWS[props.space][libraryView(visible, props.query)];
  return (
    <main className="lib-main scroll-y">
      {props.status.replay_active && (
        <ReplayStrip onSave={props.onSaveReplay} onStop={props.onStopReplay} />
      )}
      <View {...props} />
    </main>
  );
}
