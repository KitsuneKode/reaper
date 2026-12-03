import { useCallback, useState } from "react";
import { revealFolder, revealInFiles } from "../lib/bridge";
import { errorText } from "../lib/dom";
import type { FolderTarget } from "../lib/files";

export function openFolderTarget({ folder, path }: FolderTarget): Promise<void> {
  if (!path) return revealFolder(folder);
  return revealInFiles(path).catch(() => revealFolder(folder));
}

export function useRevealInFiles(onError: (message: string) => void) {
  const [revealing, setRevealing] = useState(false);
  const run = useCallback(
    async (task: () => Promise<void>) => {
      setRevealing(true);
      try {
        await task();
      } catch (err) {
        onError(errorText(err, "Couldn’t open the folder. Try again."));
      } finally {
        setRevealing(false);
      }
    },
    [onError],
  );
  const reveal = useCallback((path: string) => run(() => revealInFiles(path)), [run]);
  const revealTarget = useCallback(
    (target: FolderTarget) => run(() => openFolderTarget(target)),
    [run],
  );
  return { reveal, revealTarget, revealing };
}
