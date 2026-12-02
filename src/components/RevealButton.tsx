import { FolderOpen } from "lucide-react";
import { useRevealInFiles } from "../hooks/useRevealInFiles";
import { Spinner } from "./ui";

export function RevealButton({
  path,
  onError,
  className = "btn btn-ghost btn-icon pressable",
  label = "Reveal in Files",
}: {
  path: string;
  onError: (message: string) => void;
  className?: string;
  label?: string;
}) {
  const { reveal, revealing } = useRevealInFiles(onError);
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={label}
      disabled={revealing}
      onClick={() => void reveal(path)}
    >
      {revealing ? <Spinner /> : <FolderOpen strokeWidth={1.75} />}
    </button>
  );
}
