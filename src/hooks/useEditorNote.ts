import { useCallback } from "react";
import { revealInFiles } from "../lib/bridge";
import { errorText } from "../lib/dom";
import { useToast } from "./useToast";

export interface EditorNote {
  text: string;
  error?: boolean;
  revealPath?: string | null;
}

export function noteDuration(note: EditorNote): number {
  if (note.error) return 6000;
  return note.revealPath ? 8000 : 4000;
}

export function useEditorNote(canReveal: boolean) {
  const { showToast } = useToast();
  return useCallback(
    (note: EditorNote) => {
      const path = canReveal ? note.revealPath : null;
      showToast(note.text, {
        error: note.error,
        ms: noteDuration(note),
        action: path
          ? {
              label: "Show in Files",
              run: () =>
                void revealInFiles(path).catch((err) =>
                  showToast(errorText(err, "Couldn’t open the folder. Try again."), {
                    error: true,
                  }),
                ),
            }
          : undefined,
      });
    },
    [canReveal, showToast],
  );
}
