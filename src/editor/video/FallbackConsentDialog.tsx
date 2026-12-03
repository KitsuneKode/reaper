import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { FallbackGap } from "../../lib/types";

interface FallbackConsentDialogProps {
  gaps: FallbackGap[] | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Asks before an export runs on the CPU fallback, naming what it would leave out. */
export function FallbackConsentDialog({ gaps, onCancel, onConfirm }: FallbackConsentDialogProps) {
  return (
    <Dialog
      open={gaps !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Export without the GPU?</DialogTitle>
          <DialogDescription>
            The GPU can’t take this export here, so it would run on the CPU. These won’t be in the
            video:
          </DialogDescription>
        </DialogHeader>
        <ul className="fallback-gaps">
          {gaps?.map((gap) => (
            <li key={gap.id}>{gap.label}</li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={onConfirm}>Export without them</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
