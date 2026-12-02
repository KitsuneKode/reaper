import {
  DEFAULT_MONITOR_TRANSITION_MS,
  hasMonitorTransitions,
  sortedSwitches,
} from "../../lib/monitorTransition";
import {
  type AudioMixConfig,
  DEFAULT_AUDIO_MIX,
  DEFAULT_WEBCAM,
  type TransitionStyle,
  type VideoProject,
  type WebcamConfig,
} from "../../lib/types";
import { outputGeometry } from "../composite";

export function deriveVideoView(project: VideoProject) {
  const multiMonitor = hasMonitorTransitions(project);
  const webcam: WebcamConfig = project.webcam ?? DEFAULT_WEBCAM;
  const audioMix: AudioMixConfig = project.audio_mix ?? DEFAULT_AUDIO_MIX;
  const transition: TransitionStyle = project.transition ?? "cut";
  return {
    webcam,
    audioMix,
    transition,
    geo: outputGeometry(project),
    totalDur: Math.max(1, project.duration_ms),
    multiMonitor,
    monitorTracks: multiMonitor ? (project.monitor_tracks ?? []) : [],
    monitorSwitches: multiMonitor ? sortedSwitches(project) : [],
    monitorTransitionMs: project.monitor_transition_ms ?? DEFAULT_MONITOR_TRANSITION_MS,
  };
}

export type VideoView = ReturnType<typeof deriveVideoView>;
