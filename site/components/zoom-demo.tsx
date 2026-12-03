"use client";

import { RotateCcwIcon } from "lucide-react";
import { useInView } from "motion/react";
import { useAnimate } from "motion/react-mini";
import { useCallback, useEffect, useRef } from "react";
import { Shot } from "@/components/shot";
import { Button } from "@/components/ui/button";

const TARGET = { x: "50%", y: "57%" };
const ZOOM = 1.6;
const EASE_IN: [number, number, number, number] = [0.23, 1, 0.32, 1];
const EASE_OUT: [number, number, number, number] = [0.77, 0, 0.175, 1];

/**
 * The sample take's first auto zoom (1.6×, on the click at line 14), replayed
 * on the real frame: the click ring, the spring in, a hold, the ease back out.
 */
export function ZoomDemo() {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const inView = useInView(scope, { amount: 0.6, once: true });
  const running = useRef(false);

  const play = useCallback(async () => {
    if (running.current || !scope.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    running.current = true;
    const stage = scope.current.querySelector("[data-stage]");
    const ring = scope.current.querySelector("[data-ring]");
    if (!stage || !ring) return;
    try {
      await animate(
        ring,
        { opacity: [0, 1, 0], transform: ["scale(0.4)", "scale(1)", "scale(1.6)"] },
        { duration: 0.6, ease: "easeOut" },
      );
      await animate(
        stage,
        { transform: ["scale(1)", `scale(${ZOOM})`] },
        { duration: 1.1, ease: EASE_IN },
      );
      await animate(stage, { transform: `scale(${ZOOM})` }, { duration: 1.6 });
      await animate(
        stage,
        { transform: [`scale(${ZOOM})`, "scale(1)"] },
        { duration: 0.9, ease: EASE_OUT },
      );
    } finally {
      running.current = false;
    }
  }, [animate, scope]);

  useEffect(() => {
    if (inView) void play();
  }, [inView, play]);

  return (
    <div ref={scope} className="flex flex-col gap-3">
      <div className="shot-frame relative">
        <div data-stage="" style={{ transformOrigin: `${TARGET.x} ${TARGET.y}` }}>
          <Shot
            name="stage"
            widths={[800, 1400]}
            width={1748}
            height={984}
            sizes="(min-width: 64rem) 720px, calc(100vw - 2rem)"
            alt="A recording in Reaper's preview: a code editor on a sand backdrop, the cursor over line 14"
          />
        </div>
        <span
          data-ring=""
          aria-hidden="true"
          className="pointer-events-none absolute size-10 -translate-1/2 rounded-full border-2 border-ve-zoom opacity-0"
          style={{ left: TARGET.x, top: TARGET.y }}
        />
      </div>
      <Button variant="line" size="sm" onClick={() => void play()} className="self-start">
        <RotateCcwIcon aria-hidden="true" />
        Replay the zoom
      </Button>
    </div>
  );
}
