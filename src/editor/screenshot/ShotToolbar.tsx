import { m } from "motion/react";
import { type KeyboardEvent, useRef } from "react";
import { SPRING_SNAPPY } from "../../lib/motionTokens";
import type { AnnotationTool } from "../../lib/types";
import { TOOLS } from "./constants";

interface ShotToolbarProps {
  tool: AnnotationTool;
  onToolChange: (tool: AnnotationTool) => void;
  layoutKey: string;
}

export function ShotToolbar({ tool, onToolChange, layoutKey }: ShotToolbarProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const idx = TOOLS.findIndex((t) => t.id === tool);
    const next = (idx + (e.key === "ArrowRight" ? 1 : -1) + TOOLS.length) % TOOLS.length;
    const item = TOOLS[next];
    if (!item) return;
    onToolChange(item.id);
    refs.current[next]?.focus();
  };
  return (
    <div
      className="seg"
      role="radiogroup"
      aria-label="Tool"
      tabIndex={-1}
      style={{ borderRadius: 10 }}
      onKeyDown={onKeyDown}
    >
      {TOOLS.map(({ id, label, key, Icon }, i) => {
        const active = tool === id;
        return (
          <button
            key={id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} (${key})`}
            tabIndex={active ? 0 : -1}
            title={`${label}  ${key}`}
            className="seg-item"
            style={{ width: 32, padding: 0 }}
            onClick={() => onToolChange(id)}
          >
            {active && (
              <m.span layoutId={layoutKey} className="seg-indicator" transition={SPRING_SNAPPY} />
            )}
            <span className="seg-label">
              <Icon strokeWidth={1.75} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
