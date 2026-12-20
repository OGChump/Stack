type Series = {
  type: string;
  importSource?: string;
  runtime?: number;
  runtimeUnit?: "episode";
  progressTotal?: number;
  progressCur?: number;
  progressTotalOverride?: number;
  progressCurOverride?: number;
};

export function seriesMinutes(item: Series): number {
  const duration = item.runtime ?? 0;
  const original = item.progressTotal ?? 0;
  const watched = item.progressCurOverride ?? item.progressCur ?? item.progressTotalOverride ?? original;
  if (!Number.isFinite(duration) || !Number.isFinite(watched) || duration <= 0 || watched <= 0) return 0;
  // Older MAL imports stored full-series minutes. Leave ambiguous records as entered.
  const legacy = item.type === "anime" && item.importSource === "myanimelist"
    && !item.runtimeUnit && original > 1 && duration % original === 0;
  return (legacy ? duration / original : duration) * watched;
}
