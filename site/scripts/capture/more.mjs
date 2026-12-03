import { chromium } from "playwright-core";
const [port, outDir, scheme = "dark", only] = process.argv.slice(2);
const b = await chromium.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  args: ["--headless=new"],
});
const want = (n) => !only || only.split(",").includes(n);
async function fresh(path = "/") {
  const ctx = await b.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(() => {
    try {
      for (const t of ["library", "editor", "screenshot", "annotate"])
        localStorage.setItem(`reaper:tour:${t}`, "done");
    } catch {}
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("ERR", e.message));
  await p.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: "networkidle" });
  await p.waitForTimeout(1000);
  if (scheme === "light") {
    const t = p.getByRole("button", { name: /light appearance/i });
    if (await t.count()) {
      await t.first().click();
      await p.waitForTimeout(400);
    }
  }
  return p;
}
const clean = (p) =>
  p.evaluate(() => {
    [...document.querySelectorAll("div")]
      .find(
        (d) =>
          d.textContent.startsWith("Reaper's engine isn't running yet") &&
          d.querySelector("button"),
      )
      ?.remove();
    [...document.querySelectorAll("button")]
      .find((b) => b.textContent.trim() === "Worst case")
      ?.parentElement?.remove();
  });
const shot = async (p, name, clip) => {
  await clean(p);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${outDir}/${name}-${scheme}.png`, clip });
  console.log("saved", name);
};
async function editor() {
  const p = await fresh();
  await p.getByRole("button", { name: "Open in editor" }).first().click({ force: true });
  await p.waitForTimeout(2000);
  return p;
}
async function fmt(name, preset, follow, safe) {
  const p = await editor();
  await p.getByRole("button", { name: preset, exact: true }).first().click();
  await p.waitForTimeout(500);
  if (follow) await p.getByRole("button", { name: "Follow", exact: true }).first().click();
  if (safe) {
    const ok = await p.evaluate(() => {
      const t = [...document.querySelectorAll("*")].find(
        (e) => e.children.length === 0 && e.textContent.trim() === "Show safe area",
      );
      let n = t;
      for (let i = 0; i < 5 && n; i++) {
        n = n.parentElement;
        const sw = n?.querySelector("[role=switch],button,input[type=checkbox]");
        if (sw) {
          return sw.id;
        }
      }
      return null;
    });
    console.log("safe", ok);
    await p.click(`[id="${ok}"]`);
    await p.waitForTimeout(600);
  }
  await p.mouse.click(345, 712);
  await p.waitForTimeout(800);
  await p.mouse.move(1430, 890);
  const stage = await p.evaluate(() => {
    const v = [...document.querySelectorAll("video,canvas")]
      .map((e) => e.getBoundingClientRect())
      .sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return v && { x: v.x, y: v.y, width: v.width, height: v.height };
  });
  console.log(name, JSON.stringify(stage));
  await shot(p, name);
  await p.close();
}
if (want("reels")) await fmt("fmt-916", "Reels", true, true);
if (want("sq")) await fmt("fmt-11", "Square", true, false);
if (want("li")) await fmt("fmt-45", "LinkedIn 4:5", true, false);
if (want("pill")) {
  const p = await fresh("/?view=pill");
  await shot(p, "pill");
  console.log(await p.evaluate(() => document.body.innerText.slice(0, 200)));
  await p.close();
}
if (want("motion")) {
  const p = await editor();
  await p
    .getByRole("tab", { name: "Motion" })
    .or(p.getByRole("button", { name: "Motion", exact: true }))
    .first()
    .click();
  await p.waitForTimeout(500);
  await p.mouse.move(1430, 890);
  await shot(p, "motion");
  await p.close();
}
if (want("audio")) {
  const p = await editor();
  await p
    .getByRole("tab", { name: "Audio" })
    .or(p.getByRole("button", { name: "Audio", exact: true }))
    .first()
    .click();
  await p.waitForTimeout(500);
  await p.mouse.move(1430, 890);
  await shot(p, "audio");
  await p.close();
}
await b.close();
