import { useEffect, useState } from "react";

export function useShotImage(src: string | null): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{ src: string; el: HTMLImageElement } | null>(null);

  useEffect(() => {
    if (!src) return;
    let active = true;
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.decoding = "async";
    const onLoad = () => {
      if (active) setLoaded({ src, el });
    };
    const onError = () => {
      if (active) setLoaded(null);
    };
    el.addEventListener("load", onLoad, { once: true });
    el.addEventListener("error", onError, { once: true });
    el.src = src;
    return () => {
      active = false;
      el.removeEventListener("load", onLoad);
      el.removeEventListener("error", onError);
    };
  }, [src]);

  return loaded && loaded.src === src ? loaded.el : null;
}
