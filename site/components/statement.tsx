"use client";

import { useScroll } from "motion/react";
import { useEffect, useRef } from "react";

function tokens(text: string) {
  let at = 0;
  return text.split(" ").map((word) => {
    const token = { word, at };
    at += word.length + 1;
    return token;
  });
}

/**
 * Large statement whose words light up in reading order as the section crosses
 * the middle of the screen. Without script, or with reduced motion, every word
 * shows at full strength.
 */
export function Statement({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = tokens(text);
  const count = words.length;
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.45"] });

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const spans = el.querySelectorAll<HTMLElement>("[data-word]");
    const light = (progress: number) => {
      const lit = Math.round(progress * count);
      spans.forEach((w, i) => w.toggleAttribute("data-lit", i < lit));
    };
    el.setAttribute("data-armed", "");
    light(scrollYProgress.get());
    const stop = scrollYProgress.on("change", light);
    return () => {
      stop();
      el.removeAttribute("data-armed");
    };
  }, [count, scrollYProgress]);

  return (
    <p ref={ref} className="text-statement font-medium text-balance text-ink-1">
      {words.map((t, i) => (
        <span key={t.at} data-word="" className="word-dim">
          {t.word}
          {i < count - 1 ? " " : ""}
        </span>
      ))}
    </p>
  );
}
