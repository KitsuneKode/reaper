import { Moon, Sun, X } from "lucide-react";
import { m } from "motion/react";
import { type ReactNode, useEffect, useRef } from "react";
import { folderRevealTarget } from "../../lib/files";
import { ACCENTS } from "../../lib/presets";
import type { ThemeMode } from "../../lib/types";
import { Segmented } from "../ui";
import { FolderHint } from "./LibraryParts";
import { capabilityRows, engineSummary } from "./model";
import type { DashboardProps, Space } from "./types";

type SettingsSheetProps = DashboardProps & { onClose: () => void };

const THEME_OPTIONS: { value: ThemeMode; label: ReactNode }[] = [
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
];

const SHORTCUTS: [string, string[]][] = [
  ["Search", ["/"]],
  ["Play / pause", ["Space"]],
  ["Play at 2×", ["Hold Space"]],
  ["Skip 5 seconds", ["←", "→"]],
  ["Add zoom", ["Z"]],
  ["Cut at playhead", ["S"]],
  ["Set in / out", ["I", "O"]],
  ["Undo", ["Ctrl", "Z"]],
];

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapTab(e: KeyboardEvent, panel: HTMLElement | null) {
  if (e.key !== "Tab" || !panel) return;
  const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = items[0];
  const last = items.at(-1);
  if (!first || !last) return;
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === panel)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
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

function AppearanceSection({ theme, accent, onThemeChange, onAccentChange }: DashboardProps) {
  return (
    <SheetSection title="Appearance">
      <div className="row">
        <span>Theme</span>
        <Segmented label="Theme" value={theme} onChange={onThemeChange} options={THEME_OPTIONS} />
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
  );
}

function EngineSection({ capabilities }: DashboardProps) {
  return (
    <SheetSection
      title="Engine"
      aside={<span className="row-value">{engineSummary(capabilities)}</span>}
    >
      {capabilities.bridge_connected ? (
        capabilityRows(capabilities).map(([label, ok]) => (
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
  );
}

const FOLDER_ROWS: [Space, string][] = [
  ["video", "Recording exports"],
  ["screenshot", "Screenshots"],
];

function FoldersSection({ capabilities, projects, lastExportPath, onToast }: DashboardProps) {
  return (
    <SheetSection title="Folders">
      {FOLDER_ROWS.map(([space, label]) => (
        <div key={space} className="row">
          <span>{label}</span>
          <FolderHint
            space={space}
            className="row-value"
            target={
              capabilities.bridge_connected
                ? folderRevealTarget(space, projects, lastExportPath)
                : null
            }
            onToast={onToast}
          />
        </div>
      ))}
    </SheetSection>
  );
}

export function SettingsSheet(props: SettingsSheetProps) {
  const { onClose, onOpenSampleVideo, onOpenSampleScreenshot } = props;
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      else trapTab(e, panelRef.current);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, []);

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
          <AppearanceSection {...props} />
          <EngineSection {...props} />
          <FoldersSection {...props} />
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
            {SHORTCUTS.map(([label, keys]) => (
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
