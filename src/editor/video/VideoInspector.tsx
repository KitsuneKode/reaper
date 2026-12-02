import type { ReactElement } from "react";
import { Segmented } from "../../components/ui";
import { INSPECTOR_TABS, type InspectorTab } from "./constants";
import { AudioTab } from "./inspector/AudioTab";
import { CameraTab } from "./inspector/CameraTab";
import { CanvasTab } from "./inspector/CanvasTab";
import type { InspectorContext } from "./inspector/InspectorGroup";
import { MotionTab } from "./inspector/MotionTab";

const PANELS: Record<InspectorTab, (ctx: InspectorContext) => ReactElement> = {
  canvas: CanvasTab,
  motion: MotionTab,
  audio: AudioTab,
  camera: CameraTab,
};

interface VideoInspectorProps {
  visible: boolean;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  context: InspectorContext;
}

export function VideoInspector({ visible, tab, onTabChange, context }: VideoInspectorProps) {
  const Panel = PANELS[tab];
  return (
    <aside className="ve-inspector" id="ve-inspector" aria-label="Inspector" inert={!visible}>
      <div className="ve-inspector-inner">
        <div className="ve-insp-tabs">
          <Segmented<InspectorTab>
            label="Inspector"
            full
            value={tab}
            onChange={onTabChange}
            options={INSPECTOR_TABS}
          />
        </div>
        <div className="ve-insp-scroll scroll-y">
          <Panel {...context} />
        </div>
      </div>
    </aside>
  );
}
