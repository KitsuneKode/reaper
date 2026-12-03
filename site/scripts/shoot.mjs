// Full-page screenshots of the built site at the review widths, both themes.
// Usage: node scripts/shoot.mjs <url> <out-dir> [widths] [themes]
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const [url, out, widthArg = "360,768,1280,1920", themeArg = "dark,light"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  args: ["--headless=new"],
});
for (const theme of themeArg.split(",")) {
  for (const w of widthArg.split(",").map(Number)) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: 900 },
      colorScheme: theme,
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(url, { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.right > window.innerWidth + 1 && getComputedStyle(e).position !== "fixed";
        })
        .slice(0, 5)
        .map((e) => `${e.tagName}.${String(e.className).slice(0, 60)}`),
    );
    await page.screenshot({ path: `${out}/${theme}-${w}.png`, fullPage: true });
    console.log(
      theme,
      w,
      "overflow",
      overflow,
      wide.length ? wide.join(" | ") : "",
      errors.length ? `errors: ${errors.join("; ")}` : "",
    );
    await ctx.close();
  }
}
await browser.close();
