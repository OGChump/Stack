"use client";
import Image from "next/image";
import { catalogJSON } from "@/lib/discoverCache";
import React, { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { MediaItem } from "./StackApp";
import {
  day,
  libraryLookup,
  rank,
  weight,
  nextEight,
  standby,
  titleKey,
  type Result,
  type Kind,
} from "@/lib/discovery";
const labels = {
  movie: "Movies",
  tv: "TV",
  anime: "Anime",
  manga: "Manga",
  book: "Books",
  game: "Games",
};
const kinds = Object.keys(labels) as Kind[];
type Genre = { id: number; name: string };
type Movie = {
  id: number;
  title?: string;
  name?: string;
  poster_path?: string;
  genre_ids?: number[];
  release_date?: string;
  first_air_date?: string;
};
type Ani = {
  id: number;
  title: { english?: string; romaji: string };
  coverImage: { large: string };
  genres: string[];
  startDate: { year: number; month: number; day: number };
};
type Book = {
  key: string;
  title: string;
  cover_i?: number;
  subject?: string[];
  first_publish_year?: number;
  publish_date?: string[];
};
function distinctReleases(rows: Result[]){
  const signature=(r:Result)=>titleKey(r)+"|"+r.date;
  const anime=new Map(rows.filter(r=>r.type==="anime"&&r.date).map(r=>[signature(r),r]));
  return rows.filter(r=>r.type!=="tv"||!anime.has(signature(r))).map(r=>{
    if(r.type!=="anime")return r;
    const tv=rows.find(t=>t.type==="tv"&&signature(t)===signature(r));
    return tv ? {...r,tags:Array.from(new Set([...(r.tags??[]),...(tv.tags??[])]))}:r;
  });
}
const key = (r: Result) => r.type + (r.bookKey || r.id || titleKey(r));
const control =
  "bg-neutral-900 border border-white/15 rounded-xl px-3 py-2 w-full text-base min-h-11";
function Discovery({
  items,
  add,
  mode,
  round,
}: {
  items: MediaItem[];
  add: (r: Result) => void;
  mode: string;
  round: number;
}) {
  const lookup = React.useMemo(() => libraryLookup(items), [items]);
  const picks = mode === "For you",
    releases = mode === "Releases";
  const [kind, select] = useState<Kind | "all">(
    mode === "Browse" ? "movie" : "all",
  );
  const [sort, order] = useState("popularity.desc"),
    [from, start] = useState(""),
    [to, end] = useState("");
  const [period, range] = useState("next"),
    [page, turn] = useState(1),
    [selectedGenres, filter] = useState<number[]>([]),
    [matchAll, setMatchAll] = useState(false);
  const genre=selectedGenres.join(matchAll ? "," : "|");
  const genreCache=useRef(new Map<Kind,Genre[]>());
  const [genres, options] = useState<Genre[]>([]),
    [similar, choose] = useState("");
  const [rows, show] = useState<Result[]>([]),
    [status, message] = useState(""),
    [busy, loading] = useState(false);
  const catalogPage = useRef(1);
  const [revision,refresh]=useState(0);
  const fetched=useRef(0);
  useEffect(()=>{
    if(picks)return;
    const check=()=>{
      if(!document.hidden && navigator.onLine && Date.now()-fetched.current>300000){
        cache.current.clear();refresh(n=>n+1);
      }
    };
    document.addEventListener("visibilitychange",check);
    window.addEventListener("online",check);
    return ()=>{document.removeEventListener("visibilitychange",check);window.removeEventListener("online",check)};
  },[picks]);
  const cache = useRef(new Map<string, Result[]>());
  const pool = useRef<Result[]>([]);
  const rankedPool=useRef<{items:MediaItem[];rows:Result[]}|null>(null);
  const [available, setAvailable] = useState<Result[]>([]);
  const history = useRef(new Set<string>());
  const [extras, extra] = useState<Result[]>([]);
  const usedExtra = useRef(new Set<string>());
  const [dice, die] = useState<Kind | "all">("all");
  const [hint, tell] = useState("");
  const [caption, label] = useState("");
  const oldRound = useRef(round);
  useEffect(() => {
    if (picks && round !== oldRound.current) {
      turn((n) => Math.min(500, Math.max(cache.current.size, n) + 1));
      oldRound.current = round;
    }
  }, [round, picks]);
  const extraPage = useRef(2);
  const activeExtra = useRef<AbortController | null>(null);
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    activeExtra.current?.abort();
    setRolling(false);
    return () => activeExtra.current?.abort();
  }, [page, kind, similar, dice]);
  async function more(random: boolean) {
    const uniqueTitles = new Set<string>();
    const accept = (rows: Result[]) =>
      rows.filter(
        (r) =>
          (random
            ? dice === "all" || dice === r.type
            : r.type === "movie" || r.type === "tv") &&
          !history.current.has(titleKey(r)) &&
          !usedExtra.current.has(titleKey(r)) &&
          !lookup(r) &&
          !uniqueTitles.has(titleKey(r)) &&
          uniqueTitles.add(titleKey(r)),
      );
    let eligible = accept(available);
    if (
      (!random && eligible.length < 8) ||
      (random && !eligible.length && (dice === "movie" || dice === "tv"))
    ) {
      const controller = new AbortController();
      activeExtra.current = controller;
      setRolling(true);
      tell("Finding new titles…");
      try {
        const { data } = await supabase.auth.getSession();
        const next = Math.max(catalogPage.current, extraPage.current);
        extraPage.current = next + 1;
        const formats: Kind[] =
          random && dice !== "all" ? [dice] : ["movie", "tv"];
        const found = await Promise.all(
          formats.map(async (type) => {
            try {
              const json = await catalogJSON(data.session?.user?.id || "",
                "/api/stack-catalog/discover/" +
                  type +
                  "?page=" +
                  next +
                  "&lte=" +
                  day(0),
                {
                  headers: {
                    Authorization: "Bearer " + data.session?.access_token,
                  },
                  signal: AbortSignal.any([
                    controller.signal,
                    AbortSignal.timeout(5500),
                  ]),
                },
              );
              return (json.results as Movie[]).map((m): Result => ({
                type,
                id: m.id,
                title: m.name || m.title || "Untitled",
                date: m.release_date || m.first_air_date,
                posterUrl: m.poster_path
                  ? "https://image.tmdb.org/t/p/w342" + m.poster_path
                  : undefined,
              }));
            } catch {
              return [];
            }
          }),
        );
        if (controller.signal.aborted) return;
        const fresh = accept(found.flat());
        eligible = eligible.concat(fresh);
        setAvailable((old) => old.concat(fresh));
      } catch {
        if (controller.signal.aborted) return;
      } finally {
        if (!controller.signal.aborted) setRolling(false);
      }
    }
    if (!eligible.length) {
      extra([]);
      tell("No unseen matches left. Try the next page.");
      return;
    }
    const batch = random
      ? [eligible[Math.floor(Math.random() * eligible.length)]]
      : eligible.slice(0, 8);
    batch.forEach((r) => usedExtra.current.add(titleKey(r)));
    extra(batch);
    tell("");
    label(random ? "Random pick" : "More movie & TV picks");
  }
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
    if(!picks || !pool.current.length)return;
    if (!Array.from(cache.current.values()).some(cards=>cards.some(r=>lookup(r)))) return;
    const timer=setTimeout(()=>{
    const ranked=rank(pool.current,items);
    rankedPool.current={items,rows:ranked};
    const focus=items.find(i=>i.id===similar);
    const candidates=focus ? rank(pool.current,items,focus) : ranked;
    const seen=new Set([...history.current,...usedExtra.current]);
    const replacements=nextEight(candidates.filter(r=>kind==="all"||r.type===kind),seen,kind==="all");
    for(const [id,cards] of cache.current){
      const kept=cards.filter(r=>!lookup(r));
      if(kept.length===cards.length)continue;
      const batch=kept.concat(replacements.splice(0,cards.length-kept.length));
      batch.forEach(r=>history.current.add(titleKey(r)));
      cache.current.set(id,batch);
      if(id===String(page))show(batch);
    }
    },180);
    return ()=>clearTimeout(timer);
  }, [items, picks, kind, similar, page, lookup]);
  useEffect(() => {
    history.current.clear();
    cache.current.clear();
    catalogPage.current = 1;
    extraPage.current = 2;
    pool.current = [];
    rankedPool.current=null;
    usedExtra.current.clear();
    setAvailable([]);
    turn(1);
  }, [kind, sort, from, to, genre, period, similar]);
  useEffect(() => {
    extra([]);
    tell("");
    const cached = cache.current.get(String(page));
    if (cached) {
      show(cached);
      message("");
      loading(false);
      return;
    }
    function take(list: MediaItem[], focus?: MediaItem, ranked?: Result[]) {
      if (!pool.current.length) return false;
      if(!ranked && !focus && kind==="all" && rankedPool.current?.items===list){
        ranked=rankedPool.current.rows.filter(r=>!usedExtra.current.has(titleKey(r)));
      }
      const chosen = ranked ? [] : pool.current.filter(
        (r) =>
          (kind === "all" || r.type === kind) &&
          !usedExtra.current.has(titleKey(r)),
      );
      const seen = new Set(history.current);
      const batch = nextEight(ranked ?? rank(chosen, list, focus), seen, kind === "all");
      if (batch.length === 8) {
        history.current = seen;
        cache.current.set(String(page), batch);
        show(batch);
        message("");
        loading(false);
        return true;
      }
      return false;
    }
    if (
      picks &&
      take(
        latest.current,
        latest.current.find((i) => i.id === similar),
      )
    )
      return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function run() {
      let list = latest.current,
        focus = list.find((i) => i.id === similar);
      const today = day(0);
      const requestPage = picks ? catalogPage.current : page;
      const gte = releases
        ? day(period === "next" ? 0 : -90)
        : (from || "1870") + "-01-01";
      const lte = releases
        ? day(period === "past" ? -1 : 90)
        : to
          ? to + "-12-31"
          : today;
      if (gte > lte || ![gte, lte].every((d) => /^\d{4}-\d\d-\d\d$/.test(d))) {
        message("Enter a valid four-digit year range.");
        loading(false);
        return;
      }
      const { data } = await supabase.auth.getSession();
      async function get(url: string, init: RequestInit = {}) {
        return catalogJSON(data.session?.user?.id || "", url, {
          ...init,
          signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(picks ? 5500 : 12000),
          ]),
        });

      }
      const tmdb = (path: string) =>
        get("/api/stack-catalog/" + path, {
          headers: { Authorization: "Bearer " + data.session?.access_token },
        });
      async function source(type: Kind): Promise<Result[]> {
        const params = new URLSearchParams({
          gte,
          lte,
          page: String(requestPage),
          sort_by: sort,
        });
        if (type === "movie" || type === "tv") {
          if (genre && type === kind) params.set("with_genres", genre);
          function cards(data: Movie[], reason?: string): Result[] {
            return data.map((r) => ({
              type,
              id: r.id,
              title: r.title || r.name || "Untitled",
              date: r.release_date || r.first_air_date,
              reason,
              tags: names
                .filter((g) => r.genre_ids?.includes(g.id))
                .map((g) => g.name),
              posterUrl: r.poster_path
                ? "https://image.tmdb.org/t/p/w342" + r.poster_path
                : undefined,
            }));
          }
          const seeds = !picks ? [] : (focus ? [focus] : list)
            .filter(
              (i) => i.type === type && i.tmdbId && (focus || weight(i) > 0),
            )
            .sort((a, b) => weight(b) - weight(a));
          const seed = seeds[oldRound.current % seeds.length];
          const [meta, rec, res] = await Promise.all([
            genreCache.current.has(type)
              ? {genres:genreCache.current.get(type)}
              : tmdb("genre/" + type + "/list").catch(() => null),
            picks && seed
              ? tmdb(type + "/" + seed.tmdbId + "/recommendations").catch(
                  () => null,
                )
              : null,
            tmdb("discover/" + type + "?" + params).catch(() => null),
          ]);
          const names: Genre[] = meta?.genres || [];
          if (!signal.aborted && names.length) {
            genreCache.current.set(type,names);
            if (kind === type) options(names);
          }
          if (!res && !rec) throw Error();
          return [
            ...(rec ? cards(rec.results, "Similar to " + seed.title) : []),
            ...cards(res?.results || []),
          ];
        }
        if (type === "game") {
          if (gte < "1970-01-01") params.set("gte", "1970-01-01");
          const data = await get(
            "/api/igdb/search?" + params + "&sort=" + sort,
          );
          return data.results.map(
            (g: {
              id: number;
              name: string;
              genres: string[];
              coverUrl: string;
              date: string;
            }) => ({
              type,
              id: g.id,
              title: g.name,
              tags: g.genres,
              posterUrl: g.coverUrl,
              date: g.date,
            }),
          );
        }
        if (type === "book") {
          const q = new URLSearchParams({
            q:
              "first_publish_year:[" +
              gte.slice(0, 4) +
              " TO " +
              lte.slice(0, 4) +
              "]",
            fields: releases
              ? "key,title,subject,cover_i,first_publish_year,publish_date"
              : "key,title,subject,cover_i,first_publish_year",
            limit: releases ? "100" : "30",
            page: String(requestPage),
            sort:
              sort === "newest"
                ? "new"
                : sort === "rating"
                  ? "rating"
                  : "readinglog",
          });
          if (picks) {
            q.set("q", "language:eng AND subject:fiction");
            q.set("sort", "readinglog");
            q.set("limit", "40");
          }
          const data = await get("https://openlibrary.org/search.json?" + q);
          return data.docs.map((b: Book) => {
            const stamp = (b.publish_date || [])
              .filter((v) => /\d{4}-\d\d-\d\d|[a-z]+ \d{1,2},? \d{4}/i.test(v))
              .map((v) => Date.parse(v))
              .filter(Number.isFinite)
              .sort((a, b) => a - b)[0];
            return {
              type,
              id: 0,
              bookKey: b.key,
              title: b.title,
              tags: b.subject?.filter(t=>!/^nyt:/i.test(t)).slice(0, 6),
              posterUrl: b.cover_i
                ? "https://covers.openlibrary.org/b/id/" + b.cover_i + "-M.jpg"
                : undefined,
              year: String(b.first_publish_year || ""),
              date: Number.isFinite(stamp)
                ? new Date(stamp).toISOString().slice(0, 10)
                : undefined,
            };
          });
        }
        const variables = {
          page: requestPage,
          type: type.toUpperCase(),
          lo: Number(gte.replaceAll("-", "")) - 1,
          hi: Number(lte.replaceAll("-", "")) + 1,
          sort:
            sort === "newest"
              ? "START_DATE_DESC"
              : sort === "rating"
                ? "SCORE_DESC"
                : "POPULARITY_DESC",
        };
        const query =
          "query($page:Int,$type:MediaType,$lo:FuzzyDateInt,$hi:FuzzyDateInt,$sort:[MediaSort]){Page(page:$page,perPage:30){media(type:$type,startDate_greater:$lo,startDate_lesser:$hi,sort:$sort,isAdult:false){id title{english romaji} coverImage{large} genres startDate{year month day}}}}";
        const json = await get("https://graphql.anilist.co", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query, variables }),
        });
        return json.data.Page.media.map((i: Ani) => ({
          type,
          id: i.id,
          title: i.title.english || i.title.romaji,
          posterUrl: i.coverImage.large,
          tags: i.genres,
          date:
            i.startDate.day && i.startDate.month
              ? [i.startDate.year, i.startDate.month, i.startDate.day]
                  .map((n) => String(n).padStart(2, "0"))
                  .join("-")
              : undefined,
        }));
      }
      const selected = picks || kind === "all" ? kinds : [kind];
      const early = new Map<string,Result>();
      const dataSets = await Promise.allSettled(selected.map(async type => {
        const cards = await source(type);
        if (!signal.aborted && !picks && selected.length > 1) {
          for (const r of cards) {
            if (releases && (!r.date || r.date < gte || r.date > lte)) continue;
            early.set(key(r),r);
          }
          if (early.size) {
            const visible = [...early.values()];
            if (releases) visible.sort((a,b)=>a.date!.localeCompare(b.date!));
            show(releases?distinctReleases(visible):visible);
            message("");
          }
        }
        return cards;
      }));
      if (signal.aborted) return;
      list=latest.current;
      focus=list.find(i=>i.id===similar);
      const failed = selected.filter(
        (_, n) => dataSets[n].status === "rejected",
      );
      const unique = new Map<string, Result>();
      for (const group of dataSets)
        if (group.status === "fulfilled")
          for (const r of group.value) {
            if (releases && (!r.date || r.date < gte || r.date > lte)) continue;
            if (!unique.has(key(r))) unique.set(key(r), r);
          }
      let result = [...unique.values()];
      if (releases) result=distinctReleases(result).sort((a, b) => a.date!.localeCompare(b.date!));
      if (picks) {
        const known=libraryLookup(list);
        const combined = new Map(
          pool.current.map((r) => [titleKey(r) + r.type, r]),
        );
        for (const r of result) combined.set(titleKey(r) + r.type, r);
        for (const k of ["book", "game"] as const) {
          const enough =
            result.filter(
              (r) =>
                r.type === k &&
                !known(r) &&
                !history.current.has(titleKey(r)),
            ).length >= 8;
          if (!enough)
            for (const r of standby(k))
              if (!combined.has(titleKey(r) + k))
                combined.set(titleKey(r) + k, r);
        }
        catalogPage.current = Math.min(500, requestPage + 1);
        pool.current = [...combined.values()];
        const ranked = rank(pool.current, list);
        rankedPool.current={items:list,rows:ranked};
        setAvailable(ranked);
        const reuse = !focus && kind === "all" && !usedExtra.current.size ? ranked : undefined;
        if (take(list, focus, reuse)) return;
        const candidates = pool.current.filter(
          (r) =>
            (kind === "all" || r.type === kind) &&
            !usedExtra.current.has(titleKey(r)),
        );
        result = nextEight(
          reuse ?? rank(candidates, list, focus),
          history.current,
          kind === "all",
        );
      }
      if(result.length&&(!failed.length||picks)){
        if(!picks&&cache.current.size>=12)cache.current.delete(cache.current.keys().next().value!);
        cache.current.set(String(page),result);
      }
      fetched.current=Date.now();
      show(result);
      message(
        [
          failed.length
            ? "Unavailable: " + failed.map((t) => labels[t]).join(", ")
            : "",
          result.length ? "" : "No matches on this page.",
        ]
          .filter(Boolean)
          .join(" · "),
      );
      loading(false);
    }
    loading(true);
    if(!cache.current.size && !revision)show([]);
    message("");
    const timer = setTimeout(
      () =>
        run().catch(() => {
          if (!signal.aborted) {
            message("Catalog unavailable.");
            loading(false);
          }
        }),
      from || to ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    revision,mode,
    kind,
    sort,
    from,
    to,
    period,
    page,
    genre,
    similar,
    picks,
    releases,
  ]);
  const similarOptions = React.useMemo(() => picks ? items.map(i =>
    <option key={i.id} value={i.id}>{i.title} · {labels[i.type]}</option>) : null, [picks,items]);
  const grid = (cards: Result[]) => (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
      {cards.map((r,index) => {
        const found = lookup(r);
        return (
          <article
            key={key(r)}
            className="flex flex-col rounded-2xl overflow-hidden border border-white/10 bg-black/20"
          >
            <div className="aspect-[2/3] bg-white/5">
              {r.posterUrl && (
                <Image unoptimized width={342} height={513}
                  loading={index<2?"eager":"lazy"} decoding="async"
                  alt=""
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    e.currentTarget.hidden=true;
                    e.currentTarget.parentElement?.querySelector("span")?.removeAttribute("hidden");
                  }}
                  src={r.posterUrl}
                />
              )}
              <span hidden={!!r.posterUrl} className="grid place-items-center h-full p-3 text-center bg-gradient-to-br from-emerald-950 to-slate-900">
                  {r.title}
                </span>
            </div>
            <div className="flex flex-col flex-1 gap-2 p-3">
              <strong className="text-sm line-clamp-2">{r.title}</strong>
              <span className="text-xs text-neutral-400">
                {labels[r.type]} · {r.date || r.year || "Undated"}
              </span>
              <span className="text-xs line-clamp-2">
                {r.reason || r.tags?.join(" · ")}
              </span>
              <button
                disabled={!!found}
                className="mt-auto rounded-xl min-h-11 text-sm bg-emerald-500/15"
                onClick={() => add(r)}
              >
                {found ? found.status.replace("_", " ") : "+ Planned"}
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
  return (
    <section className="stack-surface rounded-3xl p-4 space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <label>
          Format
          <select
            className={control}
            aria-label="Format"
            value={kind}
            onChange={(e) => {
              select(e.target.value as typeof kind);
              filter([]);
              options(genreCache.current.get(e.target.value as Kind) ?? []);
            }}
          >
            {mode !== "Browse" && <option value="all">All formats</option>}
            {kinds.map((t) => (
              <option key={t} value={t}>
                {labels[t]}
              </option>
            ))}
          </select>
        </label>
        {releases ? (
          <label>
            Release window
            <select
              className={control}
              value={period}
              onChange={(e) => range(e.target.value)}
            >
              <option value="both">Past + next 90 days</option>
              <option value="past">Past 90 days</option>
              <option value="next">Next 90 days</option>
            </select>
          </label>
        ) : picks ? (
          <label className="col-span-2">
            Similar to
            <select
              className={control}
              value={similar}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">My entire library</option>
              {similarOptions}
            </select>
          </label>
        ) : (
          <>
            <label>
              Sort
              <select
                className={control}
                value={sort}
                onChange={(e) => order(e.target.value)}
              >
                <option value="popularity.desc">Popular</option>
                {(kind === "movie" || kind === "tv") && (
                  <option value="vote_count.desc">Most votes</option>
                )}
                <option value="rating">Top rated</option>
                <option value="newest">Newest</option>
              </select>
            </label>
            <label>
              From year
              <input
                className={control}
                inputMode="numeric"
                maxLength={4}
                placeholder="1870"
                value={from}
                onChange={(e) => start(e.target.value)}
              />
            </label>
            <label>
              Through year
              <input
                className={control}
                inputMode="numeric"
                maxLength={4}
                placeholder="Today"
                value={to}
                onChange={(e) => end(e.target.value)}
              />
            </label>
            {(kind === "movie" || kind === "tv") && genres.length > 0 && (
              <details className="col-span-full min-w-0 rounded-xl border border-white/15 bg-black/20 px-3">
                <summary className="cursor-pointer py-3 text-sm font-medium">
                  Genres · {selectedGenres.length ? genres.filter(g=>selectedGenres.includes(g.id)).map(g=>g.name).join(", ") : "All genres"}
                </summary>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-2">
                  <div className="flex gap-1" role="group" aria-label="Match genres">
                    {[false,true].map(all=>(
                      <button key={String(all)} type="button" aria-pressed={matchAll===all}
                        onClick={()=>setMatchAll(all)}
                        className={"min-h-11 rounded-lg px-3 font-semibold "+(matchAll===all?"bg-emerald-300 text-emerald-950":"bg-white/10 text-white")}>
                        {all?"Match all":"Match any"}
                      </button>
                    ))}
                  </div>
                  <button type="button" disabled={!selectedGenres.length} onClick={()=>filter([])} className="min-h-11 px-2 underline">Clear genres</button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 pb-3" role="group" aria-label="Genres">
                  {genres.map(g=>{
                    const active=selectedGenres.includes(g.id);
                    return <button type="button" key={g.id} aria-pressed={active}
                      onClick={()=>filter(prev=>prev.includes(g.id)?prev.filter(id=>id!==g.id):[...prev,g.id].sort((a,b)=>a-b))}
                      className={"min-h-11 text-sm px-2 py-2 rounded-xl border text-left "+(active?"border-emerald-200 bg-emerald-300 text-emerald-950 font-semibold":"border-white/20 bg-neutral-900 text-white")}>
                      {active&&<span aria-hidden="true">✓ </span>}{g.name}
                    </button>
                  })}
                </div>
              </details>
            )}
          </>
        )}
      </div>
      <div role="status" className="text-xs text-neutral-400">
        {status}
      </div>
      {busy&&!rows.length&&<div className="catalog-wait grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4" aria-hidden="true">
        {Array.from({length:8},(_,i)=><div key={i} className="aspect-[2/3] rounded-xl bg-white/10"/>)}
      </div>}
      {grid(picks ? rows.filter(r=>!lookup(r)) : rows)}
      <div className="flex justify-center items-center gap-4">
        <button
          disabled={busy || page === 1}
          className="p-3"
          onClick={() => turn(page - 1)}
        >
          Previous
        </button>
        {page}
        <button
          disabled={busy || page >= 500}
          className="p-3"
          onClick={() => turn(page + 1)}
        >
          Next
        </button>
      </div>
      {picks && (
        <details className="ui-fold">
          <summary>Random & extra picks</summary>
          <div className="grid grid-cols-2 sm:grid-cols-3 items-end gap-3 mt-3">
            <label className="text-xs">
              Random format
              <select
                className={control}
                aria-label="Random format"
                value={dice}
                onChange={(e) => die(e.target.value as typeof dice)}
              >
                <option value="all">All formats</option>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {labels[k]}
                  </option>
                ))}
              </select>
            </label>
            <button
              className={control}
              disabled={busy || rolling}
              onClick={() => more(true)}
            >
              🎲 Random
            </button>
            <button
              className={control + " col-span-2 sm:col-span-1"}
              disabled={busy || rolling}
              onClick={() => more(false)}
            >
              More movie &amp; TV picks
            </button>
          </div>
          <div role="status">{hint || (extras.length ? caption : "")}</div>
          <div key={extras.map(key).join(",")} className={extras.length?"stack-pick w-full":""}>{grid(extras)}</div>
        </details>
      )}
    </section>
  );
}

export default React.memo(Discovery);
