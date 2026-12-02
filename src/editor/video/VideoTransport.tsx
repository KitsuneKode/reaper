import { Maximize2, Pause, PictureInPicture2, Play, Volume1, Volume2, VolumeX } from "lucide-react";
import type { CSSProperties } from "react";
import { formatTimecode } from "../../lib/spring";
import type { VideoProject } from "../../lib/types";
import { nextSpeed } from "./timeline";
import type { VideoPlayer } from "./useVideoPlayer";

function VolumeGlyph({ muted, volume }: { muted: boolean; volume: number }) {
  if (muted || volume === 0) return <VolumeX strokeWidth={1.75} />;
  return volume < 0.5 ? <Volume1 strokeWidth={1.75} /> : <Volume2 strokeWidth={1.75} />;
}

function VolumeSlider({ player, className }: { player: VideoPlayer; className: string }) {
  const level = player.muted ? 0 : player.volume;
  return (
    <input
      type="range"
      className={className}
      aria-label="Volume"
      min={0}
      max={1}
      step={0.01}
      value={level}
      onChange={(e) => player.setVolumeBoth(Number(e.target.value))}
      style={{ "--fill": `${level * 100}%` } as CSSProperties}
    />
  );
}

interface VideoTransportProps {
  player: VideoPlayer;
  project: VideoProject;
  initialPlayhead: number;
  onSpeedChange: (speed: number) => void;
}

export function VideoTransport({
  player,
  project,
  initialPlayhead,
  onSpeedChange,
}: VideoTransportProps) {
  const { playing, holdFast, muted } = player;
  const speed = project.trim.speed;
  const upcoming = nextSpeed(speed);
  return (
    <div className="ve-transport">
      <div className="ve-transport-time">
        <span className="mono tnum">
          <span ref={player.timecodeElRef} className="ink-1">
            {formatTimecode(initialPlayhead)}
          </span>
          <span className="ink-3"> / {formatTimecode(project.duration_ms)}</span>
        </span>
        <span ref={player.chapterElRef} className="ve-transport-chapter" />
      </div>
      <div className="ve-transport-c">
        <button
          type="button"
          className="ve-play pressable"
          aria-label={playing ? "Pause" : "Play"}
          title={playing ? "Pause (Space)" : "Play (Space)"}
          onClick={player.togglePlay}
        >
          {playing ? (
            <Pause strokeWidth={2} fill="currentColor" />
          ) : (
            <Play strokeWidth={2} fill="currentColor" />
          )}
        </button>
      </div>
      <div className="ve-transport-ctrls">
        <button
          type="button"
          className={`ve-chip is-button mono tnum pressable ${holdFast ? "is-hot" : ""}`}
          title="Playback speed · hold Space for 2×"
          aria-label={`Playback speed ${speed}×, switch to ${upcoming}×`}
          onClick={() => onSpeedChange(upcoming)}
        >
          {holdFast ? "2×" : `${speed}×`}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm pressable"
          aria-label={muted ? "Unmute" : "Mute"}
          title="Mute (M)"
          onClick={player.toggleMute}
        >
          <VolumeGlyph muted={muted} volume={player.volume} />
        </button>
        <VolumeSlider player={player} className="range ve-volume" />
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm pressable ve-hide-sm"
          aria-label="Picture in picture"
          title="Picture in picture (Shift+I)"
          onClick={() => void player.togglePip()}
        >
          <PictureInPicture2 strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon btn-sm pressable"
          aria-label="Fullscreen"
          title="Fullscreen (F)"
          onClick={player.toggleFullscreen}
        >
          <Maximize2 strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
