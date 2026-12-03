import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchCameras } from "../../lib/bridge";
import type { CameraInventory } from "../../lib/types";
import { errorText } from "../../lib/dom";

interface LiveCameraDeps {
  webcamVideoRef: RefObject<HTMLVideoElement | null>;
  onConnected: () => void;
  onDisconnected: () => void;
  onError: (message: string) => void;
}

function cameraConstraints(deviceId: string): MediaTrackConstraints {
  const size = { width: { ideal: 640 }, height: { ideal: 640 } };
  return deviceId ? { ...size, deviceId: { exact: deviceId } } : { ...size, facingMode: "user" };
}

export function useLiveCamera({
  webcamVideoRef,
  onConnected,
  onDisconnected,
  onError,
}: LiveCameraDeps) {
  const [active, setActive] = useState(false);
  const [inventory, setInventory] = useState<CameraInventory | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef(0);

  const refreshDevices = useCallback(() => {
    navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((list) => setDevices(list.filter((d) => d.kind === "videoinput")))
      .catch(() => undefined);
  }, []);

  const stopStream = useCallback(() => {
    for (const t of streamRef.current?.getTracks() ?? []) t.stop();
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let alive = true;
    void fetchCameras().then((inv) => {
      if (alive) setInventory(inv);
    });
    refreshDevices();
    return () => {
      alive = false;
    };
  }, [refreshDevices]);

  useEffect(
    () => () => {
      sessionRef.current += 1;
      stopStream();
    },
    [stopStream],
  );

  const connect = useCallback(
    async (id: string) => {
      sessionRef.current += 1;
      const session = sessionRef.current;
      try {
        stopStream();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: cameraConstraints(id),
          audio: false,
        });
        if (session !== sessionRef.current) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        const wv = webcamVideoRef.current;
        if (wv) {
          wv.srcObject = stream;
          await wv.play().catch(() => undefined);
        }
        if (session !== sessionRef.current) return;
        setActive(true);
        onConnected();
        refreshDevices();
      } catch (err) {
        if (session !== sessionRef.current) return;
        onError(errorText(err, "Couldn’t open the camera. Check that no other app is using it."));
      }
    },
    [onConnected, onError, refreshDevices, stopStream, webcamVideoRef],
  );

  const disconnect = useCallback(() => {
    sessionRef.current += 1;
    stopStream();
    if (webcamVideoRef.current) webcamVideoRef.current.srcObject = null;
    setActive(false);
    onDisconnected();
  }, [onDisconnected, stopStream, webcamVideoRef]);

  const toggle = useCallback(() => {
    if (active) disconnect();
    else void connect(deviceId);
  }, [active, connect, deviceId, disconnect]);

  const selectDevice = useCallback(
    (id: string) => {
      setDeviceId(id);
      if (active) void connect(id);
    },
    [active, connect],
  );

  return useMemo(
    () => ({ active, inventory, devices, deviceId, toggle, selectDevice }),
    [active, inventory, devices, deviceId, toggle, selectDevice],
  );
}

export type LiveCamera = ReturnType<typeof useLiveCamera>;
