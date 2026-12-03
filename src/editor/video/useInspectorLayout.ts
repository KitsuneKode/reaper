import { useEffect, useState } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { isBool, readJsonPref, writeJsonPref } from "../../lib/prefs";
import { COMPACT_QUERY, type InspectorTab, isInspectorTab } from "./constants";

const OPEN_KEY = "reaper:editor:inspector";
const TAB_KEY = "reaper:editor:tab";

/** Whether the inspector will show when the editor mounts, for the loading shell. */
export function inspectorShownAtStart(): boolean {
  const compact = typeof matchMedia === "function" && matchMedia(COMPACT_QUERY).matches;
  return compact || readJsonPref(OPEN_KEY, isBool, true);
}

export function useInspectorLayout() {
  const [open, setOpen] = useState(() => readJsonPref(OPEN_KEY, isBool, true));
  const [tab, setTab] = useState<InspectorTab>(() =>
    readJsonPref(TAB_KEY, isInspectorTab, "canvas"),
  );
  const compact = useMediaQuery(COMPACT_QUERY);

  useEffect(() => writeJsonPref(OPEN_KEY, open), [open]);
  useEffect(() => writeJsonPref(TAB_KEY, tab), [tab]);

  return { open, setOpen, tab, setTab, compact, visible: compact || open };
}
