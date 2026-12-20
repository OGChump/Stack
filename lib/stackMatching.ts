export function normTitle(s: string) {
  return String(s || "")
    .toLowerCase()
    .replace(/[\u2019']/g, "'")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function levenshtein(a: string, b: string) {
  const s = a;
  const t = b;
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = new Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;

  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function similarityScore(aRaw: string, bRaw: string) {
  const a = normTitle(aRaw);
  const b = normTitle(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;

  if (b.startsWith(a)) {
    const prefixBoost = 0.15 * Math.min(1, a.length / Math.max(1, b.length));
    return Math.min(1, 0.85 + prefixBoost);
  }

  const dist = levenshtein(a, b);
  const denom = Math.max(a.length, b.length);
  return denom ? 1 - dist / denom : 0;
}

export function topTags(items: {tags?: string[]}[]) {
  const counts = new Map<string, number>();
  const labels = new Map<string,string>();
  for (const item of items) {
    const seen = new Set<string>();
    for (const raw of item.tags ?? []) {
      const label = String(raw || "").trim();
      const key = label.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!labels.has(key)) labels.set(key,label);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return Array.from(counts, ([key,count]): [string, number] => [labels.get(key) ?? key,count]).sort((a,b)=>b[1]-a[1]);
}
