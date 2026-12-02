import { domMax, LazyMotion, MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "@fontsource/instrument-serif/latin-400.css";
import "./styles/app.css";
import { App } from "./App";

try {
  const theme = window.localStorage.getItem("reaper:theme");
  const accent = window.localStorage.getItem("reaper:accent");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  if (accent) document.documentElement.dataset.accent = accent;
} catch {
  document.documentElement.dataset.theme = "dark";
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <LazyMotion features={domMax} strict>
        <MotionConfig reducedMotion="user">
          <App />
        </MotionConfig>
      </LazyMotion>
    </StrictMode>,
  );
}
