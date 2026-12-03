import {
  Circle,
  EyeOff,
  Focus,
  Hash,
  Highlighter,
  MousePointer2,
  MoveUpRight,
  Pen,
  Square,
  Type,
} from "lucide-react";
import type { AnnotationTool } from "../../lib/types";
import type { RedactStyle } from "../annotations";

export const TOOLS: {
  id: AnnotationTool;
  label: string;
  key: string;
  Icon: typeof MousePointer2;
}[] = [
  { id: "select", label: "Select", key: "V", Icon: MousePointer2 },
  { id: "arrow", label: "Arrow", key: "A", Icon: MoveUpRight },
  { id: "rect", label: "Rectangle", key: "R", Icon: Square },
  { id: "ellipse", label: "Ellipse", key: "O", Icon: Circle },
  { id: "pen", label: "Pen", key: "P", Icon: Pen },
  { id: "highlight", label: "Highlight", key: "H", Icon: Highlighter },
  { id: "spotlight", label: "Spotlight", key: "L", Icon: Focus },
  { id: "blur", label: "Redact", key: "B", Icon: EyeOff },
  { id: "text", label: "Text", key: "T", Icon: Type },
  { id: "step", label: "Step", key: "N", Icon: Hash },
];

export const COLORS = [
  { value: "#F5A524", label: "Amber" },
  { value: "#FF453A", label: "Red" },
  { value: "#7FBF7A", label: "Green" },
  { value: "#9D8CF0", label: "Iris" },
  { value: "#0A0A0A", label: "Black" },
  { value: "#FFFFFF", label: "White" },
];

export const DEFAULT_COLOR = "#F5A524";

export const STROKES = [
  { value: 3, label: "Thin" },
  { value: 4, label: "Regular" },
  { value: 6, label: "Bold" },
];

export const REDACT_OPTIONS: { value: RedactStyle; label: string }[] = [
  { value: "pixelate", label: "Pixelate" },
  { value: "blur", label: "Blur" },
  { value: "solid", label: "Solid" },
];

export const SHOT_SHORTCUTS: [string, string[]][] = [
  ["Tools", TOOLS.map((t) => t.key)],
  ["Delete mark", ["⌫"]],
  ["Undo", ["Ctrl", "Z"]],
  ["Copy & close", ["Enter"]],
  ["Deselect", ["Esc"]],
];

export const newAnnotationId = () =>
  `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export function toolForKey(key: string): AnnotationTool | null {
  const upper = key.toUpperCase();
  return TOOLS.find((t) => t.key === upper)?.id ?? null;
}
