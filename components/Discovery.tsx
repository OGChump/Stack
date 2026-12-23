"use client";
import React, { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { MediaItem } from "./StackApp";
import {
  day,
  matches,
  rank,
  weight,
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
const key = (r: Result) => r.type + (r.bookKey || r.id);
const control =
  "bg-neutral-900 border border-white/15 rounded-xl px-3 py-2 w-full text-base min-h-11";
export default function Discovery({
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
  const picks = mode === "For you",
    releases = mode === "Releases";
  const [kind, select] = useState<Kind | "all">(
    mode === "Browse" ? "movie" : "all",
  );
  const [sort, order] = useState("popularity.desc"),
    [from, start] = useState(""),
    [to, end] = useState("");
  const [period, range] = useState("both"),
    [page, turn] = useState(1),
    [genre, filter] = useState("");
  const [genres, options] = useState<Genre[]>([]),
    [similar, choose] = useState("");
  const [rows, show] = useState<Result[]>([]),
    [status, message] = useState(""),
    [busy, loading] = useState(false);
  const history = useRef(new Set<string>());
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  }, [items]);
  useEffect(() => {
    history.current.clear();
    turn(1);
  }, [kind, sort, from, to, genre, period, similar]);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    async function run() {
      const list = latest.current,
        focus = list.find((i) => i.id === similar);
      const today = day(0);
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
        const res = await fetch(url, {
          ...init,
          signal: AbortSignal.any([signal, AbortSignal.timeout(13000)]),
        });
        if (!res.ok) throw Error();
        return res.json();
      }
      const tmdb = (path: string) =>
        get("/api/stack-catalog/" + path, {
          headers: { Authorization: "Bearer " + data.session?.access_token },
        });
      async function source(type: Kind): Promise<Result[]> {
        const params = new URLSearchParams({
          gte,
          lte,
          page: String(page),
          sort_by: sort,
        });
        if (type === "movie" || type === "tv") {
          const names: Genre[] =
            (await tmdb("genre/" + type + "/list")).genres || [];
          if (!signal.aborted && kind === type) options(names);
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
          const seeds = (focus ? [focus] : list)
            .filter(
              (i) => i.type === type && i.tmdbId && (focus || weight(i) > 0),
            )
            .sort((a, b) => weight(b) - weight(a));
          const seed = seeds[round % seeds.length];
          const rec =
            picks && seed
              ? await tmdb(type + "/" + seed.tmdbId + "/recommendations").catch(
                  () => null,
                )
              : null;
          const res = await tmdb("discover/" + type + "?" + params);
          return [
            ...(rec ? cards(rec.results, "Similar to " + seed.title) : []),
            ...cards(res.results),
          ];
        }
        if (type === "game") {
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
            fields: "key,title,subject,cover_i,first_publish_year,publish_date",
            limit: releases ? "100" : "30",
            page: String(page),
            sort:
              sort === "newest"
                ? "new"
                : sort === "rating"
                  ? "rating"
                  : "readinglog",
          });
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
              tags: b.subject?.slice(0, 6),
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
          page,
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
      const selected = kind === "all" ? kinds : [kind];
      const dataSets = await Promise.allSettled(selected.map(source));
      if (signal.aborted) return;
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
      if (releases) result.sort((a, b) => a.date!.localeCompare(b.date!));
      if (picks) {
        const ranked = rank(result, list, focus);
        result = ranked.filter((r) => !history.current.has(key(r)));
        if (!result.length) {
          history.current.clear();
          result = ranked;
        }
        result = result.slice(0, 12);
        result.forEach((r) => history.current.add(key(r)));
      }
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
    show([]);
    message("Loading…");
    const timer = setTimeout(
      () =>
        run().catch(() => {
          if (!signal.aborted) {
            message("Catalog unavailable.");
            loading(false);
          }
        }),
      250,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    mode,
    round,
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
  return (
    <section className="stack-surface rounded-3xl p-4 space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <label>
          Format
          <select
            className={control}
            value={kind}
            onChange={(e) => {
              select(e.target.value as typeof kind);
              filter("");
              options([]);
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
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title} · {labels[i.type]}
                </option>
              ))}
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
            {(kind === "movie" || kind === "tv") && (
              <label>
                Genre
                <select
                  className={control}
                  value={genre}
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="">All genres</option>
                  {genres.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
      </div>
      <div role="status" className="text-xs text-neutral-400">
        {status}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {rows.map((r) => {
          const found = items.find((i) => matches(i, r));
          return (
            <article
              key={key(r)}
              className="flex flex-col rounded-2xl overflow-hidden border border-white/10 bg-black/20"
            >
              <div className="aspect-[2/3] bg-white/5">
                {r.posterUrl ? (
                  <img
                    loading="lazy"
                    alt=""
                    className="w-full h-full object-cover"
                    src={r.posterUrl}
                  />
                ) : (
                  "No cover"
                )}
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
    </section>
  );
}
