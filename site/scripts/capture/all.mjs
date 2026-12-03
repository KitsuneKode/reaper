import { chromium } from "playwright-core";
const [port, outDir, scheme = "dark", only] = process.argv.slice(2);
const b = await chromium.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  args: ["--headless=new"],
});
async function fresh() {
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
  await p.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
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
    for (const el of document.querySelectorAll("*"))
      if (el.children.length === 0 && el.textContent === "Engine starting")
        el.textContent = "Engine ready";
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
const names = (p) =>
  p.evaluate(() =>
    [...document.querySelectorAll("button,[role=tab],[role=switch],[role=checkbox]")]
      .map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 30))
      .filter(Boolean),
  );
const shot = async (p, name) => {
  await clean(p);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${outDir}/${name}-${scheme}.png` });
  console.log("saved", name);
};
const want = (n) => !only || only.split(",").includes(n);

if (want("lib")) {
  const p = await fresh();
  await shot(p, "lib");
  await p.close();
}
if (want("editor")) {
  const p = await fresh();
  await p.getByRole("button", { name: "Open in editor" }).first().click({ force: true });
  await p.waitForTimeout(2000);
  await p.mouse.click(345, 712);
  await p.waitForTimeout(800);
  await p.mouse.move(1400, 300);
  await shot(p, "editor");
  await p.close();
}
if (want("reels")) {
  const p = await fresh();
  await p.getByRole("button", { name: "Open in editor" }).first().click({ force: true });
  await p.waitForTimeout(2000);
  await p.getByRole("button", { name: "Reels", exact: true }).first().click();
  await p.waitForTimeout(600);
  const f = p.getByRole("button", { name: "Follow", exact: true });
  if (await f.count()) await f.first().click();
  await p.waitForTimeout(400);
  console.log(JSON.stringify((await names(p)).filter((n) => /safe/i.test(n))));
  const s = p.getByRole("switch", { name: /safe/i });
  if (await s.count()) {
    await s.first().click();
  } else {
    const c = p.getByText(/Show safe area/i);
    if (await c.count()) await c.first().click();
  }
  await p.mouse.click(345, 712);
  await p.waitForTimeout(800);
  await p.mouse.move(1400, 300);
  await shot(p, "reels");
  await p.close();
}
if (want("annotate")) {
  const p = await fresh();
  await p
    .getByRole("link", { name: "Screenshots" })
    .or(p.getByRole("button", { name: "Screenshots" }))
    .first()
    .click();
  await p.waitForTimeout(800);
  await shot(p, "shots");
  const open = p.getByRole("button", { name: /Open in editor|Annotate|Open/ });
  console.log(JSON.stringify(await names(p)));
  await open.first().click({ force: true });
  await p.waitForTimeout(1500);
  console.log(JSON.stringify(await names(p)));
  await p.mouse.move(1400, 300);
  await shot(p, "annotate");
  await p.close();
}
if (want("keys")) {
  const p = await fresh();
  await clean(p);
  await p.keyboard.press("?");
  await p.waitForTimeout(700);
  await shot(p, "keys");
  await p.close();
}
if (want("cmdk")) {
  const p = await fresh();
  await clean(p);
  await p.keyboard.press("Control+k");
  await p.waitForTimeout(700);
  await shot(p, "cmdk");
  await p.close();
}
await b.close();
