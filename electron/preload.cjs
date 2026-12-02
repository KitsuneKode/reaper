"use strict";

const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld(
  "reaperShell",
  Object.freeze({
    isDesktop: true,
    platform: process.platform,
  }),
);
