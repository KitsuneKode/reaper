import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { shortcutMayAct } from "../lib/keyScope";
import { readRawPref, writeRawPref } from "../lib/prefs";
import { isSearchShortcut } from "../lib/shortcuts";
import { matchesQuery } from "../lib/shotActions";
import type { ScreenshotProject, VideoProject } from "../lib/types";
import { LibraryContent } from "./dashboard/LibraryContent";
import { LibraryHeader } from "./dashboard/LibraryHeader";
import { LibrarySidebar } from "./dashboard/LibrarySidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { SettingsSheet } from "./dashboard/SettingsSheet";
import type { DashboardProps, Space } from "./dashboard/types";

export type { DashboardProps } from "./dashboard/types";

const SPACE_KEY = "reaper:space";
const isSpace = (v: unknown): v is Space => v === "video" || v === "screenshot";

function useSearchShortcut(searchRef: RefObject<HTMLInputElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isSearchShortcut(e, false) || !shortcutMayAct(e)) return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchRef, enabled]);
}

function useLibraryLists(projects: DashboardProps["projects"], query: string) {
  return useMemo(() => {
    const recordings = projects.filter((p): p is VideoProject => p.kind === "video");
    const shots = projects.filter((p): p is ScreenshotProject => p.kind === "screenshot");
    return {
      totals: { video: recordings.length, screenshot: shots.length },
      recordings: recordings.filter((p) => matchesQuery(p, query)),
      shots: shots.filter((p) => matchesQuery(p, query)),
    };
  }, [projects, query]);
}

export function Dashboard(props: DashboardProps) {
  const [space, setSpace] = useState<Space>(() => readRawPref(SPACE_KEY, isSpace, "video"));
  const [query, setQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const lists = useLibraryLists(props.projects, query);
  const clearQuery = useCallback(() => setQuery(""), []);

  useEffect(() => writeRawPref(SPACE_KEY, space), [space]);
  useSearchShortcut(searchRef, !settingsOpen);

  return (
    <SidebarProvider className="lib">
      <LibrarySidebar
        {...props}
        space={space}
        onSpaceChange={setSpace}
        counts={lists.totals}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <SidebarInset className="lib-inset">
        <LibraryHeader
          {...props}
          space={space}
          query={query}
          onQueryChange={setQuery}
          searchRef={searchRef}
        />
        <LibraryContent
          {...props}
          space={space}
          query={query}
          onClearQuery={clearQuery}
          recordings={lists.recordings}
          shots={lists.shots}
          totals={lists.totals}
        />
      </SidebarInset>
      <SettingsSheet {...props} open={settingsOpen} onOpenChange={setSettingsOpen} />
    </SidebarProvider>
  );
}
