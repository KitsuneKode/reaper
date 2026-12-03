export const PROJECT_RESULT_LIMIT = 40;

export type MatchTier = "exact" | "prefix" | "word" | "contains" | "fuzzy";

const TIER_ORDER: Record<MatchTier, number> = {
  exact: 0,
  prefix: 1,
  word: 2,
  contains: 3,
  fuzzy: 4,
};

function fold(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function isSubsequence(needle: string, hay: string): boolean {
  let i = 0;
  for (const ch of hay) {
    if (ch === needle[i]) i += 1;
    if (i === needle.length) return true;
  }
  return needle.length === 0;
}

export function matchTier(title: string, query: string): MatchTier | null {
  const q = fold(query);
  const t = fold(title || "Untitled");
  if (!q) return null;
  if (t === q) return "exact";
  if (t.startsWith(q)) return "prefix";
  const at = t.indexOf(q);
  if (at > 0 && /[\s\-_.·:/([]/.test(t[at - 1] ?? "")) return "word";
  if (at >= 0) return "contains";
  return isSubsequence(q.replace(/ /g, ""), t.replace(/ /g, "")) ? "fuzzy" : null;
}

export function rankProjects<T extends { title: string }>(
  projects: readonly T[],
  query: string,
  limit = PROJECT_RESULT_LIMIT,
): T[] {
  const hits: { p: T; tier: number; index: number }[] = [];
  projects.forEach((p, index) => {
    const tier = matchTier(p.title, query);
    if (tier) hits.push({ p, tier: TIER_ORDER[tier], index });
  });
  return hits
    .toSorted((a, b) => a.tier - b.tier || a.index - b.index)
    .slice(0, limit)
    .map((h) => h.p);
}
