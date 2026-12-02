import { FolderOpen } from "lucide-react";
import type { ReactNode } from "react";
import { useRevealInFiles } from "../../hooks/useRevealInFiles";
import { type FolderTarget, LIBRARY_FOLDERS } from "../../lib/files";
import { BrandMark } from "../Brand";
import type { Space, ToastFn } from "./types";

export function IconAction({
  label,
  onClick,
  children,
  danger,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`card-action pressable ${danger ? "is-danger" : ""}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function RevealAction({ path, onToast }: { path: string; onToast: ToastFn }) {
  const { reveal, revealing } = useRevealInFiles((text) => onToast(text, { error: true }));
  return (
    <IconAction label="Reveal in Files" disabled={revealing} onClick={() => void reveal(path)}>
      <FolderOpen strokeWidth={1.75} />
    </IconAction>
  );
}

export function Empty({
  title,
  body,
  actions,
}: {
  title: string;
  body: string;
  actions: ReactNode;
}) {
  return (
    <div className="lib-empty">
      <BrandMark size={40} />
      <p className="lib-empty-title">{title}</p>
      <p className="lib-empty-body">{body}</p>
      <div className="lib-empty-actions">{actions}</div>
    </div>
  );
}

export function SpaceHeading({
  count,
  total,
  noun,
  hint,
}: {
  count: number;
  total: number;
  noun: string;
  hint?: string;
}) {
  const label =
    count === total ? `${total} ${noun}${total === 1 ? "" : "s"}` : `${count} of ${total} ${noun}s`;
  return (
    <div className="space-heading">
      <span className="tnum">{label}</span>
      {hint && <span className="space-hint">{hint}</span>}
    </div>
  );
}

export function ReplayStrip({ onSave, onStop }: { onSave: () => void; onStop: () => void }) {
  return (
    <div className="replay-strip" role="status">
      <span className="replay-dot" aria-hidden="true" />
      <span className="flex-1">Replay buffer is recording the last few minutes.</span>
      <button type="button" className="btn btn-ghost btn-sm pressable" onClick={onStop}>
        Stop
      </button>
      <button type="button" className="btn btn-secondary btn-sm pressable" onClick={onSave}>
        Save clip
      </button>
    </div>
  );
}

export function FolderHint({
  space,
  target,
  onToast,
  className = "lib-path",
}: {
  space: Space;
  target: FolderTarget | null;
  onToast: ToastFn;
  className?: string;
}) {
  const folder = LIBRARY_FOLDERS[space];
  const { revealTarget, revealing } = useRevealInFiles((text) => onToast(text, { error: true }));
  if (!target) {
    return (
      <span className={`${className} mono`} title={folder.title}>
        {folder.path}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`${className} is-button mono pressable`}
      title={`Reveal in Files · ${folder.title}`}
      aria-label={`Reveal ${folder.path} in Files`}
      disabled={revealing}
      onClick={() => void revealTarget(target)}
    >
      <FolderOpen strokeWidth={1.75} aria-hidden="true" />
      {folder.path}
    </button>
  );
}
