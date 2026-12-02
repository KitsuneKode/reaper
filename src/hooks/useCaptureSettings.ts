import { useCallback, useEffect, useState } from "react";
import { fetchWindows } from "../lib/bridge";
import type { CaptureMode, CaptureSource, HyprWindow } from "../lib/types";

export function useCaptureSettings(enabled: boolean) {
  const [mode, setMode] = useState<CaptureMode>("video");
  const [source, setSource] = useState<CaptureSource>("screen");
  const [selectedWindow, setSelectedWindow] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [webcamEnabled, setWebcamEnabled] = useState(false);
  const [autoZoom, setAutoZoom] = useState(true);
  const [windows, setWindows] = useState<HyprWindow[]>([]);

  const refreshWindows = useCallback(() => {
    void fetchWindows().then((list) => {
      setWindows(list);
      setSelectedWindow((cur) => (cur && list.some((w) => w.address === cur) ? cur : null));
    });
  }, []);

  useEffect(() => {
    if (enabled) refreshWindows();
  }, [enabled, refreshWindows]);

  const changeSource = useCallback(
    (next: CaptureSource) => {
      setSource(next);
      if (next === "window") refreshWindows();
    },
    [refreshWindows],
  );

  return {
    mode,
    setMode,
    source,
    setSource,
    changeSource,
    selectedWindow,
    setSelectedWindow,
    micEnabled,
    webcamEnabled,
    autoZoom,
    windows,
    toggleMic: useCallback(() => setMicEnabled((v) => !v), []),
    toggleWebcam: useCallback(() => setWebcamEnabled((v) => !v), []),
    toggleAutoZoom: useCallback(() => setAutoZoom((v) => !v), []),
  };
}

export type CaptureSettings = ReturnType<typeof useCaptureSettings>;
