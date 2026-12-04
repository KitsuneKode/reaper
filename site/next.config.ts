import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: { inlineCss: true },
  turbopack: { root: join(dirname(fileURLToPath(import.meta.url)), "..") },
};

export default config;
