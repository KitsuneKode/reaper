import type { LibrarySpace } from "../../lib/files";
import type {
  AccentId,
  CaptureCapabilities,
  CaptureSource,
  HyprWindow,
  ReaperProject,
  RecordingStatus,
  ThemeMode,
} from "../../lib/types";

export type Space = LibrarySpace;

export type ToastFn = (text: string, opts?: { error?: boolean }) => void;

export interface DashboardProps {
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
  lastExportPath: string | null;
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
  onToast: ToastFn;
  onQuickScreenshot: () => void;
  onQuickRecord: () => void;
  onTogglePause: () => void;
  onStartReplay: (seconds: number) => void;
  onSaveReplay: () => void;
  onStopReplay: () => void;
  onOpenSampleVideo: () => void;
  onOpenSampleScreenshot: () => void;
}
