import { FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useRevealInFiles } from "../hooks/useRevealInFiles";
import { Hint } from "./hint";

export function RevealButton({
  path,
  onError,
  className,
  size = "icon",
  label = "Reveal in Files",
}: {
  path: string;
  onError: (message: string) => void;
  className?: string;
  size?: "icon" | "icon-sm";
  label?: string;
}) {
  const { reveal, revealing } = useRevealInFiles(onError);
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size={size}
        className={className}
        aria-label={label}
        disabled={revealing}
        onClick={() => void reveal(path)}
      >
        {revealing ? <Spinner /> : <FolderOpen strokeWidth={1.75} />}
      </Button>
    </Hint>
  );
}
