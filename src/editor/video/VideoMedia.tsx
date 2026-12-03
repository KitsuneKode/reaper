import { useEffect, useRef, useState } from "react";
import { mediaUrl } from "../../lib/bridge";
import type { MonitorTrack } from "../../lib/types";
import type { VideoSources } from "./media";
import { monitorTrackMs } from "./timeline";
import type { VideoPlayer } from "./useVideoPlayer";

interface VideoMediaProps {
  player: VideoPlayer;
  sources: VideoSources;
  liveCamActive: boolean;
  monitorTracks: MonitorTrack[];
  demo: boolean;
}

function MonitorVideo({ track, player }: { track: MonitorTrack; player: VideoPlayer }) {
  const { monitorVideosRef, playheadRef, playingRef, renderAt } = player;
  const repaintIfPaused = () => {
    if (!playingRef.current) renderAt(playheadRef.current);
  };
  return (
    <video
      ref={(el) => {
        monitorVideosRef.current[track.name] = el;
      }}
      src={mediaUrl(track.proxy_path || track.video_path) ?? undefined}
      crossOrigin="anonymous"
      className="hidden"
      muted
      playsInline
      preload="auto"
      onLoadedData={(e) => {
        e.currentTarget.currentTime = monitorTrackMs(playheadRef.current, track) / 1000;
        repaintIfPaused();
      }}
      onSeeked={repaintIfPaused}
    />
  );
}

/** How close a new source must be to the playhead before it replaces the one on screen. */
const SWAP_SLOP_PLAYING_MS = 60;
const SWAP_SLOP_PAUSED_MS = 4;
/** A playing source is sought this far ahead, so it lands on the playhead as it decodes. */
const SWAP_LEAD_MS = 120;
const SWAP_RESEEK_MS = 250;
/** A source that can't catch up in this long is dropped; the one on screen stays. */
const SWAP_GIVE_UP_MS = 8000;

function playQuietly(el: HTMLMediaElement) {
  void el.play().catch(() => undefined);
}

/**
 * Brings a new source (a proxy that just finished, a packed preview) to the playhead in
 * the background, playing if the preview plays, and reports when it is close enough to
 * take over without a black frame, a jump or a pause.
 */
function useWarmUp(player: VideoPlayer, onReady: (() => void) | undefined) {
  const { playheadRef, playingRef, videoRef } = player;
  const el = useRef<HTMLVideoElement>(null);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);
  const warming = onReady !== undefined;
  useEffect(() => {
    const v = el.current;
    if (!warming || !v) return;
    v.muted = true;
    const started = performance.now();
    let lastSeek = Number.NEGATIVE_INFINITY;
    let frame = 0;
    const check = () => {
      const now = performance.now();
      if (v.error || now - started > SWAP_GIVE_UP_MS) return;
      frame = requestAnimationFrame(check);
      if (v.readyState < 2 || v.seeking) return;
      const playing = playingRef.current;
      const rate = videoRef.current?.playbackRate ?? 1;
      if (Math.abs(v.playbackRate - rate) > 1e-3) v.playbackRate = rate;
      if (playing && v.paused) playQuietly(v);
      if (!playing && !v.paused) v.pause();
      const target = playheadRef.current;
      const drift = v.currentTime * 1000 - target;
      if (Math.abs(drift) <= (playing ? SWAP_SLOP_PLAYING_MS : SWAP_SLOP_PAUSED_MS)) {
        cancelAnimationFrame(frame);
        onReadyRef.current?.();
        return;
      }
      if (now - lastSeek < SWAP_RESEEK_MS) return;
      lastSeek = now;
      v.currentTime = (target + (playing ? SWAP_LEAD_MS * rate : 0)) / 1000;
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [warming, playheadRef, playingRef, videoRef]);
  return el;
}

function MainVideo({
  src,
  player,
  onReady,
  onShown,
}: {
  src: string;
  player: VideoPlayer;
  /** Set while this source warms up behind the one on screen. */
  onReady?: () => void;
  /** Called once this source is the one on screen. */
  onShown?: () => void;
}) {
  const { videoRef, playheadRef, playingRef, renderAt, applyMediaRate, clearBuffering } = player;
  const warming = onReady !== undefined;
  const warmRef = useWarmUp(player, onReady);
  const onShownRef = useRef(onShown);
  useEffect(() => {
    onShownRef.current = onShown;
  }, [onShown]);
  useEffect(() => {
    if (warming) return;
    applyMediaRate();
    renderAt(playheadRef.current);
    onShownRef.current?.();
  }, [warming, applyMediaRate, renderAt, playheadRef]);
  if (warming) {
    return (
      <video
        ref={warmRef}
        src={src}
        crossOrigin="anonymous"
        className="hidden"
        muted
        playsInline
        preload="auto"
      />
    );
  }
  return (
    <video
      ref={videoRef}
      src={src}
      crossOrigin="anonymous"
      className="hidden"
      data-preview="main"
      playsInline
      preload="auto"
      onWaiting={player.markBuffering}
      onPlaying={clearBuffering}
      onPause={clearBuffering}
      onCanPlay={clearBuffering}
      onSeeked={() => {
        clearBuffering();
        if (!playingRef.current) renderAt(playheadRef.current);
      }}
      onLoadedData={(e) => {
        clearBuffering();
        applyMediaRate();
        e.currentTarget.currentTime = playheadRef.current / 1000;
        renderAt(playheadRef.current);
      }}
      onEnded={() => player.setPlayingBoth(false)}
    />
  );
}

/**
 * The preview's main video. When its source changes (a proxy finishes while the take is
 * open), the old source stays on screen until the new one holds the same frame, and
 * playback carries on across the swap.
 */
function MainVideoSwap({ src, player }: { src: string; player: VideoPlayer }) {
  const [shown, setShown] = useState<string | null>(null);
  const current = shown ?? src;
  const sources = src === current ? [current] : [current, src];
  return sources.map((s) =>
    s === current ? (
      <MainVideo key={s} src={s} player={player} onShown={() => setShown(s)} />
    ) : (
      <MainVideo key={s} src={s} player={player} onReady={() => setShown(s)} />
    ),
  );
}

function MixAudio({ src, player }: { src: string; player: VideoPlayer }) {
  const { mixAudioRef, playheadRef, playingRef, applyMediaRate, syncMixAudio } = player;
  return (
    <audio
      ref={mixAudioRef}
      src={src}
      crossOrigin="anonymous"
      className="hidden"
      preload="auto"
      onLoadedData={(e) => {
        applyMediaRate();
        syncMixAudio(playheadRef.current, true);
        if (playingRef.current) void e.currentTarget.play().catch(() => undefined);
      }}
    />
  );
}

export function VideoMedia({
  player,
  sources,
  liveCamActive,
  monitorTracks,
  demo,
}: VideoMediaProps) {
  const webcamSrc = liveCamActive ? undefined : (sources.webcamFileSrc ?? undefined);
  return (
    <>
      {sources.playbackSrc && <MainVideoSwap src={sources.playbackSrc} player={player} />}
      {sources.mixAudioSrc && <MixAudio src={sources.mixAudioSrc} player={player} />}
      <video
        ref={player.webcamVideoRef}
        src={webcamSrc}
        crossOrigin="anonymous"
        className="hidden"
        muted
        playsInline
        preload="auto"
        onLoadedData={player.syncWebcam}
        onSeeked={() => {
          if (!player.playingRef.current) player.renderAt(player.playheadRef.current);
        }}
      />
      <video ref={player.pipVideoRef} className="hidden" muted playsInline />
      {!demo && monitorTracks.map((t) => <MonitorVideo key={t.name} track={t} player={player} />)}
    </>
  );
}
