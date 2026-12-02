export interface Box {
  w: number;
  h: number;
}

export function fitBox(availW: number, availH: number, aspect: number): Box {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  let w = Math.max(0, availW);
  let h = w / safeAspect;
  if (h > availH) {
    h = Math.max(0, availH);
    w = h * safeAspect;
  }
  return { w: Math.floor(w), h: Math.floor(h) };
}
