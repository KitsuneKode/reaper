import { readRawPref, writeRawPref } from "./prefs";

export type TourName = "library" | "editor";

export interface TourStep {
  target: string | null;
  title: string;
  body: string;
}

const MOD = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "⌘" : "Ctrl";

export const TOURS: Record<TourName, TourStep[]> = {
  library: [
    {
      target: "library",
      title: "Your library",
      body: "Recordings and screenshots live here, and your latest takes sit under Recent.",
    },
    {
      target: "record",
      title: "Record or capture",
      body: "Start here, or press Super Shift K anywhere for the floating pill.",
    },
    {
      target: "search",
      title: "Find anything",
      body: "Search titles and the text inside screenshots. Press / to jump here.",
    },
    {
      target: null,
      title: "Everything else",
      body: `Press ${MOD} K for every action, and ? for every shortcut.`,
    },
  ],
  editor: [
    {
      target: "zooms",
      title: "Zooms",
      body: "Drag a zoom to move it and pull an edge to resize. Z adds one at the playhead.",
    },
    {
      target: "voiceover",
      title: "Voice-over",
      body: "Record narration from the playhead while the take plays. Esc cancels.",
    },
    {
      target: "inspector",
      title: "Look and sound",
      body: "Framing, motion, audio and camera settings for the whole take.",
    },
    {
      target: "export",
      title: "Export",
      body: "Pick a format and export. Your edits are saved as you go.",
    },
  ],
};

const doneKey = (name: TourName) => `reaper:tour:${name}`;
const isDone = (v: unknown): v is "done" | "" => v === "done" || v === "";

export function tourSeen(name: TourName): boolean {
  return readRawPref(doneKey(name), isDone, "") === "done";
}

export function markSeen(name: TourName) {
  writeRawPref(doneKey(name), "done");
}
