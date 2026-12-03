import { Search, X } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { JobsButton } from "../ExportJobs";
import { CaptureControls } from "./CaptureControls";
import type { DashboardProps, Space } from "./types";

interface LibraryHeaderProps extends DashboardProps {
  space: Space;
  query: string;
  onQueryChange: (q: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}

function LibrarySearch({
  space,
  query,
  onQueryChange,
  searchRef,
}: Pick<LibraryHeaderProps, "space" | "query" | "onQueryChange" | "searchRef">) {
  const video = space === "video";
  return (
    <label className="lib-search" data-tour="search">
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
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Clear search"
          onClick={() => {
            onQueryChange("");
            searchRef.current?.focus();
          }}
        >
          <X strokeWidth={1.75} />
        </Button>
      ) : (
        <Kbd aria-hidden="true">/</Kbd>
      )}
    </label>
  );
}

export function LibraryHeader(props: LibraryHeaderProps) {
  const { space } = props;
  const title = space === "video" ? "Recordings" : "Screenshots";
  return (
    <header className="lib-header">
      <div className="lib-title">
        <SidebarTrigger aria-label="Toggle sidebar" />
        <h1 className="lib-title-text">{title}</h1>
      </div>
      <div className="lib-actions">
        <LibrarySearch {...props} />
        <JobsButton />
        <Separator orientation="vertical" className="lib-sep" />
        <CaptureControls {...props} />
      </div>
    </header>
  );
}
