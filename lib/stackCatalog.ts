import { supabase } from "./supabaseClient";

async function requestMovieData(url: URL, signal?:AbortSignal) {
  const {data, error} = await supabase.auth.getSession();
  if (error || !data.session) throw new Error("Sign in to search for movies and TV.");
  return fetch(url.pathname + url.search, {
    headers: {Authorization: "Bearer " + data.session.access_token},
    signal: signal ?? AbortSignal.timeout(18000)
  });
}

type TmdbSearchResult = {
  results?: Array<{ id: number; original_title?:string; original_name?:string; title?: string; name?: string; release_date?: string; first_air_date?: string }>;
};

type TmdbGenre = { name: string };

type TmdbDetailsResult = {
  first_air_date?: string; release_date?: string;
  poster_path?: string | null;
  runtime?: number | null;
  episode_run_time?: number[] | null;
  genres?: TmdbGenre[] | null;
  number_of_episodes?: number | null;
};

type TmdbRecommendationsResult = {
  results?: Array<{ id: number; title?: string; name?: string }>;
};

type TmdbDiscoverResult = {
  results?: Array<{
    id: number;
    title?: string;
    name?: string;
    poster_path?: string | null;
    overview?: string;
    release_date?: string;
    first_air_date?: string;
    genre_ids?: number[];
  }>;
  total_pages?: number;
};

type TmdbTrendingResult = {
  results?: Array<{ id: number; title?: string; name?: string }>;
};

type TmdbGenreListResult = { genres?: Array<{ id: number; name: string }> };

export async function tmdbSearch(title: string, type: "movie" | "tv",signal?:AbortSignal): Promise<TmdbSearchResult> {
  const url = new URL(`/api/stack-catalog/search/${type}`,window.location.origin);
  url.searchParams.set("query", title);
  url.searchParams.set("include_adult", "false");

  const res = await requestMovieData(url,signal);
  if (!res.ok) throw new Error(`TMDB search failed (${res.status}).`);
  return (await res.json()) as TmdbSearchResult;
}

export async function tmdbDetails(id: number, type: "movie" | "tv"): Promise<TmdbDetailsResult> {
  const url = new URL(`/api/stack-catalog/${type}/${id}`,window.location.origin);

  const res = await requestMovieData(url);
  if (!res.ok) throw new Error(`TMDB details failed (${res.status}).`);
  return (await res.json()) as TmdbDetailsResult;
}

export async function tmdbRecommendations(id: number, type: "movie" | "tv"): Promise<TmdbRecommendationsResult> {
  const url = new URL(`/api/stack-catalog/${type}/${id}/recommendations`,window.location.origin);

  const res = await requestMovieData(url);
  if (!res.ok) throw new Error(`TMDB recommendations failed (${res.status}).`);
  return (await res.json()) as TmdbRecommendationsResult;
}

export async function tmdbDiscoverRandom(type: "movie" | "tv") {
  const page = 1 + Math.floor(Math.random() * 500);

  const url = new URL(`/api/stack-catalog/discover/${type}`,window.location.origin);
  url.searchParams.set("include_adult", "false");
  url.searchParams.set("page", String(page));
  url.searchParams.set("sort_by", "popularity.desc");

  const res = await requestMovieData(url);
  if (!res.ok) throw new Error(`TMDB discover failed (${res.status}).`);
  const json = (await res.json()) as TmdbDiscoverResult;

  const list = (json.results ?? []).filter((x) => x && x.id);
  if (!list.length) throw new Error("TMDB discover returned no results.");

  const picked = list[Math.floor(Math.random() * list.length)];
  const title = (picked.title || picked.name || "").trim();
  const posterUrl = picked.poster_path
    ? `https://image.tmdb.org/t/p/w500${picked.poster_path}`
    : undefined;

  return { title, tmdbId: picked.id, tmdbType: type, posterUrl };
}

export async function tmdbTrending(mediaType: "movie" | "tv"): Promise<TmdbTrendingResult> {
  const url = new URL(`/api/stack-catalog/trending/${mediaType}/week`,window.location.origin);

  const res = await requestMovieData(url);
  if (!res.ok) throw new Error(`TMDB trending failed (${res.status}).`);
  return (await res.json()) as TmdbTrendingResult;
}

export async function tmdbGenreList(type: "movie" | "tv"): Promise<Array<{ id: number; name: string }>> {
  const url = new URL(`/api/stack-catalog/genre/${type}/list`,window.location.origin);

  const res = await requestMovieData(url);
  if (!res.ok) throw new Error(`TMDB genre list failed (${res.status}).`);

  const json = (await res.json()) as TmdbGenreListResult;
  return Array.isArray(json.genres) ? json.genres : [];
}

export async function tmdbDiscoverByGenres(type: "movie" | "tv", genreIds: number[]) {
  const page = 1 + Math.floor(Math.random() * 50);

  const url = new URL(`/api/stack-catalog/discover/${type}`,window.location.origin);
  url.searchParams.set("include_adult", "false");
  url.searchParams.set("sort_by", "vote_count.desc");
  url.searchParams.set("page", String(page));

  if (genreIds.length) url.searchParams.set("with_genres", genreIds.join(","));

  const res = await requestMovieData(url);
  if (!res.ok) throw new Error(`TMDB discover-by-genres failed (${res.status}).`);

  const json = (await res.json()) as TmdbDiscoverResult;
  return (json.results ?? []).filter((x) => x && x.id);
}