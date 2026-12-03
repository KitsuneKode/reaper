"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld(
  "reaperShell",
  Object.freeze({
    isDesktop: true,
    platform: process.platform,
    reauth: () => ipcRenderer.invoke("reaper:reauth"),
  }),
);
