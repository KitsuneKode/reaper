import { useState } from "react";
import { defaultFilter } from "cmdk";
import {
  Camera,
  Circle,
  Compass,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Keyboard,
  LayoutGrid,
  Moon,
  Square,
  Sun,
  Upload,
} from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { isSampleProject } from "@/lib/presets";
import type { ExportPreset, ReaperProject, ThemeMode } from "@/lib/types";
import type { LibrarySpace } from "@/lib/files";
import { PROJECT_RESULT_LIMIT, rankProjects } from "@/lib/projectSearch";

const PROJECT_PREFIX = "project:";

const EXPORTS: { preset: ExportPreset; label: string }[] = [
  { preset: "share", label: "Export Share (H.264)" },
  { preset: "sharp", label: "Export Master (HEVC)" },
  { preset: "gif", label: "Export GIF" },
];

export interface CommandActions {
  projects: ReaperProject[];
  activeProject: ReaperProject | null;
  canReveal: boolean;
  theme: ThemeMode;
  busy: boolean;
  recording: boolean;
  onRecord: () => void;
  onScreenshot: () => void;
  onOpenProject: (id: string | null) => void;
  onThemeChange: (theme: ThemeMode) => void;
  onExport: (id: string, preset: ExportPreset) => void;
  onRevealFolder: (space: LibrarySpace) => void;
  onShowShortcuts: () => void;
  onShowTour: () => void;
}

export interface CommandMenuProps extends CommandActions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function CommandMenu({ open, onOpenChange: setOpen, ...props }: CommandMenuProps) {
  const { activeProject, theme, canReveal } = props;
  const [query, setQuery] = useState("");

  const run = (fn: () => void) => () => {
    setQuery("");
    setOpen(false);
    fn();
  };
  const exportable =
    activeProject?.kind === "video" && !isSampleProject(activeProject) ? activeProject : null;
  const typed = query.trim();
  const visibleProjects = typed
    ? rankProjects(props.projects, typed)
    : props.projects.slice(0, PROJECT_RESULT_LIMIT);
  const scores = new Map(visibleProjects.map((p, i) => [`${PROJECT_PREFIX}${p.id}`, 1 - i / 1000]));
  const filter = (value: string, search: string, keywords?: string[]) =>
    value.startsWith(PROJECT_PREFIX)
      ? (scores.get(value) ?? 0)
      : defaultFilter(value, search, keywords);
  const dark = theme === "dark";

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        setOpen(next);
      }}
      className="max-w-lg"
      title="Command menu"
      description="Record, open a project, export, or change the appearance"
    >
      <Command filter={filter}>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Type a command or project name"
        />
        <CommandList>
          <CommandEmpty>Nothing matches that.</CommandEmpty>
          <CommandGroup heading="Record and screenshot">
            <CommandItem disabled={props.busy} onSelect={run(props.onRecord)}>
              {props.recording ? <Square /> : <Circle />}
              {props.recording ? "Stop recording" : "Record"}
            </CommandItem>
            <CommandItem
              disabled={props.busy || props.recording}
              onSelect={run(props.onScreenshot)}
            >
              <Camera />
              Screenshot
            </CommandItem>
          </CommandGroup>
          {exportable && (
            <CommandGroup heading="Export">
              {EXPORTS.map((x) => (
                <CommandItem
                  key={x.preset}
                  onSelect={run(() => props.onExport(exportable.id, x.preset))}
                >
                  <Upload />
                  {x.label}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {visibleProjects.length > 0 && (
            <CommandGroup heading="Open project">
              {visibleProjects.map((p) => (
                <CommandItem
                  key={p.id}
                  value={`${PROJECT_PREFIX}${p.id}`}
                  keywords={[p.title || "Untitled"]}
                  onSelect={run(() => props.onOpenProject(p.id))}
                >
                  {p.kind === "video" ? <Film /> : <ImageIcon />}
                  <span className="truncate">{p.title || "Untitled"}</span>
                  <CommandShortcut>
                    {p.kind === "video" ? "Recording" : "Screenshot"}
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandSeparator />
          <CommandGroup heading="Go to">
            {activeProject && (
              <CommandItem onSelect={run(() => props.onOpenProject(null))}>
                <LayoutGrid />
                Library
              </CommandItem>
            )}
            {canReveal && (
              <CommandItem onSelect={run(() => props.onRevealFolder("video"))}>
                <FolderOpen />
                Reveal recordings folder
              </CommandItem>
            )}
            {canReveal && (
              <CommandItem onSelect={run(() => props.onRevealFolder("screenshot"))}>
                <FolderOpen />
                Reveal screenshots folder
              </CommandItem>
            )}
            <CommandItem onSelect={run(() => props.onThemeChange(dark ? "light" : "dark"))}>
              {dark ? <Sun /> : <Moon />}
              {dark ? "Use light appearance" : "Use dark appearance"}
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Help">
            <CommandItem onSelect={run(props.onShowShortcuts)}>
              <Keyboard />
              Keyboard shortcuts
              <CommandShortcut>?</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={run(props.onShowTour)}>
              <Compass />
              Show the tour
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
