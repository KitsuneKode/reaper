const SANS = `"Geist Variable", "Geist", "Inter", ui-sans-serif, system-ui, sans-serif`;
const MONO = `"Geist Mono Variable", "Geist Mono", "JetBrains Mono", ui-monospace, monospace`;

type Ctx = CanvasRenderingContext2D;

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function text(
  ctx: Ctx,
  s: string,
  x: number,
  y: number,
  font: string,
  color: string,
  align: CanvasTextAlign = "left",
) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(s, x, y);
}

function check(ctx: Ctx, cx: number, cy: number, s: number, color: string, width = 2) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.45, cy);
  ctx.lineTo(cx - s * 0.12, cy + s * 0.32);
  ctx.lineTo(cx + s * 0.48, cy - s * 0.34);
  ctx.stroke();
  ctx.restore();
}

function spinner(ctx: Ctx, cx: number, cy: number, r: number, tMs: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  const a = (tMs / 1000) * Math.PI * 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, a, a + Math.PI * 1.4);
  ctx.stroke();
  ctx.restore();
}

type Tok = [string, string];

const CODE: Tok[][] = [
  [
    ["import", "k"],
    [" { motion, useDragControls } ", "p"],
    ["from", "k"],
    [' "motion/react"', "s"],
    [";", "p"],
  ],
  [
    ["import", "k"],
    [" { formatPillTimer } ", "p"],
    ["from", "k"],
    [' "../lib/spring"', "s"],
    [";", "p"],
  ],
  [],
  [["// The pill is dragged only from its grip.", "c"]],
  [
    ["export function", "k"],
    [" FloatingPill", "f"],
    ["({ status, onRecord }: Props) {", "p"],
  ],
  [
    ["  const", "k"],
    [" controls = ", "p"],
    ["useDragControls", "f"],
    ["();", "p"],
  ],
  [
    ["  const", "k"],
    [" label = status.recording", "p"],
  ],
  [
    ["    ? ", "p"],
    ["formatPillTimer", "f"],
    ["(status.elapsed_ms)", "p"],
  ],
  [
    ["    : ", "p"],
    ['"Record"', "s"],
    [";", "p"],
  ],
  [],
  [
    ["  return", "k"],
    [" (", "p"],
  ],
  [
    ["    <motion.div", "t"],
    [" layout drag dragListener", "a"],
    ["={", "p"],
    ["false", "k"],
    ["}", "p"],
  ],
  [
    ["      dragControls", "a"],
    ["={controls}", "p"],
    [" initial", "a"],
    ["={", "p"],
    ["false", "k"],
    ["}>", "p"],
  ],
  [
    ["      <Grip", "t"],
    [" onPointerDown", "a"],
    ["={(e) => controls.", "p"],
    ["start", "f"],
    ["(e)} />", "p"],
  ],
  [
    ["      <Button", "t"],
    [" onClick", "a"],
    ["={onRecord}>", "p"],
    ["{label}", "p"],
    ["</Button>", "t"],
  ],
  [["    </motion.div>", "t"]],
  [["  );", "p"]],
  [["}", "p"]],
];

const TOK_COLOR: Record<string, string> = {
  k: "#C9C9CF",
  p: "#8F8F99",
  s: "#B5C4A1",
  c: "#55555E",
  f: "#ECECEE",
  t: "#D9C3A0",
  a: "#A3A3AD",
};

const TEST_LINES: { at: number; text: string; color: string }[] = [
  { at: 3000, text: "$ bun test", color: "#ECECEE" },
  { at: 3350, text: "bun test v1.2.14", color: "#6B6B75" },
  { at: 3700, text: "src/lib/spring.test.ts", color: "#A3A3AD" },
  { at: 3950, text: "  ✓ ramps zoom in log space  [0.21ms]", color: "#9FB98E" },
  { at: 4200, text: "  ✓ anchors the camera bubble to its corner  [0.08ms]", color: "#9FB98E" },
  { at: 5700, text: "  ✓ hermite cursor stays inside the frame  [0.12ms]", color: "#9FB98E" },
  { at: 6000, text: "", color: "#6B6B75" },
  { at: 6050, text: " 14 pass   0 fail   Ran 14 tests across 3 files. [182ms]", color: "#ECECEE" },
];

export const DEMO_VIDEO_TARGETS = {
  codeLine: { x: 0.47, y: 0.498 },
  merge: { x: 0.82, y: 0.609 },
  confirm: { x: 0.82, y: 0.702 },
};

export function drawDemoStudioFrame(ctx: Ctx, fw: number, fh: number, tMs: number) {
  const W = 1920;
  const H = 1080;
  ctx.save();
  ctx.scale(fw / W, fh / H);

  ctx.fillStyle = "#0B0B0D";
  ctx.fillRect(0, 0, W, H);

  const sideW = 320;
  ctx.fillStyle = "#101012";
  ctx.fillRect(0, 0, sideW, H);
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(sideW, 0, 1, H);

  text(ctx, "REAPER", 32, 44, `600 15px ${SANS}`, "#6B6B75");
  const tree: [number, string, boolean][] = [
    [0, "src", false],
    [1, "components", false],
    [2, "Dashboard.tsx", false],
    [2, "FloatingPill.tsx", true],
    [1, "editor", false],
    [2, "VideoEditor.tsx", false],
    [1, "lib", false],
    [2, "spring.ts", false],
    [2, "spring.test.ts", false],
    [0, "package.json", false],
  ];
  tree.forEach(([depth, name, active], i) => {
    const y = 96 + i * 38;
    if (active) {
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      rr(ctx, 16, y - 16, sideW - 32, 32, 8);
      ctx.fill();
    }
    const isDir = !name.includes(".");
    text(ctx, isDir ? "▾" : "", 32 + depth * 22, y, `500 13px ${SANS}`, "#55555E");
    text(
      ctx,
      name,
      50 + depth * 22,
      y,
      `${active ? 500 : 400} 16px ${SANS}`,
      active ? "#ECECEE" : isDir ? "#A3A3AD" : "#8F8F99",
    );
  });

  const edX = sideW + 1;
  const edW = 1230 - edX;
  ctx.fillStyle = "#0E0E10";
  ctx.fillRect(edX, 0, edW, 56);
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(edX, 56, edW, 1);
  ctx.fillStyle = "#0B0B0D";
  ctx.fillRect(edX, 0, 220, 57);
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(edX + 220, 0, 1, 56);
  text(ctx, "FloatingPill.tsx", edX + 24, 28, `500 15px ${SANS}`, "#ECECEE");
  const saved = tMs > 2500;
  ctx.fillStyle = saved ? "rgba(0,0,0,0)" : "#A3A3AD";
  ctx.beginPath();
  ctx.arc(edX + 196, 28, 4, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, "spring.ts", edX + 248, 28, `400 15px ${SANS}`, "#6B6B75");

  const lineH = 34;
  const codeTop = 96;
  const activeLine = tMs > 2200 ? 13 : -1;
  CODE.forEach((line, i) => {
    const y = codeTop + i * lineH;
    if (i === activeLine) {
      ctx.fillStyle = "rgba(255,255,255,0.045)";
      ctx.fillRect(edX, y - lineH / 2, edW, lineH);
    }
    text(
      ctx,
      String(i + 1).padStart(2, " "),
      edX + 28,
      y,
      `400 15px ${MONO}`,
      i === activeLine ? "#A3A3AD" : "#3F3F46",
    );
    let x = edX + 76;
    ctx.font = `400 17px ${MONO}`;
    for (const [s, kind] of line) {
      text(ctx, s, x, y, `400 17px ${MONO}`, TOK_COLOR[kind] ?? "#8F8F99");
      x += ctx.measureText(s).width;
    }
    if (i === activeLine && Math.floor(tMs / 530) % 2 === 0) {
      ctx.fillStyle = "#ECECEE";
      ctx.fillRect(x + 2, y - 11, 2, 22);
    }
  });

  const termTop = 700;
  ctx.fillStyle = "#0E0E10";
  ctx.fillRect(edX, termTop, edW, H - termTop);
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(edX, termTop, edW, 1);
  text(ctx, "Terminal", edX + 24, termTop + 28, `500 14px ${SANS}`, "#A3A3AD");
  text(ctx, "zsh", edX + 108, termTop + 28, `400 14px ${SANS}`, "#55555E");
  let ty = termTop + 74;
  for (const l of TEST_LINES) {
    if (tMs < l.at) break;
    text(ctx, l.text, edX + 24, ty, `400 16px ${MONO}`, l.color);
    ty += 30;
  }
  if (tMs > 3000 && tMs < 6050) spinner(ctx, edX + edW - 40, termTop + 28, 8, tMs, "#6B6B75");

  const prX = 1230;
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(prX, 0, 1, H);
  ctx.fillStyle = "#0E0E10";
  ctx.fillRect(prX + 1, 0, W - prX - 1, H);
  const px = prX + 40;
  const pw = W - prX - 80;
  text(ctx, "Pull request #482", px, 52, `500 14px ${SANS}`, "#6B6B75");
  text(ctx, "Drag the pill from its grip", px, 92, `600 26px ${SANS}`, "#F4F4F5");
  const merged = tMs > 7400;
  const mergedConfirmed = tMs > 9600;
  const badge = mergedConfirmed ? "Merged" : merged ? "Ready" : "Open";
  ctx.font = `500 14px ${SANS}`;
  const bw = ctx.measureText(badge).width + 28;
  rr(ctx, px, 124, bw, 28, 14);
  ctx.fillStyle = mergedConfirmed ? "#ECECEE" : "rgba(255,255,255,0.08)";
  ctx.fill();
  text(ctx, badge, px + 14, 138, `500 14px ${SANS}`, mergedConfirmed ? "#0B0B0D" : "#D4D4D8");
  text(
    ctx,
    "pill/grip-drag → main  ·  3 commits",
    px + bw + 14,
    138,
    `400 14px ${MONO}`,
    "#6B6B75",
  );

  rr(ctx, px, 190, pw, 340, 14);
  ctx.fillStyle = "#121215";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  ctx.stroke();
  text(ctx, "Checks", px + 24, 226, `600 16px ${SANS}`, "#ECECEE");
  const checks: [string, number][] = [
    ["typecheck", 3600],
    ["unit tests", 6050],
    ["bundle size  −2.1 kB", 6300],
    ["pill --check", 4400],
  ];
  checks.forEach(([name, doneAt], i) => {
    const y = 278 + i * 60;
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.fillRect(px + 24, y - 30, pw - 48, 1);
    if (tMs >= doneAt) check(ctx, px + 38, y, 14, "#9FB98E", 2.2);
    else spinner(ctx, px + 38, y, 7, tMs, "#6B6B75");
    text(ctx, name, px + 62, y, `400 15px ${MONO}`, tMs >= doneAt ? "#D4D4D8" : "#8F8F99");
    text(
      ctx,
      tMs >= doneAt ? "passed" : "running",
      px + pw - 24,
      y,
      `400 14px ${SANS}`,
      "#6B6B75",
      "right",
    );
  });

  const allPass = tMs >= 6300;
  const by = 658;
  rr(ctx, px, by - 26, pw, 52, 10);
  ctx.fillStyle = allPass ? (merged ? "#1A1A1D" : "#F4F4F5") : "#18181B";
  ctx.fill();
  if (!allPass || merged) {
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.stroke();
  }
  const mergeLabel = mergedConfirmed
    ? "Merged into main"
    : merged
      ? "Confirm squash merge"
      : "Squash and merge";
  text(
    ctx,
    mergeLabel,
    px + pw / 2,
    by,
    `600 17px ${SANS}`,
    allPass && !merged ? "#0B0B0D" : merged ? "#ECECEE" : "#55555E",
    "center",
  );
  if (merged && !mergedConfirmed) {
    rr(ctx, px, 732, pw, 52, 10);
    ctx.fillStyle = "#F4F4F5";
    ctx.fill();
    text(ctx, "Confirm", px + pw / 2, 758, `600 17px ${SANS}`, "#0B0B0D", "center");
  }
  if (mergedConfirmed) {
    check(ctx, px + 24, 760, 16, "#ECECEE", 2.4);
    text(ctx, "Branch pill/grip-drag can be deleted", px + 48, 760, `400 15px ${SANS}`, "#8F8F99");
  }

  ctx.restore();
}

export function drawDemoReleasePage(ctx: Ctx, w: number, h: number) {
  const W = 1440;
  const H = 900;
  ctx.save();
  ctx.scale(w / W, h / H);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#FAFAF9";
  ctx.fillRect(0, 0, W, 64);
  ctx.fillStyle = "#E7E5E4";
  ctx.fillRect(0, 64, W, 1);
  rr(ctx, 32, 20, 24, 24, 7);
  ctx.fillStyle = "#0A0A0A";
  ctx.fill();
  text(ctx, "acme", 68, 32, `500 15px ${SANS}`, "#57534E");
  text(ctx, "/", 108, 32, `400 15px ${SANS}`, "#A8A29E");
  text(ctx, "studio", 122, 32, `600 15px ${SANS}`, "#0A0A0A");
  ["Code", "Pull requests", "Actions", "Releases"].forEach((t, i) => {
    text(
      ctx,
      t,
      260 + i * 130,
      32,
      `${i === 1 ? 600 : 400} 14px ${SANS}`,
      i === 1 ? "#0A0A0A" : "#78716C",
    );
  });
  ctx.font = `600 14px ${SANS}`;
  ctx.fillStyle = "#0A0A0A";
  ctx.fillRect(390, 62, ctx.measureText("Pull requests").width, 2);

  text(ctx, "Ship floating capture pill", 96, 128, `600 30px ${SANS}`, "#0A0A0A");
  ctx.font = `600 30px ${SANS}`;
  const tw = ctx.measureText("Ship floating capture pill").width;
  text(ctx, "#482", 96 + tw + 14, 128, `400 30px ${SANS}`, "#A8A29E");
  rr(ctx, 96, 160, 74, 28, 14);
  ctx.fillStyle = "#0A0A0A";
  ctx.fill();
  text(ctx, "Open", 133, 174, `500 13px ${SANS}`, "#FFFFFF", "center");
  text(
    ctx,
    "mira wants to merge 3 commits into main from pill/grip-drag",
    184,
    174,
    `400 14px ${SANS}`,
    "#78716C",
  );

  ctx.fillStyle = "#E7E5E4";
  ctx.fillRect(96, 216, 1248, 1);
  ["Conversation  4", "Commits  3", "Checks  4", "Files changed  6"].forEach((t, i) => {
    text(
      ctx,
      t,
      96 + i * 170,
      240,
      `${i === 0 ? 600 : 400} 14px ${SANS}`,
      i === 0 ? "#0A0A0A" : "#78716C",
    );
  });
  ctx.fillStyle = "#0A0A0A";
  ctx.fillRect(96, 262, 128, 2);
  ctx.fillStyle = "#E7E5E4";
  ctx.fillRect(96, 263, 1248, 1);

  const cx = 96;
  const cw = 860;
  ctx.fillStyle = "#F5F5F4";
  ctx.beginPath();
  ctx.arc(cx + 20, 318, 20, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, "M", cx + 20, 318, `600 15px ${SANS}`, "#57534E", "center");
  rr(ctx, cx + 56, 296, cw - 56, 168, 12);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#E7E5E4";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#FAFAF9";
  ctx.fillRect(cx + 57, 297, cw - 58, 42);
  ctx.fillStyle = "#E7E5E4";
  ctx.fillRect(cx + 57, 339, cw - 58, 1);
  text(ctx, "mira", cx + 76, 318, `600 14px ${SANS}`, "#0A0A0A");
  text(ctx, "commented 2 hours ago", cx + 114, 318, `400 14px ${SANS}`, "#78716C");
  const body = [
    "The pill now drags only from its grip, so clicks on the source segments",
    "never move it. Pause and the timer morph in place instead of reflowing.",
    "Tested on two monitors with fractional scaling.",
  ];
  body.forEach((l, i) => {
    text(ctx, l, cx + 76, 370 + i * 28, `400 15px ${SANS}`, "#292524");
  });

  const ck = 500;
  rr(ctx, cx + 56, ck, cw - 56, 300, 12);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#E7E5E4";
  ctx.stroke();
  check(ctx, cx + 88, ck + 38, 16, "#15803D", 2.4);
  text(ctx, "All checks have passed", cx + 112, ck + 32, `600 16px ${SANS}`, "#0A0A0A");
  text(ctx, "4 successful checks", cx + 112, ck + 54, `400 13px ${SANS}`, "#78716C");
  ["typecheck", "unit tests", "bundle size", "pill --check"].forEach((name, i) => {
    const y = ck + 100 + i * 36;
    ctx.fillStyle = "#F5F5F4";
    ctx.fillRect(cx + 76, y - 18, cw - 96, 1);
    check(ctx, cx + 92, y, 12, "#15803D", 2);
    text(ctx, name, cx + 112, y, `400 14px ${MONO}`, "#292524");
    text(
      ctx,
      ["14s", "38s", "9s", "4s"][i] ?? "",
      cx + cw - 36,
      y,
      `400 13px ${SANS}`,
      "#A8A29E",
      "right",
    );
  });
  ctx.fillStyle = "#E7E5E4";
  ctx.fillRect(cx + 57, ck + 236, cw - 58, 1);
  rr(ctx, cx + 76, ck + 252, 200, 36, 8);
  ctx.fillStyle = "#0A0A0A";
  ctx.fill();
  text(ctx, "Squash and merge", cx + 176, ck + 270, `600 14px ${SANS}`, "#FFFFFF", "center");
  text(
    ctx,
    "You can also open this in the desktop app.",
    cx + 292,
    ck + 270,
    `400 13px ${SANS}`,
    "#A8A29E",
  );

  const sx = 1008;
  const side: [string, string][] = [
    ["Reviewers", "jun · approved"],
    ["Labels", "pill  ui"],
    ["Milestone", "v0.4"],
    ["Linked issues", "#471 Pill drags on click"],
  ];
  side.forEach(([k, v], i) => {
    const y = 300 + i * 92;
    text(ctx, k, sx, y, `600 13px ${SANS}`, "#57534E");
    text(ctx, v, sx, y + 28, `400 14px ${SANS}`, "#292524");
    ctx.fillStyle = "#F0EFED";
    ctx.fillRect(sx, y + 58, 336, 1);
  });

  ctx.restore();
}

export function drawCameraPlaceholder(ctx: Ctx, x: number, y: number, size: number) {
  const g = ctx.createRadialGradient(
    x + size * 0.42,
    y + size * 0.3,
    size * 0.05,
    x + size * 0.5,
    y + size * 0.5,
    size * 0.75,
  );
  g.addColorStop(0, "#43403B");
  g.addColorStop(1, "#1A1A1C");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = "#E7E5E4";
  ctx.font = `500 ${Math.round(size * 0.24)}px ${SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("MK", x + size / 2, y + size / 2 + size * 0.01);
}
