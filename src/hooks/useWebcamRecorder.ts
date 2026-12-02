import { useCallback, useEffect, useRef } from "react";

const MIN_BLOB_BYTES = 64;

function stopTracks(stream: MediaStream | null) {
  for (const t of stream?.getTracks() ?? []) t.stop();
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.addEventListener(
      "loadend",
      () => resolve(typeof reader.result === "string" ? reader.result : null),
      { once: true },
    );
    reader.addEventListener("error", () => resolve(null), { once: true });
    reader.readAsDataURL(blob);
  });
}

function pickMimeType(): string | undefined {
  const candidates = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function")
    return "video/webm";
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

export function useWebcamRecorder(onUnavailable: () => void) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const sessionRef = useRef(0);

  const start = useCallback(async () => {
    sessionRef.current += 1;
    const session = sessionRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 640 }, facingMode: "user" },
        audio: false,
      });
      if (session !== sessionRef.current) {
        stopTracks(stream);
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = pickMimeType();
      const mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.start(250);
      recorderRef.current = mr;
    } catch {
      stopTracks(streamRef.current);
      streamRef.current = null;
      recorderRef.current = null;
      onUnavailable();
    }
  }, [onUnavailable]);

  const stop = useCallback(async (): Promise<string | null> => {
    sessionRef.current += 1;
    const mr = recorderRef.current;
    const stream = streamRef.current;
    recorderRef.current = null;
    streamRef.current = null;
    if (!mr || mr.state === "inactive") {
      stopTracks(stream);
      return null;
    }
    const stopped = new Promise<void>((resolve) => {
      mr.addEventListener("stop", () => resolve(), { once: true });
    });
    mr.stop();
    await stopped;
    stopTracks(stream);
    const blob = new Blob(chunksRef.current, { type: "video/webm" });
    chunksRef.current = [];
    return blob.size < MIN_BLOB_BYTES ? null : blobToDataUrl(blob);
  }, []);

  useEffect(
    () => () => {
      sessionRef.current += 1;
      stopTracks(streamRef.current);
    },
    [],
  );

  return { start, stop };
}
