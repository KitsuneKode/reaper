import { useState } from "react";
import { motion } from "motion/react";
import {
  Sparkles,
  Film,
  Image as ImageIcon,
  Layers,
  History,
  Settings,
  Sun,
  Moon,
  Search,
  Trash2,
  ArrowUpRight,
  Cpu,
  Plus,
} from "lucide-react";
import type {
  AccentId,
  CaptureCapabilities,
  ReaperProject,
  ThemeMode,
} from "../lib/types";
import { ACCENTS, backdropCss } from "../lib/presets";
import { formatTimecode } from "../lib/spring";

type SidebarSection = "all" | "video" | "screenshot" | "replay" | "settings";

interface DashboardProps {
  projects: ReaperProject[];
  capabilities: CaptureCapabilities;
  theme: ThemeMode;
  accent: AccentId;
  onThemeChange: (t: ThemeMode) => void;
  onAccentChange: (a: AccentId) => void;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onQuickScreenshot: () => void;
  onQuickRecord: () => void;
}

const NAV_ITEMS: { id: SidebarSection; label: string; Icon: typeof Layers }[] = [
  { id: "all", label: "All Captures", Icon: Layers },
  { id: "video", label: "Launch Videos", Icon: Film },
  { id: "screenshot", label: "Screenshots", Icon: ImageIcon },
  { id: "replay", label: "Instant Replay", Icon: History },
  { id: "settings", label: "Studio Taste", Icon: Settings },
];

export function Dashboard({
  projects,
  capabilities,
  theme,
  accent,
  onThemeChange,
  onAccentChange,
  onOpenProject,
  onDeleteProject,
  onQuickScreenshot,
  onQuickRecord,
}: DashboardProps) {
  const [section, setSection] = useState<SidebarSection>("all");
  const [query, setQuery] = useState("");
  const [replaySeconds, setReplaySeconds] = useState(60);
  const [replayRunning, setReplayRunning] = useState(false);

  const filtered = projects.filter((p) => {
    if (section === "video" && p.kind !== "video") return false;
    if (section === "screenshot" && p.kind !== "screenshot") return false;
    if (query.trim() && !p.title.toLowerCase().includes(query.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div className="concentric-shell flex h-full w-full gap-1.5 overflow-hidden">
      <aside className="concentric-card flex w-56 shrink-0 flex-col justify-between p-3">
        <div className="space-y-4">
          <div className="flex items-center justify-between px-1.5 pt-0.5">
            <div className="flex items-center gap-2">
              <div
                className="flex h-7 w-7 items-center justify-center rounded-[10px]"
                style={{
                  background: "var(--accent)",
                  color: "var(--accent-fg)",
                  boxShadow: "0 6px 16px -4px var(--accent-ring)",
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <div>
                <div className="text-sm font-semibold tracking-tight leading-none">Reaper</div>
                <div className="text-[10px] font-medium mt-0.5" style={{ color: "var(--text-muted)" }}>
                  v0.0.1-alpha
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}
              title="Switch dark / light studio"
              className="flex h-7 w-7 items-center justify-center rounded-[9px] cursor-pointer transition-colors"
              style={{ background: "var(--bg-well)", color: "var(--text-secondary)" }}
            >
              {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  className="relative flex w-full items-center gap-2.5 rounded-[11px] px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer"
                  style={{
                    color: active ? "var(--text-primary)" : "var(--text-secondary)",
                    background: active ? "var(--bg-well)" : "transparent",
                  }}
                >
                  <Icon
                    className="h-3.5 w-3.5"
                    style={{ color: active ? "var(--accent)" : "var(--text-muted)" }}
                  />
                  <span>{label}</span>
                  {id === "all" && (
                    <span
                      className="ml-auto rounded-full px-1.5 py-0.5 text-[10px] tabular-nums"
                      style={{ background: "var(--bg-card)", color: "var(--text-muted)" }}
                    >
                      {projects.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5">
          <div className="concentric-well p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
              <span>Accent</span>
              <span className="capitalize" style={{ color: "var(--text-muted)" }}>{accent}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onAccentChange(a.id)}
                  title={a.label}
                  className="h-5 w-5 rounded-full cursor-pointer transition-transform hover:scale-110"
                  style={{
                    background: a.swatch,
                    boxShadow: accent === a.id ? `0 0 0 2px var(--bg-well), 0 0 0 4px ${a.swatch}` : "none",
                  }}
                />
              ))}
            </div>
          </div>

          <div className="concentric-well p-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
              <Cpu className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
              <span>Hyprland · Hardware</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {capabilities.has_nvenc && (
                <span className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                  NVENC
                </span>
              )}
              {capabilities.has_av1 && (
                <span className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: "var(--bg-card)", color: "var(--text-secondary)" }}>
                  AV1 10-bit
                </span>
              )}
              <span className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: "var(--bg-card)", color: "var(--text-secondary)" }}>
                {capabilities.monitors.length || 1} display{capabilities.monitors.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>
        </div>
      </aside>

      <main className="concentric-card flex flex-1 flex-col overflow-hidden">
        <header
          className="flex items-center justify-between gap-3 px-5 py-3.5"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div>
            <h1 className="text-base font-semibold tracking-tight">
              {NAV_ITEMS.find((n) => n.id === section)?.label}
            </h1>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Non-destructive captures, auto-zoom launch videos, and instant vector annotations
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div
              className="flex items-center gap-2 rounded-[11px] px-2.5 py-1.5 text-xs"
              style={{ background: "var(--bg-well)", border: "1px solid var(--border-subtle)" }}
            >
              <Search className="h-3.5 w-3.5" style={{ color: "var(--text-muted)" }} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search captures..."
                className="w-36 bg-transparent outline-none placeholder:opacity-50"
              />
            </div>
            <button
              type="button"
              onClick={onQuickScreenshot}
              className="flex items-center gap-1.5 rounded-[11px] px-3 py-1.5 text-xs font-medium cursor-pointer transition-opacity hover:opacity-90"
              style={{ background: "var(--bg-well)", border: "1px solid var(--border-subtle)" }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Screenshot</span>
            </button>
            <button
              type="button"
              onClick={onQuickRecord}
              className="flex items-center gap-1.5 rounded-[11px] px-3 py-1.5 text-xs font-semibold cursor-pointer transition-opacity hover:opacity-90"
              style={{
                background: "var(--accent)",
                color: "var(--accent-fg)",
                boxShadow: "0 8px 20px -6px var(--accent-ring)",
              }}
            >
              <Film className="h-3.5 w-3.5" />
              <span>Record Demo</span>
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-5 pb-24">
          {section === "replay" ? (
            <div className="concentric-well p-5 max-w-xl space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">RAM Instant Replay Buffer</h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                    Continuously buffers your screen in RAM with zero SSD wear. Save the last 15s–180s with one hotkey.
                  </p>
                </div>
                <span
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{
                    background: replayRunning ? "rgba(16,185,129,0.16)" : "var(--bg-card)",
                    color: replayRunning ? "#10b981" : "var(--text-muted)",
                  }}
                >
                  {replayRunning ? `Buffering ${replaySeconds}s` : "Standby"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {[30, 60, 120, 180].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setReplaySeconds(s)}
                    className="rounded-[10px] px-3 py-1.5 text-xs font-medium cursor-pointer"
                    style={{
                      background: replaySeconds === s ? "var(--accent)" : "var(--bg-card)",
                      color: replaySeconds === s ? "var(--accent-fg)" : "var(--text-secondary)",
                    }}
                  >
                    {s}s
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setReplayRunning((r) => !r)}
                  className="ml-auto rounded-[10px] px-4 py-1.5 text-xs font-semibold cursor-pointer"
                  style={{
                    background: replayRunning ? "#ef4444" : "var(--text-primary)",
                    color: replayRunning ? "#ffffff" : "var(--bg-card)",
                  }}
                >
                  {replayRunning ? "Stop Buffer" : "Start Buffer"}
                </button>
              </div>
            </div>
          ) : section === "settings" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl">
              <div className="concentric-well p-4 space-y-3">
                <h3 className="text-sm font-semibold">Concentric Geometry</h3>
                <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  Every surface follows strict concentric nesting (<code className="font-mono">R_outer = R_inner + padding</code>): 24px outer shell → 18px studio cards → 12px inner wells → 10px controls.
                </p>
              </div>
              <div className="concentric-well p-4 space-y-3">
                <h3 className="text-sm font-semibold">Native Hyprland Engine</h3>
                <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  Hardware capture via <code className="font-mono">gpu-screen-recorder</code> (NVENC AV1/HEVC 10-bit), instant region/window snap via <code className="font-mono">grim</code> + <code className="font-mono">hyprctl</code>, and clipboard copy via <code className="font-mono">wl-copy</code>.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filtered.map((proj) => (
                <motion.div
                  key={proj.id}
                  layout
                  whileHover={{ y: -2 }}
                  transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  className="concentric-well group flex flex-col overflow-hidden p-2 cursor-pointer"
                  onClick={() => onOpenProject(proj.id)}
                >
                  <div
                    className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-[10px] p-4"
                    style={{ background: backdropCss(proj.backdrop) }}
                  >
                    <div
                      className="h-full w-full overflow-hidden border border-white/15 bg-slate-950/90 shadow-2xl flex flex-col"
                      style={{ borderRadius: Math.min(12, proj.frame.radius * 0.6) }}
                    >
                      <div className="flex items-center gap-1 px-2.5 py-1.5 border-b border-white/10">
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-400/90" />
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400/90" />
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/90" />
                        <span className="ml-auto text-[9px] text-white/40 font-mono">
                          {proj.width}×{proj.height}
                        </span>
                      </div>
                      <div className="flex-1 p-3 flex flex-col justify-between">
                        <div className="flex items-center gap-2">
                          <div className="h-2.5 w-16 rounded-full bg-white/20" />
                          <div className="h-2.5 w-8 rounded-full" style={{ background: "var(--accent)" }} />
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <div className="h-8 rounded-md bg-white/8" />
                          <div className="h-8 rounded-md bg-white/12" />
                          <div className="h-8 rounded-md bg-white/8" />
                        </div>
                      </div>
                    </div>

                    <span className="absolute top-2.5 left-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
                      {proj.kind === "video"
                        ? `${formatTimecode(proj.duration_ms)} · ${proj.zooms.length} zooms`
                        : `${proj.annotations.length} annotations`}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-1.5 pt-2.5 pb-1">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">{proj.title}</div>
                      <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {proj.kind === "video" ? "Launch Video Project" : "Editable Screenshot"}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteProject(proj.id);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-[9px] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer hover:bg-red-500/15 hover:text-red-400"
                        title="Delete capture"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-[9px]"
                        style={{ background: "var(--bg-card)", color: "var(--accent)" }}
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
