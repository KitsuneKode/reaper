import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DEV_DATASETS, devDataset, type DevDataset } from "../lib/worstCase";

function pick(value: DevDataset) {
  const url = new URL(window.location.href);
  if (value === "demo") url.searchParams.delete("data");
  else url.searchParams.set("data", value);
  window.location.replace(url.toString());
}

export function DevDataToggle() {
  const current = devDataset(window.location.search);
  return (
    <div className="fixed bottom-3 left-1/2 z-50 -translate-x-1/2 rounded-lg shadow-pop">
      <ToggleGroup
        variant="segmented"
        size="xs"
        aria-label="Development data"
        value={[current]}
        onValueChange={(v) => {
          const next = v[0];
          if (next) pick(next as DevDataset);
        }}
      >
        {DEV_DATASETS.map((d) => (
          <ToggleGroupItem key={d.value} value={d.value}>
            {d.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
