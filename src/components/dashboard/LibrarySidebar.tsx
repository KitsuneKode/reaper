import { Film, FolderOpen, Image, Moon, Settings2, Sun } from "lucide-react";
import { useMemo } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { useRevealInFiles } from "../../hooks/useRevealInFiles";
import { folderRevealTarget, LIBRARY_FOLDERS } from "../../lib/files";
import { BrandMark } from "../Brand";
import { recentProjects } from "./model";
import type { DashboardProps, Space } from "./types";

const SPACES: { value: Space; label: string; Icon: typeof Film }[] = [
  { value: "video", label: "Recordings", Icon: Film },
  { value: "screenshot", label: "Screenshots", Icon: Image },
];

interface LibrarySidebarProps extends DashboardProps {
  space: Space;
  onSpaceChange: (space: Space) => void;
  counts: Record<Space, number>;
  onOpenSettings: () => void;
}

export function LibrarySidebar(props: LibrarySidebarProps) {
  const { space, counts, theme, onThemeChange, capabilities } = props;
  const dark = theme === "dark";
  const recent = useMemo(() => recentProjects(props.projects), [props.projects]);
  const folder = LIBRARY_FOLDERS[space];
  const target = capabilities.bridge_connected
    ? folderRevealTarget(space, props.projects, props.lastExportPath)
    : null;
  const { revealTarget, revealing } = useRevealInFiles((text) =>
    props.onToast(text, { error: true }),
  );
  const ready = capabilities.bridge_connected;

  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip={ready ? "Reaper · engine ready" : "Reaper · engine starting"}
            >
              <BrandMark size={24} />
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate font-medium">Reaper</span>
                <span className="truncate text-2xs text-ink-3">
                  {ready ? "Engine ready" : "Engine starting"}
                </span>
              </span>
              <span className="lib-engine ml-auto" data-ok={ready ? "true" : "false"} />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup data-tour="library">
          <SidebarGroupLabel>Library</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {SPACES.map(({ value, label, Icon }) => (
                <SidebarMenuItem key={value}>
                  <SidebarMenuButton
                    isActive={space === value}
                    tooltip={`${label} · ${counts[value]}`}
                    onClick={() => props.onSpaceChange(value)}
                  >
                    <Icon strokeWidth={1.75} />
                    <span>{label}</span>
                  </SidebarMenuButton>
                  <SidebarMenuBadge>
                    <span className="tnum">{counts[value]}</span>
                  </SidebarMenuBadge>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {recent.length > 0 && (
          <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel>Recent</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {recent.map((p) => (
                  <SidebarMenuItem key={p.id}>
                    <SidebarMenuButton size="sm" onClick={() => props.onOpenProject(p.id)}>
                      {p.kind === "video" ? (
                        <Film strokeWidth={1.75} />
                      ) : (
                        <Image strokeWidth={1.75} />
                      )}
                      <span>{p.title || "Untitled"}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={target ? `Reveal ${folder.path}` : folder.path}
              disabled={!target || revealing}
              onClick={() => {
                if (target) void revealTarget(target);
              }}
            >
              <FolderOpen strokeWidth={1.75} />
              <span className="mono truncate">{folder.path}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={dark ? "Light appearance" : "Dark appearance"}
              aria-label={dark ? "Use light appearance" : "Use dark appearance"}
              onClick={() => onThemeChange(dark ? "light" : "dark")}
            >
              {dark ? <Sun strokeWidth={1.75} /> : <Moon strokeWidth={1.75} />}
              <span>{dark ? "Light appearance" : "Dark appearance"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Settings"
              aria-haspopup="dialog"
              onClick={props.onOpenSettings}
            >
              <Settings2 strokeWidth={1.75} />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
