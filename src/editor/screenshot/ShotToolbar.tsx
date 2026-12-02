import { SegmentedControl } from "../../components/fields";
import type { AnnotationTool } from "../../lib/types";
import { TOOLS } from "./constants";

interface ShotToolbarProps {
  tool: AnnotationTool;
  onToolChange: (tool: AnnotationTool) => void;
}

const TOOL_OPTIONS = TOOLS.map(({ id, label, key, Icon }) => ({
  value: id,
  label: <Icon strokeWidth={1.75} />,
  ariaLabel: `${label} (${key})`,
  hint: `${label} · ${key}`,
}));

export function ShotToolbar({ tool, onToolChange }: ShotToolbarProps) {
  return (
    <SegmentedControl<AnnotationTool>
      label="Tool"
      size="default"
      value={tool}
      onChange={onToolChange}
      options={TOOL_OPTIONS}
    />
  );
}
