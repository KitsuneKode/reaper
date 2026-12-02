import { Suspense, useState } from "react";
import { FloatingPill } from "./components/FloatingPill";
import { StudioView } from "./components/StudioView";
import { ToastViewport } from "./components/Toast";
import { useAppearance } from "./hooks/useAppearance";
import { useCaptureActions } from "./hooks/useCaptureActions";
import { useCaptureSettings } from "./hooks/useCaptureSettings";
import { useProjectActions } from "./hooks/useProjectActions";
import { useRecordingStatus } from "./hooks/useRecordingStatus";
import { useStudioLibrary } from "./hooks/useStudioLibrary";
import { useToast } from "./hooks/useToast";

function readPillOnly(): boolean {
  return (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("view") === "pill"
  );
}

export function App() {
  const [isPillOnly] = useState(readPillOnly);
  const appearance = useAppearance();
  const { toast, showToast, dismissToast } = useToast();
  const recording = useRecordingStatus();
  const library = useStudioLibrary({
    enabled: !isPillOnly,
    showToast,
    refreshStatus: recording.refresh,
  });
  const actions = useProjectActions({ library, showToast, dismissToast });
  const settings = useCaptureSettings(!isPillOnly);
  const capture = useCaptureActions({
    settings,
    recording,
    onCaptured: actions.addCapture,
    showToast,
  });

  if (isPillOnly) {
    return (
      <div
        className="flex h-full w-full items-center justify-center p-3"
        style={{ background: "transparent" }}
      >
        <FloatingPill
          standalone
          mode={settings.mode}
          source={settings.source}
          micEnabled={settings.micEnabled}
          webcamEnabled={settings.webcamEnabled}
          autoZoom={settings.autoZoom}
          status={recording.status}
          busy={capture.busy}
          onModeChange={settings.setMode}
          onSourceChange={settings.setSource}
          onToggleMic={settings.toggleMic}
          onToggleWebcam={settings.toggleWebcam}
          onToggleAutoZoom={settings.toggleAutoZoom}
          onPrimaryAction={capture.primaryAction}
          onTogglePause={capture.togglePause}
        />
      </div>
    );
  }

  return (
    <div className="app-root">
      <Suspense fallback={<div className="app-loading" aria-busy="true" />}>
        <StudioView
          library={library}
          actions={actions}
          settings={settings}
          capture={capture}
          appearance={appearance}
          status={recording.status}
          showToast={showToast}
        />
      </Suspense>
      <ToastViewport toast={toast} />
    </div>
  );
}
