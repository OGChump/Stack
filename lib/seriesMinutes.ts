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
  const watched =
    item.progressCurOverride ??
    item.progressCur ??
    item.progressTotalOverride ??
    original;
  if (
    !Number.isFinite(duration) ||
    !Number.isFinite(watched) ||
    duration <= 0 ||
    watched <= 0
  )
    return 0;
  // Older MAL imports stored full-series minutes. Leave ambiguous records as entered.
  const legacy =
    item.type === "anime" &&
    item.importSource === "myanimelist" &&
    !item.runtimeUnit &&
    original > 1 &&
    duration % original === 0;
  return (legacy ? duration / original : duration) * watched;
}

export type TimeEntry = Series & {
  id: string;
  title: string;
  status: string;
  dateFinished?: string;
  importYearMonth?: string;
  createdAt: string;
  hoursPlayed?: number;
  loggedMinutes?: number;
  rewatchCount?: number;
  tmdbId?: number;
  anilistId?: number;
  igdbId?: number;
  bookKey?: string;
};
export type CatalogTime = {
  episodeCount?: number;
  runtime?: number;
  episodes?: number[];
  dates?: string[];
};
export function timeKey(i: TimeEntry) {
  return (
    i.type +
    ":" +
    (i.tmdbId ||
      i.anilistId ||
      i.igdbId ||
      i.bookKey ||
      i.title.trim().toLowerCase())
  );
}
export function completionDay(i: TimeEntry) {
  const d = i.dateFinished || "";
  return /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
    ? d
    : "";
}
export function statsDate(i: TimeEntry) {
  return (
    completionDay(i) ||
    (/^\d{4}-(0[1-9]|1[0-2])$/.test(i.importYearMonth || "")
      ? i.importYearMonth!
      : i.status === "completed"
        ? ""
        : i.createdAt.slice(0, 10))
  );
}
export function minutesLabel(raw: number) {
  const n = Math.round(raw);
  return n < 60
    ? n + "m"
    : Math.floor(n / 60) + "h " + String(n % 60).padStart(2, "0") + "m";
}
const positive = (n?: number) =>
  typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
export function timeReport(
  items: TimeEntry[],
  catalog: Map<string, CatalogTime>,
) {
  const seen = new Set<string>();
  const result = new Map<
    string,
    {
      minutes: number;
      source: string;
      estimated: boolean;
      missing: boolean;
      plays: number;
    }
  >();
  // Repeats on an additional row already represent a viewing. A single
  // consolidated row includes the original viewing plus its repeat count.
  for (const i of items
    .filter((i) => i.status === "completed")
    .sort((a, b) =>
      String(a.createdAt || "").localeCompare(String(b.createdAt || "")),
    )) {
    const key = timeKey(i),
      repeats = Math.floor(positive(i.rewatchCount));
    const plays = seen.has(key) ? Math.max(1, repeats) : 1 + repeats;
    seen.add(key);
    const info = catalog.get(key);
    let minutes = 0,
      source = "Missing time",
      estimated = false,
      missing = false;
    if (
      i.loggedMinutes != null &&
      Number.isFinite(i.loggedMinutes) &&
      i.loggedMinutes >= 0
    ) {
      minutes = i.loggedMinutes;
      source = "Entered total";
    } else if (i.type === "game") {
      minutes = positive(i.hoursPlayed) * 60;
      source = "Recorded hours";
      missing = !minutes;
    } else if (i.type === "movie") {
      minutes = (positive(i.runtime) || positive(info?.runtime)) * plays;
      source = "Movie runtime";
      missing = !minutes;
    } else if (i.type === "tv" || i.type === "anime") {
      const episodes = info?.episodes || [];
      const count =
        i.progressCurOverride ??
        i.progressCur ??
        i.progressTotalOverride ??
        i.progressTotal;
      const end =
        completionDay(i) ||
        (statsDate(i).length === 7 ? statsDate(i) + "-31" : "");
      const inferred = episodes.filter(
        (_, index) => !end || !info?.dates?.[index] || info.dates[index] <= end,
      ).length;
      // Imported totals often include seasons released after the logged date.
      // Never replace an explicit progress correction.
      const datedTotal =
        episodes.length > 0 &&
        end &&
        i.progressCurOverride == null &&
        i.progressTotalOverride == null &&
        (count == null || count === i.progressTotal) &&
        inferred < episodes.length;
      const watched = Math.floor(
        positive(
          datedTotal
            ? Math.min(count ?? info?.episodeCount ?? inferred, inferred)
            : (count ?? info?.episodeCount ?? inferred),
        ),
      );
      const known = episodes.slice(0, watched).filter((n) => positive(n));
      const sum = known.reduce((a, b) => a + b, 0);
      const base =
        seriesMinutes({ ...i, progressCurOverride: 1 }) ||
        positive(info?.runtime) ||
        (known.length ? sum / known.length : 0);
      const gaps = watched - known.length;
      minutes = (sum + base * gaps) * plays;
      estimated = gaps > 0 || count == null || !!datedTotal;
      missing = !minutes || (gaps > 0 && !base);
      source =
        watched +
        " episodes · " +
        (estimated ? "estimated" : "episode runtimes");
    } else missing = true;
    if (!minutes && missing) source = "Missing time";
    if (plays > 1 && minutes && i.loggedMinutes == null && i.type !== "game")
      source += " × " + plays;
    result.set(i.id, { minutes, source, estimated, missing, plays });
  }
  return result;
}
