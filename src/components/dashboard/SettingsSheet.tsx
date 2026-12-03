import { Moon, Sun, SunMoon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { folderRevealTarget } from "../../lib/files";
import type { ThemePref } from "../../lib/types";
import { type ChoiceOption, SegmentedControl } from "../fields";
import { FolderHint } from "./LibraryParts";
import { capabilityRows, engineSummary } from "./model";
import type { DashboardProps, Space } from "./types";

type SettingsSheetProps = DashboardProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const THEME_OPTIONS: ChoiceOption<ThemePref>[] = [
  {
    value: "auto",
    label: (
      <>
        <SunMoon strokeWidth={1.75} />
        Auto
      </>
    ),
  },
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
  ["Command palette", ["Ctrl", "K"]],
  ["Search", ["/"]],
  ["Play / pause", ["Space"]],
  ["Play at 2×", ["Hold Space"]],
  ["Step one frame", ["←", "→"]],
  ["Skip one second", ["Shift", "←"]],
  ["Shuttle back / pause / forward", ["J", "K", "L"]],
  ["Zoom the timeline", ["Ctrl", "Scroll"]],
  ["Add zoom", ["Z"]],
  ["Cut at playhead", ["S"]],
  ["Set in / out", ["I", "O"]],
  ["Undo", ["Ctrl", "Z"]],
];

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

function AppearanceSection({ themePref, onThemePrefChange }: DashboardProps) {
  return (
    <SheetSection title="Appearance">
      <div className="row">
        <span>Theme</span>
        <SegmentedControl
          label="Theme"
          value={themePref}
          onChange={onThemePrefChange}
          options={THEME_OPTIONS}
        />
      </div>
    </SheetSection>
  );
}

function EngineSection({ capabilities, checkingEngine, onRetryEngine }: DashboardProps) {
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
        <div className="row">
          <span className="sheet-note">
            Engine offline. Recording and export need it; samples still open.
          </span>
          <Button variant="secondary" size="sm" disabled={checkingEngine} onClick={onRetryEngine}>
            {checkingEngine ? "Checking…" : "Check again"}
          </Button>
        </div>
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
  const { open, onOpenChange, onOpenSampleVideo, onOpenSampleScreenshot } = props;
  const openSample = (fn: () => void) => () => {
    onOpenChange(false);
    fn();
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Settings</SheetTitle>
        </SheetHeader>
        <Separator />
        <div className="sheet-body scroll-y">
          <AppearanceSection {...props} />
          <EngineSection {...props} />
          <FoldersSection {...props} />
          <SheetSection title="Samples">
            <div className="row">
              <span>Try the editors</span>
              <span className="flex gap-1.5">
                <Button variant="secondary" size="sm" onClick={openSample(onOpenSampleVideo)}>
                  Recording
                </Button>
                <Button variant="secondary" size="sm" onClick={openSample(onOpenSampleScreenshot)}>
                  Screenshot
                </Button>
              </span>
            </div>
          </SheetSection>
          <SheetSection title="Shortcuts">
            {SHORTCUTS.map(([label, keys]) => (
              <div key={label} className="row">
                <span>{label}</span>
                <KbdGroup>
                  {keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </KbdGroup>
              </div>
            ))}
          </SheetSection>
          <p className="sheet-foot mono tnum">Reaper {__APP_VERSION__}</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
