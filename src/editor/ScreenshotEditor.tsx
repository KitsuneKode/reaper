import {
  ArrowLeft,
  Copy,
  Download,
  EyeOff,
  Focus,
  Hash,
  Highlighter,
  MousePointer2,
  MoveUpRight,
  Redo2,
  ScanText,
  Square,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { m } from "motion/react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { RulerCropper } from "../components/RulerCropper";
import { Section, Segmented, Slider, Spinner, SwitchRow } from "../components/ui";
import { exportPng, mediaUrl, ocrImageRemote } from "../lib/bridge";
import { SPRING_SNAPPY } from "../lib/motionTokens";
import { BACKDROP_PRESETS, backdropCss, backdropOf } from "../lib/presets";
import type { AnnotationItem, AnnotationTool, FrameStyle, ScreenshotProject } from "../lib/types";
import {
  arrowGeometry,
  inkOn,
  type RedactStyle,
  rectOf,
  redactStyleOf,
  renderShotComposite,
  shotGeometry,
  shotUnit,
  stepRadius,
  strokeOf,
  textBox,
  textFont,
} from "./annotations";

interface ScreenshotEditorProps {
  project: ScreenshotProject;
  onChange: (next: ScreenshotProject) => void;
  onBack: () => void;
}

const TOOLS: { id: AnnotationTool; label: string; key: string; Icon: typeof MousePointer2 }[] = [
  { id: "select", label: "Select", key: "V", Icon: MousePointer2 },
  { id: "arrow", label: "Arrow", key: "A", Icon: MoveUpRight },
  { id: "rect", label: "Box", key: "R", Icon: Square },
  { id: "highlight", label: "Highlight", key: "H", Icon: Highlighter },
  { id: "spotlight", label: "Spotlight", key: "L", Icon: Focus },
  { id: "blur", label: "Redact", key: "B", Icon: EyeOff },
  { id: "step", label: "Step", key: "S", Icon: Hash },
  { id: "text", label: "Text", key: "T", Icon: Type },
];

const COLORS = [
  { value: "#F5A524", label: "Amber" },
  { value: "#FF453A", label: "Red" },
  { value: "#7FBF7A", label: "Green" },
  { value: "#9D8CF0", label: "Iris" },
  { value: "#0A0A0A", label: "Black" },
  { value: "#FFFFFF", label: "White" },
];

const STROKES = [
  { value: 3, label: "Thin" },
  { value: 4, label: "Regular" },
  { value: 6, label: "Bold" },
];

const newId = () => `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  );
}

export function ScreenshotEditor({ project, onChange, onBack }: ScreenshotEditorProps) {
  const [tool, setTool] = useState<AnnotationTool>("arrow");
  const [color, setColor] = useState(COLORS[0]?.value ?? "#F5A524");
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [redactStyle, setRedactStyle] = useState<RedactStyle>("pixelate");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AnnotationItem | null>(null);
  const [textEdit, setTextEdit] = useState<{
    id: string | null;
    x: number;
    y: number;
    value: string;
  } | null>(null);
  const [banner, setBanner] = useState<{ text: string; error?: boolean } | null>(null);
  const [exporting, setExporting] = useState<"copy" | "save" | "ocr" | null>(null);
  const [loadedImg, setLoadedImg] = useState<{ src: string; el: HTMLImageElement } | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  const handleExportRef = useRef<(copy: boolean, closeAfter?: boolean) => Promise<void>>(
    async () => undefined,
  );
  const projectRef = useRef(project);
  useEffect(() => {
    projectRef.current = project;
  }, [project]);
  const historyRef = useRef<AnnotationItem[][]>([]);
  const redoRef = useRef<AnnotationItem[][]>([]);
  const dragRef = useRef<{
    id: number;
    itemId: string;
    startX: number;
    startY: number;
    orig: AnnotationItem;
    pushed: boolean;
  } | null>(null);
  const drawRef = useRef<{ id: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const textInputRef = useRef<HTMLInputElement>(null);

  const { W, H, pad, outW, outH } = shotGeometry(project);
  const u = shotUnit(W, H);
  const imgSrc = mediaUrl(project.image_path);
  const radius = Math.max(0, Math.min(project.frame.radius, W / 2, H / 2));

  const img = loadedImg && loadedImg.src === imgSrc ? loadedImg.el : null;

  useEffect(() => {
    if (!imgSrc) return;
    let active = true;
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.decoding = "async";
    const onLoad = () => {
      if (active) setLoadedImg({ src: imgSrc, el });
    };
    const onError = () => {
      if (active) setLoadedImg(null);
    };
    el.addEventListener("load", onLoad, { once: true });
    el.addEventListener("error", onError, { once: true });
    el.src = imgSrc;
    return () => {
      active = false;
      el.removeEventListener("load", onLoad);
      el.removeEventListener("error", onError);
    };
  }, [imgSrc]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const r = stage.getBoundingClientRect();
      const inset = r.width < 520 ? 16 : 48;
      const availW = Math.max(40, r.width - inset);
      const availH = Math.max(40, r.height - inset);
      const aspect = outW / outH;
      let w = availW;
      let h = w / aspect;
      if (h > availH) {
        h = availH;
        w = h * aspect;
      }
      setBox({ w: Math.floor(w), h: Math.floor(h) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [outW, outH]);

  useEffect(() => {
    const c = baseCanvasRef.current;
    if (!c || box.w === 0) return;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const draw = () =>
      renderShotComposite(c, project, img, Math.min(outW, Math.round(box.w * dpr)), {
        annotations: "redactions",
      });
    draw();
    if ("fonts" in document) void document.fonts.ready.then(draw);
  }, [project, img, box.w, outW]);

  const flash = useCallback((text: string, error = false) => {
    setBanner({ text, error });
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), error ? 5000 : 3000);
  }, []);

  useEffect(
    () => () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    },
    [],
  );

  const commit = useCallback(
    (annotations: AnnotationItem[], pushHistory = true) => {
      if (pushHistory) {
        historyRef.current.push(projectRef.current.annotations);
        if (historyRef.current.length > 100) historyRef.current.shift();
      }
      redoRef.current = [];
      onChange({ ...projectRef.current, annotations });
    },
    [onChange],
  );

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    redoRef.current.push(projectRef.current.annotations);
    onChange({ ...projectRef.current, annotations: prev });
    setSelectedId((id) => (id && prev.some((a) => a.id === id) ? id : null));
  }, [onChange]);

  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    historyRef.current.push(projectRef.current.annotations);
    onChange({ ...projectRef.current, annotations: next });
    setSelectedId((id) => (id && next.some((a) => a.id === id) ? id : null));
  }, [onChange]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    commit(projectRef.current.annotations.filter((a) => a.id !== selectedId));
    setSelectedId(null);
  }, [commit, selectedId]);

  const toNorm = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0.5, y: 0.5 };
    const r = svg.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))),
      y: Math.max(0, Math.min(1, (clientY - r.top) / Math.max(1, r.height))),
    };
  };

  const textEditRef = useRef(textEdit);
  useEffect(() => {
    textEditRef.current = textEdit;
  }, [textEdit]);

  const commitText = useCallback(() => {
    const te = textEditRef.current;
    if (!te) return;
    textEditRef.current = null;
    setTextEdit(null);
    const value = te.value.trim();
    const anns = projectRef.current.annotations;
    if (te.id) {
      if (!value) commit(anns.filter((a) => a.id !== te.id));
      else commit(anns.map((a) => (a.id === te.id ? { ...a, text: value } : a)));
      return;
    }
    if (!value) return;
    const item: AnnotationItem = {
      id: newId(),
      kind: "text",
      x1: te.x,
      y1: te.y,
      x2: te.x,
      y2: te.y,
      color,
      stroke_width: strokeWidth,
      text: value,
    };
    commit([...anns, item]);
    setSelectedId(item.id);
  }, [commit, color, strokeWidth]);

  const textEditKey = textEdit ? `${textEdit.id}:${textEdit.x}:${textEdit.y}` : null;
  useEffect(() => {
    if (textEditKey) window.requestAnimationFrame(() => textInputRef.current?.focus());
  }, [textEditKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Enter" && !e.repeat) {
        e.preventDefault();
        void handleExportRef.current(true, true);
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedId) {
          e.preventDefault();
          deleteSelected();
        }
        return;
      }
      if (e.key === "Escape") {
        if (draft) setDraft(null);
        else if (selectedId) setSelectedId(null);
        else setTool("select");
        return;
      }
      const t = TOOLS.find((x) => x.key === e.key.toUpperCase());
      if (t && !e.repeat) {
        e.preventDefault();
        setTool(t.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, deleteSelected, selectedId, draft]);

  const onStageDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    if (textEdit) {
      commitText();
      return;
    }
    const p = toNorm(e.clientX, e.clientY);
    if (tool === "select") {
      setSelectedId(null);
      return;
    }
    if (tool === "step") {
      const max = projectRef.current.annotations.reduce(
        (acc, a) => (a.kind === "step" ? Math.max(acc, a.step_number ?? 0) : acc),
        0,
      );
      const item: AnnotationItem = {
        id: newId(),
        kind: "step",
        x1: p.x,
        y1: p.y,
        x2: p.x,
        y2: p.y,
        color,
        stroke_width: strokeWidth,
        step_number: max + 1,
      };
      commit([...projectRef.current.annotations, item]);
      setSelectedId(item.id);
      return;
    }
    if (tool === "text") {
      e.preventDefault();
      setTextEdit({ id: null, x: p.x, y: p.y, value: "" });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drawRef.current = { id: e.pointerId };
    setDraft({
      id: newId(),
      kind: tool,
      x1: p.x,
      y1: p.y,
      x2: p.x,
      y2: p.y,
      color,
      stroke_width: strokeWidth,
      text: tool === "blur" ? redactStyle : undefined,
    });
  };

  const onItemDown = (a: AnnotationItem) => (e: React.PointerEvent<SVGElement>) => {
    if (tool !== "select" || e.button !== 0) return;
    e.stopPropagation();
    setSelectedId(a.id);
    svgRef.current?.setPointerCapture(e.pointerId);
    const p = toNorm(e.clientX, e.clientY);
    dragRef.current = {
      id: e.pointerId,
      itemId: a.id,
      startX: p.x,
      startY: p.y,
      orig: a,
      pushed: false,
    };
  };

  const onStageMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = toNorm(e.clientX, e.clientY);
    if (drawRef.current?.id === e.pointerId && draft) {
      setDraft({ ...draft, x2: p.x, y2: p.y });
      return;
    }
    const d = dragRef.current;
    if (d && d.id === e.pointerId) {
      const dx = p.x - d.startX;
      const dy = p.y - d.startY;
      if (!d.pushed) {
        if (Math.hypot(dx * W, dy * H) < 2) return;
        historyRef.current.push(projectRef.current.annotations);
        d.pushed = true;
      }
      const o = d.orig;
      commit(
        projectRef.current.annotations.map((a) =>
          a.id === d.itemId
            ? { ...a, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy }
            : a,
        ),
        false,
      );
    }
  };

  const onStageUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (drawRef.current?.id === e.pointerId) {
      drawRef.current = null;
      if (draft && Math.hypot((draft.x2 - draft.x1) * W, (draft.y2 - draft.y1) * H) > 8 * u) {
        commit([...projectRef.current.annotations, draft]);
        setSelectedId(draft.id);
      }
      setDraft(null);
    }
    if (dragRef.current?.id === e.pointerId) dragRef.current = null;
  };

  const onStageCancel = () => {
    drawRef.current = null;
    dragRef.current = null;
    setDraft(null);
  };

  const handleExport = async (copy: boolean, closeAfter = false) => {
    if (projectRef.current.image_path && (!img?.complete || img.naturalWidth === 0)) {
      flash("Image is still loading", true);
      return;
    }
    setExporting(copy ? "copy" : "save");
    try {
      const c = document.createElement("canvas");
      renderShotComposite(c, projectRef.current, img, undefined, { annotations: "all" });
      const dataUrl = c.toDataURL("image/png");
      const safe =
        (project.title || project.id)
          .replace(/[^\w.-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 60) || project.id;
      const res = await exportPng(dataUrl, `${safe}.png`, copy);
      flash(res.copied ? "Copied to clipboard" : `Saved ${res.path?.split("/").pop() ?? "PNG"}`);
      if (closeAfter && res.copied) onBack();
    } catch (err) {
      flash(err instanceof Error ? err.message : "Export failed", true);
    } finally {
      setExporting(null);
    }
  };
  useEffect(() => {
    handleExportRef.current = handleExport;
  });

  const handleOcr = async () => {
    if (!projectRef.current.image_path) {
      flash("OCR runs on captured screenshots", true);
      return;
    }
    setExporting("ocr");
    try {
      const res = await ocrImageRemote(projectRef.current.image_path, true);
      if (!res.text) flash("No text detected");
      else flash(`Copied ${res.text.length} chars of OCR text`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "OCR failed", true);
    } finally {
      setExporting(null);
    }
  };

  const updateFrame = (patch: Partial<FrameStyle>) =>
    onChange({ ...project, frame: { ...project.frame, ...patch } });

  const selected = project.annotations.find((a) => a.id === selectedId) ?? null;
  const all = useMemo(
    () => (draft ? [...project.annotations, draft] : project.annotations),
    [draft, project.annotations],
  );
  const clipId = `shot-clip-${project.id.replace(/[^\w-]/g, "")}`;
  const hitCursor = tool === "select" ? "move" : "crosshair";

  const renderItem = (a: AnnotationItem) => {
    const isDraft = draft?.id === a.id;
    const common = { onPointerDown: onItemDown(a), style: { cursor: hitCursor } };
    if (a.kind === "arrow") {
      const g = arrowGeometry(a, W, H, u);
      return (
        <g key={a.id} {...common}>
          <line
            x1={g.x1}
            y1={g.y1}
            x2={g.shaftEndX}
            y2={g.shaftEndY}
            stroke="transparent"
            strokeWidth={Math.max(g.sw * 4, 18 * u)}
            strokeLinecap="round"
          />
          <line
            x1={g.x1}
            y1={g.y1}
            x2={g.shaftEndX}
            y2={g.shaftEndY}
            stroke={a.color}
            strokeWidth={g.sw}
            strokeLinecap="round"
          />
          <polygon
            points={g.head.map((pt) => pt.join(",")).join(" ")}
            fill={a.color}
            stroke={a.color}
            strokeWidth={g.sw * 0.5}
            strokeLinejoin="round"
          />
        </g>
      );
    }
    if (a.kind === "rect" || a.kind === "highlight" || a.kind === "blur") {
      const r = rectOf(a, W, H);
      if (a.kind === "rect") {
        return (
          <g key={a.id} {...common}>
            <rect
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              rx={8 * u}
              fill="none"
              stroke="transparent"
              strokeWidth={Math.max(strokeOf(a, u) * 4, 16 * u)}
            />
            <rect
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              rx={8 * u}
              fill="none"
              stroke={a.color}
              strokeWidth={strokeOf(a, u)}
            />
          </g>
        );
      }
      if (a.kind === "highlight") {
        return (
          <rect
            key={a.id}
            {...common}
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            rx={4 * u}
            fill={a.color}
            fillOpacity={0.32}
          />
        );
      }
      return (
        <rect
          key={a.id}
          {...common}
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          rx={6 * u}
          fill={isDraft ? "rgba(127,127,127,0.25)" : "transparent"}
          stroke={isDraft ? "rgba(255,255,255,0.9)" : "none"}
          strokeDasharray={`${6 * u} ${4 * u}`}
          strokeWidth={1.5 * u}
        />
      );
    }
    if (a.kind === "step") {
      return (
        <g key={a.id} {...common}>
          <circle
            cx={a.x1 * W}
            cy={a.y1 * H}
            r={stepRadius(u)}
            fill={a.color}
            stroke="#FFFFFF"
            strokeWidth={2.5 * u}
          />
          <text
            x={a.x1 * W}
            y={a.y1 * H + u}
            textAnchor="middle"
            dominantBaseline="central"
            fill={inkOn(a.color)}
            style={{
              font: `700 ${Math.round(17 * u)}px "Inter", ui-sans-serif, system-ui, sans-serif`,
              pointerEvents: "none",
            }}
          >
            {a.step_number ?? 1}
          </text>
        </g>
      );
    }
    if (a.kind === "text" && a.text) {
      if (textEdit?.id === a.id) return null;
      const b = textBox(a, W, H, u);
      return (
        <g
          key={a.id}
          {...common}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setTextEdit({ id: a.id, x: a.x1, y: a.y1, value: a.text ?? "" });
          }}
        >
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={b.r} fill={a.color} />
          <text
            x={b.x + b.padX}
            y={b.y + b.h / 2 + u}
            dominantBaseline="central"
            fill={inkOn(a.color)}
            style={{ font: textFont(u), pointerEvents: "none" }}
          >
            {a.text}
          </text>
        </g>
      );
    }
    if (a.kind === "spotlight") {
      const r = rectOf(a, W, H);
      const rad = 10 * u;
      const d = `M 0 0 H ${W} V ${H} H 0 Z M ${r.x + rad} ${r.y} H ${r.x + r.w - rad} Q ${r.x + r.w} ${r.y} ${r.x + r.w} ${r.y + rad} V ${r.y + r.h - rad} Q ${r.x + r.w} ${r.y + r.h} ${r.x + r.w - rad} ${r.y + r.h} H ${r.x + rad} Q ${r.x} ${r.y + r.h} ${r.x} ${r.y + r.h - rad} V ${r.y + rad} Q ${r.x} ${r.y} ${r.x + rad} ${r.y} Z`;
      return (
        <g key={a.id} {...common}>
          <path d={d} fill="rgba(8, 8, 12, 0.56)" fillRule="evenodd" />
          <rect
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            rx={rad}
            fill="none"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth={1.5 * u}
          />
        </g>
      );
    }
    return null;
  };

  const selectionBox = (() => {
    if (!selected) return null;
    let x = 0;
    let y = 0;
    let w = 0;
    let h = 0;
    if (selected.kind === "step") {
      const r = stepRadius(u);
      x = selected.x1 * W - r;
      y = selected.y1 * H - r;
      w = h = r * 2;
    } else if (selected.kind === "text") {
      const b = textBox(selected, W, H, u);
      x = b.x;
      y = b.y;
      w = b.w;
      h = b.h;
    } else {
      const r = rectOf(selected, W, H);
      x = r.x;
      y = r.y;
      w = r.w;
      h = r.h;
    }
    const padSel = 6 * u;
    return (
      <rect
        x={x - padSel}
        y={y - padSel}
        width={w + padSel * 2}
        height={h + padSel * 2}
        rx={6 * u}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth={1.5 * u}
        strokeDasharray={`${5 * u} ${4 * u}`}
        style={{ mixBlendMode: "difference", pointerEvents: "none" }}
      />
    );
  })();

  const frameStyle = {
    left: `${(pad / outW) * 100}%`,
    top: `${(pad / outH) * 100}%`,
    width: `${(W / outW) * 100}%`,
    height: `${(H / outH) * 100}%`,
  };

  const onTextKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitText();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      textEditRef.current = null;
      setTextEdit(null);
    }
  };

  const renderTools = (layoutKey: string) => (
    <div className="seg" role="radiogroup" aria-label="Tool" style={{ borderRadius: 10 }}>
      {TOOLS.map(({ id, label, key, Icon }) => {
        const active = tool === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} (${key})`}
            title={`${label}  ${key}`}
            className="seg-item"
            style={{ width: 32, padding: 0 }}
            onClick={() => setTool(id)}
          >
            {active && (
              <m.span layoutId={layoutKey} className="seg-indicator" transition={SPRING_SNAPPY} />
            )}
            <span className="seg-label">
              <Icon strokeWidth={1.75} />
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="shell flex h-full w-full flex-col gap-[var(--p-shell)] overflow-hidden">
      <header className="flex h-[44px] shrink-0 items-center justify-between gap-2 pl-1 pr-1 md:gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 md:flex-initial md:gap-2">
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable shrink-0"
            aria-label="Back to library"
            title="Library"
            onClick={onBack}
          >
            <ArrowLeft strokeWidth={1.75} />
          </button>
          <div className="flex min-w-0 flex-1 flex-col">
            <input
              aria-label="Title"
              value={project.title}
              onChange={(e) => onChange({ ...project, title: e.target.value })}
              className="w-full max-w-[260px] truncate rounded-[6px] border-0 bg-transparent px-1 text-[13.5px] font-semibold outline-none hover:bg-[var(--well)] focus:bg-[var(--well)]"
              spellCheck={false}
            />
            <span className="truncate px-1 text-[11px] ink-3 tnum sm:text-[11.5px]">
              {W}×{H}
              {project.annotations.length
                ? ` · ${project.annotations.length} mark${project.annotations.length === 1 ? "" : "s"}`
                : ""}
            </span>
          </div>
        </div>

        <div className="hidden md:flex">{renderTools("shot-tool-desktop")}</div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            role="status"
            aria-live="polite"
            className="hidden max-w-[260px] truncate text-[12px] lg:inline"
            style={{ color: banner?.error ? "var(--danger-ink)" : "var(--ink-2)" }}
          >
            {banner?.text}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable"
            aria-label="Undo"
            title="Undo  Ctrl Z"
            onClick={undo}
          >
            <Undo2 strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon pressable"
            aria-label="Redo"
            title="Redo  Ctrl Shift Z"
            onClick={redo}
          >
            <Redo2 strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="btn btn-secondary pressable"
            disabled={exporting !== null}
            title="Extract text with OCR and copy"
            onClick={() => void handleOcr()}
          >
            {exporting === "ocr" ? (
              <Spinner />
            ) : (
              <ScanText className="jiggle-icon" strokeWidth={1.75} />
            )}
            <span className="hidden sm:inline">OCR</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary pressable"
            disabled={exporting !== null}
            onClick={() => void handleExport(false)}
          >
            {exporting === "save" ? (
              <Spinner />
            ) : (
              <Download className="jiggle-icon" strokeWidth={1.75} />
            )}
            <span className="hidden sm:inline">Save</span>
          </button>
          <button
            type="button"
            className="btn btn-primary pressable"
            disabled={exporting !== null}
            onClick={() => void handleExport(true)}
          >
            {exporting === "copy" ? <Spinner /> : <Copy className="jiggle-icon" strokeWidth={2} />}
            <span className="hidden sm:inline">Copy</span>
          </button>
        </div>
      </header>

      <div className="flex shrink-0 justify-center md:hidden">
        {renderTools("shot-tool-mobile")}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-[var(--p-shell)] lg:flex-row">
        <div
          ref={stageRef}
          className="card stage relative flex h-[236px] shrink-0 items-center justify-center overflow-hidden sm:h-[312px] lg:h-auto lg:min-w-0 lg:flex-1"
        >
          <div className="relative" style={{ width: box.w, height: box.h }}>
            <canvas ref={baseCanvasRef} className="block h-full w-full" />
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              className="absolute select-none"
              style={{
                ...frameStyle,
                cursor: tool === "select" ? "default" : tool === "text" ? "text" : "crosshair",
                touchAction: "none",
                overflow: "hidden",
              }}
              role="img"
              aria-label={`Screenshot with ${project.annotations.length} marks`}
              onPointerDown={onStageDown}
              onPointerMove={onStageMove}
              onPointerUp={onStageUp}
              onPointerCancel={onStageCancel}
            >
              <defs>
                <clipPath id={clipId}>
                  <rect x={0} y={0} width={W} height={H} rx={radius} />
                </clipPath>
              </defs>
              <rect x={0} y={0} width={W} height={H} fill="transparent" />
              <g clipPath={`url(#${clipId})`}>
                {all.map(renderItem)}
                {selectionBox}
              </g>
            </svg>
            {textEdit && (
              <div
                className="absolute z-10"
                style={{
                  left: `${((pad + textEdit.x * W) / outW) * 100}%`,
                  top: `${((pad + textEdit.y * H) / outH) * 100}%`,
                  transform: "translateY(-50%)",
                }}
              >
                <input
                  ref={textInputRef}
                  value={textEdit.value}
                  onChange={(e) => setTextEdit({ ...textEdit, value: e.target.value })}
                  onKeyDown={onTextKey}
                  onBlur={commitText}
                  placeholder="Label"
                  aria-label="Label text"
                  className="h-8 min-w-[160px] rounded-[8px] border-0 px-2.5 text-[13px] font-semibold outline-none"
                  style={{ background: color, color: inkOn(color), boxShadow: "var(--shadow-pop)" }}
                />
              </div>
            )}
          </div>
        </div>

        <aside
          className="card scroll-y flex min-h-0 w-full flex-1 flex-col lg:w-[280px] lg:flex-none lg:shrink-0"
          aria-label="Inspector"
        >
          <Section
            title="Marks"
            aside={
              <button
                type="button"
                className={`btn btn-danger btn-icon btn-sm pressable ${selected ? "" : "invisible pointer-events-none"}`}
                tabIndex={selected ? 0 : -1}
                aria-hidden={!selected}
                aria-label="Delete mark"
                title="Delete  ⌫"
                onClick={deleteSelected}
              >
                <Trash2 strokeWidth={1.75} />
              </button>
            }
          >
            <div className="row">
              <span>Color</span>
              <div className="flex items-center gap-2" role="radiogroup" aria-label="Color">
                {COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={color === c.value}
                    aria-label={c.label}
                    title={c.label}
                    className="dot-swatch"
                    style={{
                      background: c.value,
                      width: 16,
                      height: 16,
                      boxShadow:
                        color === c.value ? undefined : "0 0 0 1px var(--line-strong) inset",
                    }}
                    onClick={() => {
                      setColor(c.value);
                      if (selected && selected.kind !== "blur")
                        commit(
                          project.annotations.map((a) =>
                            a.id === selected.id ? { ...a, color: c.value } : a,
                          ),
                        );
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="row">
              <span>Stroke</span>
              <Segmented
                label="Stroke"
                size="sm"
                value={strokeWidth}
                onChange={(v) => {
                  setStrokeWidth(v);
                  if (selected)
                    commit(
                      project.annotations.map((a) =>
                        a.id === selected.id ? { ...a, stroke_width: v } : a,
                      ),
                    );
                }}
                options={STROKES}
              />
            </div>
            <div className="row">
              <span>Redact</span>
              <Segmented<RedactStyle>
                label="Redaction"
                size="sm"
                value={selected?.kind === "blur" ? redactStyleOf(selected) : redactStyle}
                onChange={(v) => {
                  setRedactStyle(v);
                  if (selected?.kind === "blur")
                    commit(
                      project.annotations.map((a) =>
                        a.id === selected.id ? { ...a, text: v } : a,
                      ),
                    );
                }}
                options={[
                  { value: "pixelate", label: "Pixelate" },
                  { value: "blur", label: "Blur" },
                ]}
              />
            </div>
          </Section>

          <Section title="Crop">
            <RulerCropper
              label="Framing"
              shape="rect"
              value={{
                zoom: project.crop?.zoom ?? 1,
                x: project.crop?.x ?? 0,
                y: project.crop?.y ?? 0,
              }}
              onChange={(c) =>
                onChange({
                  ...project,
                  crop:
                    c.zoom <= 1.005 && Math.abs(c.x) < 0.005 && Math.abs(c.y) < 0.005 ? null : c,
                })
              }
            />
          </Section>

          <Section title="Appearance">
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Background">
              {BACKDROP_PRESETS.map((b) => (
                <button
                  key={b.preset_id}
                  type="button"
                  role="radio"
                  aria-checked={project.backdrop.preset_id === b.preset_id}
                  aria-label={b.label}
                  title={b.label}
                  className="swatch"
                  style={{ background: backdropCss(b) }}
                  onClick={() =>
                    onChange({ ...project, backdrop: backdropOf(b, project.backdrop.halftone) })
                  }
                />
              ))}
            </div>
            <SwitchRow
              label="Halftone texture"
              checked={Boolean(project.backdrop.halftone)}
              onChange={(v) =>
                onChange({ ...project, backdrop: { ...project.backdrop, halftone: v } })
              }
            />
            <Slider
              label="Padding"
              min={0}
              max={240}
              step={2}
              value={project.frame.padding}
              onChange={(v) => updateFrame({ padding: v })}
              format={(v) => `${v}px`}
            />
            <Slider
              label="Corners"
              min={0}
              max={48}
              value={project.frame.radius}
              onChange={(v) => updateFrame({ radius: v })}
              format={(v) => `${v}px`}
            />
            <Slider
              label="Shadow"
              min={0}
              max={1}
              step={0.01}
              value={project.frame.shadow}
              onChange={(v) => updateFrame({ shadow: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          </Section>

          <Section title="Shortcuts">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {(
                [
                  ["Tools", "V A R H B S T"],
                  ["Delete mark", "⌫"],
                  ["Undo", "Ctrl Z"],
                  ["Deselect", "Esc"],
                ] as [string, string][]
              ).map(([label, keys]) => (
                <li key={label} className="row">
                  <span>{label}</span>
                  <span className="flex gap-1">
                    {keys.split(" ").map((k) => (
                      <kbd key={k} className="kbd">
                        {k}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        </aside>
      </div>
    </div>
  );
}
