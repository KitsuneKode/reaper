import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { KEYMAP } from "../lib/keymap";

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Press ? anywhere to see these again.</DialogDescription>
        </DialogHeader>
        <div className="keys-grid">
          {KEYMAP.map((section) => (
            <section key={section.title} className="keys-section">
              <h3 className="keys-title">{section.title}</h3>
              <ul className="keys-list">
                {section.items.map((item) => (
                  <li key={`${section.title}-${item.label}`} className="keys-row">
                    <span className="keys-label">{item.label}</span>
                    <KbdGroup>
                      {item.keys.map((k) => (
                        <Kbd key={k}>{k}</Kbd>
                      ))}
                    </KbdGroup>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
