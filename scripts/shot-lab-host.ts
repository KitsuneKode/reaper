/** Serves `tests/browser/shot-lab.html` from vite on a free local port, for the shot scripts. */
import { spawn } from "node:child_process";
import net from "node:net";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

export async function startLab(root: string): Promise<{ url: string; stop: () => void }> {
  const port = await freePort();
  const vite = spawn(
    "bunx",
    ["vite", "--port", String(port), "--strictPort", "--host", "127.0.0.1", "--logLevel", "error"],
    { cwd: root, stdio: ["ignore", "inherit", "inherit"] },
  );
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60_000;
  for (;;) {
    const up = await fetch(`${url}/tests/browser/shot-lab.html`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    if (Date.now() > deadline) {
      vite.kill();
      throw new Error("vite never came up");
    }
    await Bun.sleep(200);
  }
  return { url, stop: () => vite.kill() };
}
