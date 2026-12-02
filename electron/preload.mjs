import { contextBridge, ipcRenderer } from "node:electron";

contextBridge.exposeInMainWorld("reaperShell", {
  getPlatformInfo: () => ipcRenderer.invoke("reaper:platform-info"),
  revealPath: (targetPath) => ipcRenderer.invoke("reaper:reveal-path", targetPath),
});
