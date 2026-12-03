import { useCallback, useEffect, useState } from "react";
import { readRawPref, writeRawPref } from "../../lib/prefs";

export interface MicDevice {
  id: string;
  label: string;
}

const MIC_KEY = "reaper:voiceover-mic";
const isString = (v: unknown): v is string => typeof v === "string";

export function micLabel(raw: string, index: number): string {
  const clean = raw.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "").trim();
  return clean || `Microphone ${index + 1}`;
}

async function listMics(): Promise<MicDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default")
    .map((d, i) => ({ id: d.deviceId, label: micLabel(d.label, i) }));
}

export function useMicDevices() {
  const [devices, setDevices] = useState<MicDevice[]>([]);
  const [chosen, setChosen] = useState<string>(() => readRawPref(MIC_KEY, isString, ""));

  const refresh = useCallback(async () => {
    try {
      setDevices(await listMics());
    } catch {
      setDevices([]);
    }
  }, []);

  useEffect(() => {
    const md = navigator.mediaDevices;
    if (!md) return;
    const onChange = () => void refresh();
    md.addEventListener("devicechange", onChange);
    return () => md.removeEventListener("devicechange", onChange);
  }, [refresh]);

  const choose = useCallback((id: string) => {
    setChosen(id);
    writeRawPref(MIC_KEY, id);
  }, []);

  const deviceId = chosen || null;
  return { devices, deviceId, chosen, choose, refresh };
}

export type MicDevices = ReturnType<typeof useMicDevices>;
