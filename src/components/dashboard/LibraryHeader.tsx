import { Moon, Search, Settings2, Sun, X } from "lucide-react";
import type { RefObject } from "react";
import { folderRevealTarget } from "../../lib/files";
import { BrandMark } from "../Brand";
import { Segmented } from "../ui";
import { CaptureControls } from "./CaptureControls";
import { FolderHint } from "./LibraryParts";
import type { DashboardProps, Space } from "./types";

interface LibraryHeaderProps extends DashboardProps {
  space: Space;
  onSpaceChange: (space: Space) => void;
  counts: Record<Space, number>;
  query: string;
  onQueryChange: (q: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  settingsOpen: boolean;
  onOpenSettings: () => void;
}

function EngineDot({ connected }: { connected: boolean }) {
  return (
    <span
      className="lib-engine"
      data-ok={connected ? "true" : "false"}
      title={connected ? "Engine ready" : "Engine offline — run reaper bridge"}
    >
      <span className="sr-only">{connected ? "Engine ready" : "Engine offline"}</span>
    </span>
  );
}

function SpaceLabel({ label, count }: { label: string; count: number }) {
  return (
    <>
      {label}
      <span className="lib-count tnum">{count}</span>
    </>
  );
}

function LibrarySearch({
  space,
  query,
  onQueryChange,
  searchRef,
}: Pick<LibraryHeaderProps, "space" | "query" | "onQueryChange" | "searchRef">) {
  const video = space === "video";
  return (
    <label className="lib-search">
      <Search strokeWidth={1.75} aria-hidden="true" />
      <span className="sr-only">Search {video ? "recordings" : "screenshots and their text"}</span>
      <input
        ref={searchRef}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          onQueryChange("");
          e.currentTarget.blur();
        }}
        placeholder={video ? "Search recordings" : "Search titles and text"}
        spellCheck={false}
        autoComplete="off"
      />
      {query ? (
        <button
          type="button"
          className="lib-search-clear"
          aria-label="Clear search"
          onClick={() => {
            onQueryChange("");
            searchRef.current?.focus();
          }}
        >
          <X strokeWidth={2} />
        </button>
      ) : (
        <span className="kbd lib-search-kbd" aria-hidden="true">
          /
        </span>
      )}
    </label>
  );
}

export function LibraryHeader(props: LibraryHeaderProps) {
  const { space, counts, theme, onThemeChange, capabilities, settingsOpen } = props;
  const dark = theme === "dark";
  const target = capabilities.bridge_connected
    ? folderRevealTarget(space, props.projects, props.lastExportPath)
    : null;
  return (
    <header className="lib-header">
      <div className="lib-brand">
        <BrandMark size={24} />
        <span className="lib-word">Reaper</span>
        <EngineDot connected={capabilities.bridge_connected} />
      </div>

      <nav className="lib-spaces" aria-label="Library">
        <Segmented<Space>
          label="Library space"
          value={space}
          onChange={props.onSpaceChange}
          options={[
            { value: "video", label: <SpaceLabel label="Recordings" count={counts.video} /> },
            {
              value: "screenshot",
              label: <SpaceLabel label="Screenshots" count={counts.screenshot} />,
            },
          ]}
        />
        <FolderHint space={space} target={target} onToast={props.onToast} />
      </nav>

      <div className="lib-actions">
        <LibrarySearch {...props} />
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable lib-hide-sm"
          aria-label={dark ? "Use light appearance" : "Use dark appearance"}
          title={dark ? "Light appearance" : "Dark appearance"}
          onClick={() => onThemeChange(dark ? "light" : "dark")}
        >
          {dark ? <Sun strokeWidth={1.75} /> : <Moon strokeWidth={1.75} />}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon pressable"
          aria-label="Settings"
          title="Settings"
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
          onClick={props.onOpenSettings}
        >
          <Settings2 strokeWidth={1.75} />
        </button>
        <span className="lib-sep" aria-hidden="true" />
        <CaptureControls {...props} />
      </div>
    </header>
  );
}
