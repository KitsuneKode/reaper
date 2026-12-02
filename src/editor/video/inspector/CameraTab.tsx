import { RulerCropper } from "../../../components/RulerCropper";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl, SliderField, SwitchRow } from "../../../components/fields";
import type { WebcamShape } from "../../../lib/types";
import { type InspectorContext, InspectorGroup, InspNum } from "./InspectorGroup";

const SHAPES: { value: WebcamShape; label: string }[] = [
  { value: "circle", label: "Circle" },
  { value: "squircle", label: "Squircle" },
  { value: "rounded", label: "Rounded" },
];

function BubbleGroup({ view, edits }: InspectorContext) {
  const { webcam } = view;
  const off = !webcam.enabled;
  return (
    <InspectorGroup
      title="Bubble"
      aside={<InspNum>{off ? "Off" : `${Math.round(webcam.size * 100)}%`}</InspNum>}
    >
      <SwitchRow
        label="Show camera"
        checked={webcam.enabled}
        onChange={(v) => edits.updateWebcam({ enabled: v })}
      />
      <div className={cn("ve-stack", off && "is-off")} aria-disabled={off} inert={off}>
        <SegmentedControl<WebcamShape>
          label="Shape"
          full
          size="sm"
          value={webcam.shape}
          onChange={(v) => edits.updateWebcam({ shape: v })}
          options={SHAPES}
        />
        <SliderField
          label="Size"
          min={0.12}
          max={0.34}
          step={0.01}
          value={webcam.size}
          disabled={off}
          onChange={(v) => edits.updateWebcam({ size: v })}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <SwitchRow
          label="Shrink while zoomed"
          checked={webcam.auto_shrink_on_zoom}
          onChange={(v) => edits.updateWebcam({ auto_shrink_on_zoom: v })}
          disabled={off}
        />
      </div>
    </InspectorGroup>
  );
}

function FramingGroup({ view, edits }: InspectorContext) {
  const { webcam } = view;
  const off = !webcam.enabled;
  return (
    <InspectorGroup title="Framing" disabled={off}>
      <RulerCropper
        label="Framing"
        shape={webcam.shape}
        disabled={off}
        value={{ zoom: webcam.crop_zoom ?? 1, x: webcam.crop_x ?? 0, y: webcam.crop_y ?? 0 }}
        onChange={(c) => edits.updateWebcam({ crop_zoom: c.zoom, crop_x: c.x, crop_y: c.y })}
      />
      <SwitchRow
        label="Mirror"
        checked={webcam.mirror}
        onChange={(v) => edits.updateWebcam({ mirror: v })}
        disabled={off}
      />
      <SwitchRow
        label="Outline"
        checked={webcam.border}
        onChange={(v) => edits.updateWebcam({ border: v })}
        disabled={off}
      />
    </InspectorGroup>
  );
}

function DeviceGroup({ view, camera }: InspectorContext) {
  const off = !view.webcam.enabled;
  return (
    <InspectorGroup
      title="Device"
      disabled={off}
      aside={camera.active ? <Badge>Live</Badge> : undefined}
    >
      <label className="sr-only" htmlFor="cam-source">
        Camera source
      </label>
      <select
        id="cam-source"
        className="select w-full"
        disabled={off}
        value={camera.deviceId}
        onChange={(e) => camera.selectDevice(e.target.value)}
      >
        <option value="">Default camera</option>
        {camera.devices.map((c, i) => (
          <option key={c.deviceId || `cam-${c.label || "default"}-${c.groupId}`} value={c.deviceId}>
            {c.label || `Camera ${i + 1}`}
          </option>
        ))}
      </select>
      <Button variant="secondary" className="w-full" disabled={off} onClick={camera.toggle}>
        {camera.active ? "Disconnect" : "Connect live camera"}
      </Button>
      <p className="insp-note">
        iPhone: <code className="mono ink-2">reaper iphone-cam --url …</code>
        {camera.inventory?.has_usbmuxd ? " (USB ready)" : ""}
      </p>
    </InspectorGroup>
  );
}

export function CameraTab(ctx: InspectorContext) {
  return (
    <>
      <BubbleGroup {...ctx} />
      <FramingGroup {...ctx} />
      <DeviceGroup {...ctx} />
    </>
  );
}
