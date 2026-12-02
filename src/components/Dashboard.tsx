import {
  AppWindow,
  Camera,
  ChevronDown,
  Copy,
  Mic,
  Monitor,
  Moon,
  Pause,
  Play,
  ScanText,
  Search,
  Settings2,
  Sparkles,
  SquareDashed,
  SquarePen,
  Sun,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { type DragEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { shotGeometry } from "../editor/annotations";
import { mediaUrl, ocrImageRemote } from "../lib/bridge";
import { ACCENTS, isSampleProject } from "../lib/presets";
import { copyScreenshot, matchesQuery, shotFilePath } from "../lib/shotActions";
import { formatDuration, formatPillTimer } from "../lib/spring";
import type {
  AccentId,
  CaptureCapabilities,
  CaptureSource,
  HyprWindow,
  ReaperProject,
  RecordingStatus,
  ScreenshotProject,
  ThemeMode,
  VideoProject,
} from "../lib/types";
import { BrandMark } from "./Brand";
import { ProjectThumb } from "./ProjectThumb";
import { Segmented, Spinner, Switch } from "./ui";

type Space = "video" | "screenshot";

interface DashboardProps {
  projects: ReaperProject[];
  capabilities: CaptureCapabilities;
  status: RecordingStatus;
  busy: boolean;
  windows: HyprWindow[];
  source: CaptureSource;
  selectedWindow: string | null;
  micEnabled: boolean;
  webcamEnabled: boolean;
  autoZoom: boolean;
  theme: ThemeMode;
  accent: AccentId;
  onThemeChange: (t: ThemeMode) => void;
  onAccentChange: (a: AccentId) => void;
  onSourceChange: (s: CaptureSource) => void;
  onSelectWindow: (addr: string | null) => void;
  onToggleMic: () => void;
  onToggleWebcam: () => void;
  onToggleAutoZoom: () => void;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onUpdateProject: (p: ReaperProject) => void;
  onExportProject: (id: string) => void;
  onToast: (text: string, opts?: { error?: boolean }) => void;
  onQuickScreenshot: () => void;
  onQuickRecord: () => void;
  onTogglePause: () => void;
  onStartReplay: (seconds: number) => void;
  onSaveReplay: () => void;
  onStopReplay: () => void;
  onOpenSampleVideo: () => void;
  onOpenSampleScreenshot: () => void;
}

const SPACE_KEY = "reaper:space";
const SPACE_PATH: Record<Space, string> = {
  video: "~/Videos/Reaper",
  screenshot: "~/Pictures/Screenshots",
};

function readSpace(): Space {
  try {
    return window.localStorage.getItem(SPACE_KEY) === "screenshot" ? "screenshot" : "video";
  } catch {
    return "video";
  }
}

function relativeTime(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const diff = Math.max(0, Date.now() - t);
  const min = Math.round(diff / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} h ago`;
  const d = Math.round(hr / 24);
  if (d < 7) return `${d} d ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  );
}

export function Dashboard(props: DashboardProps) {
  const { projects, capabilities, status, busy, theme, onThemeChange } = props;
  const [space, setSpace] = useState<Space>(readSpace);
  const [query, setQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SPACE_KEY, space);
    } catch {
      return;
    }
  }, [space]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((k === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !isTyping(e.target))) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const recordings = useMemo(
    () => projects.filter((p): p is VideoProject => p.kind === "video"),
    [projects],
  );
  const shots = useMemo(
    () => projects.filter((p): p is ScreenshotProject => p.kind === "screenshot"),
    [projects],
  );
  const visibleRecordings = useMemo(
    () => recordings.filter((p) => matchesQuery(p, query)),
    [recordings, query],
  );
  const visibleShots = useMemo(() => shots.filter((p) => matchesQuery(p, query)), [shots, query]);
  const scoped = space === "video" ? visibleRecordings : visibleShots;
  const total = space === "video" ? recordings.length : shots.length;

  return (
    <div className="lib">
      <header className="lib-header">
        <div className="lib-brand">
          <BrandMark size={24} />
          <span className="lib-word">Reaper</span>
          <span
            className="lib-engine"
            data-ok={capabilities.bridge_connected ? "true" : "false"}
            title={
              capabilities.bridge_connected ? "Engine ready" : "Engine offline — run reaper bridge"
            }
          >
            <span className="sr-only">
              {capabilities.bridge_connected ? "Engine ready" : "Engine offline"}
            </span>
          </span>
        </div>

        <nav className="lib-spaces" aria-label="Library">
          <Segmented<Space>
            label="Library space"
            value={space}
            onChange={setSpace}
            options={[
              {
                value: "video",
                label: (
                  <>
                    Recordings<span className="lib-count tnum">{recordings.length}</span>
                  </>
                ),
              },
              {
                value: "screenshot",
                label: (
                  <>
                    Screenshots<span className="lib-count tnum">{shots.length}</span>
                  </>
                ),
              },
            ]}
          />
          <span className="lib-path mono" title={`Saved to ${SPACE_PATH[space]}`}>
            {SPACE_PATH[space]}
          </span>
        </nav>

        <div className="lib-actions">
          <label className="lib-search">
            <Search strokeWidth={1.75} aria-hidden="true" />
            <span className="sr-only">
              Search {space === "video" ? "recordings" : "screenshots and their text"}
            </span>
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder={space === "video" ? "Search recordings" : "Search titles and text"}
              spellCheck={false}
            />
            {query ? (
              <button
                type="button"
                className="lib-search-clear"
                aria-label="Clear search"
                onClick={() => setQuery("")}
              >
                <X strokeWidth={2} />
              </button>
            ) : (
              <span className="kbd lib-search-kbd" aria-hidden="true">
                /
              </span>
            )}
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable lib-hide-sm"
            aria-label={theme === "dark" ? "Use light appearance" : "Use dark appearance"}
            title={theme === "dark" ? "Light appearance" : "Dark appearance"}
            onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <Sun strokeWidth={1.75} /> : <Moon strokeWidth={1.75} />}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable"
            aria-label="Settings"
            title="Settings"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 strokeWidth={1.75} />
          </button>
          <span className="lib-sep" aria-hidden="true" />
          <CaptureControls {...props} space={space} />
        </div>
      </header>

      <main className="lib-main scroll-y">
        {status.replay_active && (
          <ReplayStrip onSave={props.onSaveReplay} onStop={props.onStopReplay} />
        )}
        {scoped.length === 0 ? (
          query.trim() ? (
            <Empty
              title="No matches"
              body={
                space === "screenshot"
                  ? `No screenshot title or recognised text contains “${query.trim()}”.`
                  : `No recording is called “${query.trim()}”.`
              }
              actions={
                <button
                  type="button"
                  className="btn btn-secondary pressable"
                  onClick={() => setQuery("")}
                >
                  Clear search
                </button>
              }
            />
          ) : (
            <Empty
              title={space === "video" ? "No recordings yet" : "No screenshots yet"}
              body={
                space === "video"
                  ? "Record from the header or the desktop pill. Each take lands here, ready to edit."
                  : "Capture from the header or the desktop pill. Click a shot to copy it."
              }
              actions={
                <>
                  <button
                    type="button"
                    className="btn btn-primary pressable"
                    disabled={busy || (space === "screenshot" && status.recording)}
                    onClick={space === "video" ? props.onQuickRecord : props.onQuickScreenshot}
                  >
                    {space === "video" ? (
                      <span className="rec-dot" />
                    ) : (
                      <Camera strokeWidth={1.75} />
                    )}
                    {space === "video" ? "Record" : "Capture"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary pressable"
                    onClick={
                      space === "video" ? props.onOpenSampleVideo : props.onOpenSampleScreenshot
                    }
                  >
                    Open a sample
                  </button>
                </>
              }
            />
          )
        ) : space === "video" ? (
          <>
            <SpaceHeading count={scoped.length} total={total} noun="recording" />
            <ul className="rec-grid">
              {visibleRecordings.map((p) => (
                <RecordingCard
                  key={p.id}
                  project={p}
                  onOpen={() => props.onOpenProject(p.id)}
                  onExport={() => props.onExportProject(p.id)}
                  onDelete={() => props.onDeleteProject(p.id)}
                />
              ))}
            </ul>
          </>
        ) : (
          <>
            <SpaceHeading
              count={scoped.length}
              total={total}
              noun="screenshot"
              hint="Click to copy · double-click to edit · drag out to share"
            />
            <ul className="shot-sheet">
              {visibleShots.map((p) => (
                <ShotCard
                  key={p.id}
                  project={p}
                  onOpen={() => props.onOpenProject(p.id)}
                  onDelete={() => props.onDeleteProject(p.id)}
                  onUpdate={props.onUpdateProject}
                  onToast={props.onToast}
                />
              ))}
            </ul>
          </>
        )}
      </main>

      <AnimatePresence>
        {settingsOpen && <SettingsSheet {...props} onClose={() => setSettingsOpen(false)} />}
      </AnimatePresence>
    </div>
  );
}

function SpaceHeading({
  count,
  total,
  noun,
  hint,
}: {
  count: number;
  total: number;
  noun: string;
  hint?: string;
}) {
  return (
    <div className="space-heading">
      <span className="tnum">
        {count === total
          ? `${total} ${noun}${total === 1 ? "" : "s"}`
          : `${count} of ${total} ${noun}s`}
      </span>
      {hint && <span className="space-hint">{hint}</span>}
    </div>
  );
}

function CaptureControls(props: DashboardProps & { space: Space }) {
  const { status, busy, space, onQuickRecord, onQuickScreenshot, onTogglePause } = props;
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  if (status.recording) {
    return (
      <div className="capture">
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable"
          aria-label={status.paused ? "Resume recording" : "Pause recording"}
          title={status.paused ? "Resume" : "Pause"}
          onClick={onTogglePause}
        >
          {status.paused ? <Play strokeWidth={1.75} /> : <Pause strokeWidth={1.75} />}
        </button>
        <button
          type="button"
          className="btn btn-recording pressable"
          disabled={busy}
          onClick={onQuickRecord}
        >
          {busy ? <Spinner /> : <span className="stop-glyph" />}
          <span>Stop</span>
          <span className="mono tnum">{formatPillTimer(status.elapsed_ms)}</span>
        </button>
      </div>
    );
  }

  const primaryIsRecord = space === "video";
  return (
    <div ref={wrapRef} className="capture">
      <button
        type="button"
        className="btn btn-ghost btn-icon pressable"
        disabled={busy}
        aria-label={primaryIsRecord ? "Take a screenshot" : "Start recording"}
        title={primaryIsRecord ? "Screenshot" : "Record"}
        onClick={primaryIsRecord ? onQuickScreenshot : onQuickRecord}
      >
        {primaryIsRecord ? <Camera strokeWidth={1.75} /> : <Video strokeWidth={1.75} />}
      </button>
      <div className="capture-split">
        <button
          type="button"
          className="btn btn-primary pressable capture-main"
          disabled={busy}
          onClick={primaryIsRecord ? onQuickRecord : onQuickScreenshot}
        >
          {busy ? (
            <Spinner />
          ) : primaryIsRecord ? (
            <span className="rec-dot" />
          ) : (
            <Camera strokeWidth={1.9} />
          )}
          {primaryIsRecord ? "Record" : "Capture"}
        </button>
        <button
          type="button"
          className="btn btn-primary pressable capture-more"
          aria-label="Capture options"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <ChevronDown strokeWidth={2} />
        </button>
      </div>
      <AnimatePresence>
        {menuOpen && (
          <m.div
            className="capture-menu"
            role="dialog"
            aria-label="Capture options"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.12 } }}
            transition={{ type: "spring", stiffness: 560, damping: 40 }}
          >
            <CaptureMenu {...props} />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const REPLAY_OPTIONS = [
  { value: 30, label: "30s" },
  { value: 60, label: "1m" },
  { value: 120, label: "2m" },
  { value: 180, label: "3m" },
];

function CaptureMenu(props: DashboardProps) {
  const { source, windows, selectedWindow, micEnabled, webcamEnabled, autoZoom, status, busy } =
    props;
  const [seconds, setSeconds] = useState(60);
  return (
    <>
      <div className="menu-group">
        <span className="menu-label">Source</span>
        <Segmented<CaptureSource>
          label="Capture source"
          full
          value={source}
          onChange={props.onSourceChange}
          options={[
            {
              value: "screen",
              label: (
                <>
                  <Monitor strokeWidth={1.75} />
                  Screen
                </>
              ),
            },
            {
              value: "window",
              label: (
                <>
                  <AppWindow strokeWidth={1.75} />
                  Window
                </>
              ),
            },
            {
              value: "region",
              label: (
                <>
                  <SquareDashed strokeWidth={1.75} />
                  Region
                </>
              ),
            },
          ]}
        />
        {source === "window" && (
          <>
            <label className="sr-only" htmlFor="capture-window">
              Window to capture
            </label>
            <select
              id="capture-window"
              className="select w-full"
              value={selectedWindow || ""}
              onChange={(e) => props.onSelectWindow(e.target.value || null)}
            >
              <option value="">Active window</option>
              {windows.map((w) => (
                <option key={w.address} value={w.address}>
                  {w.class} — {w.title.slice(0, 48)}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <div className="menu-group">
        <MenuSwitch
          icon={<Mic strokeWidth={1.75} />}
          label="Microphone"
          checked={micEnabled}
          onChange={props.onToggleMic}
        />
        <MenuSwitch
          icon={<Video strokeWidth={1.75} />}
          label="Camera"
          checked={webcamEnabled}
          onChange={props.onToggleWebcam}
        />
        <MenuSwitch
          icon={<Sparkles strokeWidth={1.75} />}
          label="Auto-zoom on clicks"
          checked={autoZoom}
          onChange={props.onToggleAutoZoom}
        />
      </div>
      <div className="menu-group">
        <span className="menu-label">Replay buffer</span>
        {status.replay_active ? (
          <div className="menu-row">
            <span className="menu-live">Buffering</span>
            <span className="flex gap-1.5">
              <button
                type="button"
                className="btn btn-ghost btn-sm pressable"
                onClick={props.onStopReplay}
              >
                Stop
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm pressable"
                onClick={props.onSaveReplay}
              >
                Save clip
              </button>
            </span>
          </div>
        ) : (
          <div className="menu-row">
            <Segmented
              label="Buffer length"
              size="sm"
              value={seconds}
              options={REPLAY_OPTIONS}
              onChange={setSeconds}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm pressable"
              disabled={busy || status.recording}
              onClick={() => props.onStartReplay(seconds)}
            >
              Start
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function MenuSwitch({
  icon,
  label,
  checked,
  onChange,
}: {
  icon: ReactNode;
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="menu-row">
      <span className="menu-row-label">
        {icon}
        {label}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function ReplayStrip({ onSave, onStop }: { onSave: () => void; onStop: () => void }) {
  return (
    <div className="replay-strip" role="status">
      <span className="replay-dot" aria-hidden="true" />
      <span className="flex-1">Replay buffer is recording the last few minutes.</span>
      <button type="button" className="btn btn-ghost btn-sm pressable" onClick={onStop}>
        Stop
      </button>
      <button type="button" className="btn btn-secondary btn-sm pressable" onClick={onSave}>
        Save clip
      </button>
    </div>
  );
}

function RecordingCard({
  project,
  onOpen,
  onExport,
  onDelete,
}: {
  project: VideoProject;
  onOpen: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const [scrub, setScrub] = useState<number | null>(null);
  const rafRef = useRef(0);
  const nextRef = useRef<number | null>(null);
  const sample = isSampleProject(project);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const onMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    nextRef.current = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      setScrub(nextRef.current);
    });
  };

  const meta = [relativeTime(project.created_at)];
  if (project.zooms.length)
    meta.push(`${project.zooms.length} zoom${project.zooms.length === 1 ? "" : "s"}`);
  if (sample) meta.unshift("Sample");

  return (
    <li className="rec-card">
      <button
        type="button"
        className="rec-poster"
        aria-label={`Open ${project.title || "recording"}`}
        onClick={onOpen}
        onPointerMove={onMove}
        onPointerLeave={() => setScrub(null)}
      >
        <ProjectThumb project={project} scrub={scrub} />
        <span className="poster-pill tnum">{formatDuration(project.duration_ms)}</span>
        <span className="poster-pill is-right mono tnum">
          {project.width}×{project.height}
        </span>
        <span
          className="poster-scrub"
          style={{ transform: `scaleX(${scrub ?? 0})`, opacity: scrub === null ? 0 : 1 }}
          aria-hidden="true"
        />
      </button>
      <div className="card-meta">
        <button type="button" className="card-title" onClick={onOpen}>
          {project.title || "Untitled"}
        </button>
        <span className="card-sub tnum">{meta.join(" · ")}</span>
      </div>
      <div className="card-actions">
        <IconAction label="Open in editor" onClick={onOpen}>
          <SquarePen strokeWidth={1.75} />
        </IconAction>
        <IconAction label="Export" onClick={onExport} disabled={sample}>
          <Upload strokeWidth={1.75} />
        </IconAction>
        <IconAction label="Delete" danger onClick={onDelete}>
          <Trash2 strokeWidth={1.75} />
        </IconAction>
      </div>
    </li>
  );
}

function ShotCard({
  project,
  onOpen,
  onDelete,
  onUpdate,
  onToast,
}: {
  project: ScreenshotProject;
  onOpen: () => void;
  onDelete: () => void;
  onUpdate: (p: ReaperProject) => void;
  onToast: (text: string, opts?: { error?: boolean }) => void;
}) {
  const [busy, setBusy] = useState<"copy" | "ocr" | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  const geo = shotGeometry(project);
  const sample = isSampleProject(project);

  useEffect(
    () => () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  const copy = async () => {
    if (busy) return;
    setBusy("copy");
    try {
      const res = await copyScreenshot(project);
      if (!res.copied) throw new Error("Clipboard unavailable");
      setCopied(true);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1400);
      onToast("Copied to clipboard");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Couldn’t copy", { error: true });
    } finally {
      setBusy(null);
    }
  };

  const ocr = async () => {
    if (busy) return;
    if (!project.image_path) {
      onToast("Text recognition runs on captured screenshots", { error: true });
      return;
    }
    setBusy("ocr");
    try {
      const res = await ocrImageRemote(project.image_path, true);
      if (!res.text) {
        onToast("No text found in this shot");
        return;
      }
      if (res.text !== project.ocr_text) onUpdate({ ...project, ocr_text: res.text });
      onToast(`Copied ${res.text.length.toLocaleString()} characters of text`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Text recognition failed", { error: true });
    } finally {
      setBusy(null);
    }
  };

  const filePath = shotFilePath(project);
  const onDragStart = (e: DragEvent<HTMLButtonElement>) => {
    if (!filePath) {
      e.preventDefault();
      return;
    }
    const fileUrl = `file://${filePath.split("/").map(encodeURIComponent).join("/")}`;
    const name = filePath.split("/").pop() ?? "screenshot.png";
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("text/uri-list", fileUrl);
    e.dataTransfer.setData("text/plain", filePath);
    const http = mediaUrl(filePath);
    if (http)
      e.dataTransfer.setData(
        "DownloadURL",
        `image/png:${name}:${new URL(http, window.location.href).href}`,
      );
  };

  return (
    <li className="shot-card">
      <button
        type="button"
        className="shot-frame"
        style={{ aspectRatio: `${geo.outW} / ${geo.outH}` }}
        aria-label={`Copy ${project.title || "screenshot"} to the clipboard`}
        title="Click to copy · double-click to edit"
        draggable={Boolean(filePath)}
        onDragStart={onDragStart}
        onClick={() => void copy()}
        onDoubleClick={onOpen}
      >
        <ProjectThumb project={project} />
        <AnimatePresence>
          {(copied || busy) && (
            <m.span
              className="shot-flash"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.16 } }}
              transition={{ type: "spring", stiffness: 600, damping: 40 }}
            >
              {busy ? <Spinner /> : <Copy strokeWidth={2} />}
              {busy === "ocr" ? "Reading text" : busy ? "Copying" : "Copied"}
            </m.span>
          )}
        </AnimatePresence>
      </button>
      <div className="card-meta">
        <button type="button" className="card-title" onClick={onOpen}>
          {project.title || "Untitled"}
        </button>
        <span className="card-sub tnum">
          {sample ? "Sample · " : ""}
          <span className="mono">
            {project.width}×{project.height}
          </span>
          {" · "}
          {relativeTime(project.created_at)}
          {project.ocr_text ? " · text" : ""}
        </span>
      </div>
      <div className="card-actions">
        <IconAction label="Open in editor" onClick={onOpen}>
          <SquarePen strokeWidth={1.75} />
        </IconAction>
        <IconAction label="Copy" onClick={() => void copy()}>
          <Copy strokeWidth={1.75} />
        </IconAction>
        <IconAction label="Copy text (OCR)" onClick={() => void ocr()} disabled={sample}>
          <ScanText strokeWidth={1.75} />
        </IconAction>
        <IconAction label="Delete" danger onClick={onDelete}>
          <Trash2 strokeWidth={1.75} />
        </IconAction>
      </div>
    </li>
  );
}

function IconAction({
  label,
  onClick,
  children,
  danger,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`card-action pressable ${danger ? "is-danger" : ""}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Empty({ title, body, actions }: { title: string; body: string; actions: ReactNode }) {
  return (
    <div className="lib-empty">
      <BrandMark size={40} />
      <p className="lib-empty-title">{title}</p>
      <p className="lib-empty-body">{body}</p>
      <div className="lib-empty-actions">{actions}</div>
    </div>
  );
}

function SettingsSheet({
  theme,
  accent,
  capabilities,
  onThemeChange,
  onAccentChange,
  onOpenSampleVideo,
  onOpenSampleScreenshot,
  onClose,
}: DashboardProps & { onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  const caps: [string, boolean][] = [
    ["Screen capture", capabilities.has_grim && capabilities.has_slurp],
    ["Recorder", capabilities.has_gsr],
    ["Encoder", capabilities.has_ffmpeg],
    ["Hardware encode (NVENC)", capabilities.has_nvenc],
    ["AV1", capabilities.has_av1],
    ["Clipboard", capabilities.has_wl_copy],
  ];

  return (
    <>
      <m.div
        className="sheet-scrim"
        role="presentation"
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onClose}
      />
      <m.div
        ref={panelRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        tabIndex={-1}
        initial={{ x: 24, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: 24, opacity: 0, transition: { duration: 0.16 } }}
        transition={{ type: "spring", stiffness: 480, damping: 42 }}
      >
        <div className="sheet-head">
          <span className="sheet-title">Settings</span>
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X strokeWidth={1.75} />
          </button>
        </div>
        <div className="sheet-body scroll-y">
          <SheetSection title="Appearance">
            <div className="row">
              <span>Theme</span>
              <Segmented
                label="Theme"
                value={theme}
                onChange={onThemeChange}
                options={[
                  {
                    value: "dark",
                    label: (
                      <>
                        <Moon strokeWidth={1.75} />
                        Dark
                      </>
                    ),
                  },
                  {
                    value: "light",
                    label: (
                      <>
                        <Sun strokeWidth={1.75} />
                        Light
                      </>
                    ),
                  },
                ]}
              />
            </div>
            <div className="row">
              <span>Accent</span>
              <div className="flex items-center gap-2.5" role="radiogroup" aria-label="Accent">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={accent === a.id}
                    aria-label={a.label}
                    title={a.label}
                    className="dot-swatch"
                    style={{ background: a.swatch }}
                    onClick={() => onAccentChange(a.id)}
                  />
                ))}
              </div>
            </div>
          </SheetSection>
          <SheetSection
            title="Engine"
            aside={
              <span className="row-value">
                {capabilities.bridge_connected
                  ? `${capabilities.monitors.length || 1} display${capabilities.monitors.length === 1 ? "" : "s"}`
                  : "Not running"}
              </span>
            }
          >
            {capabilities.bridge_connected ? (
              caps.map(([label, ok]) => (
                <div key={label} className="row">
                  <span>{label}</span>
                  <span className="row-value" data-ok={ok ? "true" : "false"}>
                    {ok ? "Available" : "Missing"}
                  </span>
                </div>
              ))
            ) : (
              <p className="sheet-note">
                Start it with <code className="mono">reaper bridge</code>, then reopen this window.
              </p>
            )}
          </SheetSection>
          <SheetSection title="Samples">
            <div className="row">
              <span>Try the editors</span>
              <span className="flex gap-1.5">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm pressable"
                  onClick={onOpenSampleVideo}
                >
                  Recording
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm pressable"
                  onClick={onOpenSampleScreenshot}
                >
                  Screenshot
                </button>
              </span>
            </div>
          </SheetSection>
          <SheetSection title="Shortcuts">
            {(
              [
                ["Search", ["/"]],
                ["Play / pause", ["Space"]],
                ["Play at 2×", ["Hold Space"]],
                ["Skip 5 seconds", ["←", "→"]],
                ["Add zoom", ["Z"]],
                ["Cut at playhead", ["S"]],
                ["Set in / out", ["I", "O"]],
                ["Undo", ["Ctrl", "Z"]],
              ] as [string, string[]][]
            ).map(([label, keys]) => (
              <div key={label} className="row">
                <span>{label}</span>
                <span className="flex gap-1">
                  {keys.map((k) => (
                    <kbd key={k} className="kbd">
                      {k}
                    </kbd>
                  ))}
                </span>
              </div>
            ))}
          </SheetSection>
          <p className="sheet-foot mono tnum">Reaper {__APP_VERSION__}</p>
        </div>
      </m.div>
    </>
  );
}

function SheetSection({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sheet-section" aria-label={title}>
      <div className="sheet-section-head">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}
