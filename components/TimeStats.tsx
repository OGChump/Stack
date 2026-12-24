"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  timeKey,
  timeReport,
  minutesLabel,
  statsDate,
  type TimeEntry,
  type CatalogTime,
} from "@/lib/seriesMinutes";

const cache = new Map<string, { until: number; info: CatalogTime }>();
export function useRuntimeStats(items: TimeEntry[]) {
  const [revision, bump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [retry, refresh] = useState(0);
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const jobs = new Map<string, TimeEntry>();
    for (const i of items) {
      if (
        i.status !== "completed" ||
        i.loggedMinutes != null ||
        (!(
          i.tmdbId &&
          (i.type === "tv" || (i.type === "movie" && !i.runtime))
        ) &&
          !(
            i.type === "anime" &&
            i.anilistId &&
            (!i.runtime ||
              (i.progressCurOverride ??
                i.progressCur ??
                i.progressTotalOverride ??
                i.progressTotal) == null)
          ))
      )
        continue;
      if ((cache.get(timeKey(i))?.until || 0) < Date.now())
        jobs.set(timeKey(i), i);
    }
    setBusy(jobs.size > 0);
    setFailed(0);
    if (!jobs.size) return;
    const queue = Array.from(jobs);
    async function run() {
      const { data } = await supabase.auth.getSession();
      async function worker() {
        while (queue.length && !controller.signal.aborted) {
          const [k, item] = queue.shift()!;
          try {
            const info: CatalogTime = { episodes: [], dates: [] };
            if (item.type === "anime") {
              const response = await fetch("https://graphql.anilist.co", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  query:
                    "query($id:Int){Media(id:$id,type:ANIME){duration episodes}}",
                  variables: { id: item.anilistId },
                }),
                signal: AbortSignal.any([
                  controller.signal,
                  AbortSignal.timeout(12000),
                ]),
              });
              if (!response.ok) throw Error();
              const row = (await response.json()).data?.Media;
              if (!row) throw Error();
              info.runtime = row.duration;
              info.episodeCount = row.episodes;
            } else
              for (let first = 1; first <= 300; first += 5) {
                const path =
                  item.type +
                  "/" +
                  item.tmdbId +
                  (item.type === "tv" ? "?seasonStart=" + first : "");
                const res = await fetch("/api/stack-catalog/" + path, {
                  headers: {
                    Authorization: "Bearer " + data.session?.access_token,
                  },
                  signal: AbortSignal.any([
                    controller.signal,
                    AbortSignal.timeout(14000),
                  ]),
                });
                if (!res.ok) throw Error();
                const page = await res.json();
                info.runtime = page.runtime;
                info.episodes!.push(...(page.episodes || []));
                info.dates!.push(...(page.dates || []));
                if (!page.more) break;
              }
            cache.set(k, { until: Date.now() + 86400000, info });
            if (cache.size > 600) cache.delete(cache.keys().next().value!);
            if (queue.length % 5 === 0) bump((n) => n + 1);
          } catch {
            if (!controller.signal.aborted) setFailed((n) => n + 1);
          }
        }
      }
      await Promise.all([worker(), worker(), worker()]);
    }
    void run()
      .catch(() => setFailed(1))
      .finally(() => {
        if (!controller.signal.aborted) {
          bump((n) => n + 1);
          setBusy(false);
        }
      });
    return () => controller.abort();
  }, [items, retry]);
  const report = useMemo(
    () =>
      timeReport(
        items,
        new Map(Array.from(cache, ([key, v]) => [key, v.info])),
      ),
    [items, revision],
  );
  return { report, busy, failed, retry: () => refresh((v) => v + 1) };
}
export function TimeDetails({
  items,
  report,
  save,
}: {
  items: TimeEntry[];
  report: ReturnType<typeof timeReport>;
  save: (id: string, value: number | undefined) => void;
}) {
  const [query, search] = useState("");
  const [open, toggle] = useState(false);
  const [limit, show] = useState(20);
  const rows = items.filter((i) => report.has(i.id));
  const missing = rows.filter((i) => report.get(i.id)?.missing).length;
  const estimated = rows.filter(
    (i) => report.get(i.id)?.estimated && !report.get(i.id)?.missing,
  ).length;
  const visible = open
    ? rows
        .filter((i) => i.title.toLowerCase().includes(query.toLowerCase()))
        .sort(
          (a, b) =>
            Number(report.get(b.id)?.missing) -
            Number(report.get(a.id)?.missing),
        )
    : [];
  return (
    <details
      className="rounded-2xl border border-white/15 p-4 text-sm"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary className="cursor-pointer">
        Time breakdown · {rows.length - missing} of {rows.length} covered ·{" "}
        {estimated} estimated · {missing} missing or incomplete
      </summary>
      {open && (
        <>
          <p className="my-3 text-neutral-300">
            Completed entries only. Series use regular episodes in order or an
            average when individual lengths are missing. Enter total minutes
            including repeats for one entry. Clear and save to restore the
            calculation.
          </p>
          <input
            className="w-full p-3 bg-neutral-900 rounded-xl text-base"
            aria-label="Search time breakdown"
            placeholder="Find a title"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              show(20);
            }}
          />
          {visible.slice(0, limit).map((i) => {
            const t = report.get(i.id)!;
            return (
              <form
                key={i.id + ":" + i.loggedMinutes}
                className="py-3 border-b border-white/10 flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = String(
                    new FormData(e.currentTarget).get("minutes"),
                  );
                  save(i.id, v === "" ? undefined : Number(v));
                }}
              >
                <div className="flex-1 min-w-[150px] break-words">
                  {i.title} ·{" "}
                  {t.missing && !t.minutes ? "—" : minutesLabel(t.minutes)}
                  <div className="text-xs text-neutral-400">
                    {statsDate(i) || "Undated"} · {i.type} · {t.source}
                  </div>
                </div>
                <input
                  className="w-28 p-2 rounded-lg bg-neutral-900 text-base"
                  aria-label={i.title + " total minutes"}
                  placeholder="Minutes"
                  type="number"
                  inputMode="decimal"
                  name="minutes"
                  min={0}
                  step="any"
                  defaultValue={i.loggedMinutes ?? ""}
                />
                <button className="min-h-11 px-3 text-emerald-300">Save</button>
              </form>
            );
          })}
          {visible.length > limit && (
            <button className="min-h-11" onClick={() => show((n) => n + 20)}>
              Show more
            </button>
          )}
        </>
      )}
    </details>
  );
}
