import { createClient } from "@supabase/supabase-js";
import { catalogURL } from "@/lib/catalogURL";

export async function GET(req: Request) {
  const url = catalogURL(new URL(req.url));
  if (!url) return new Response(null, { status: 400 });
  const key = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_KEY;
  if (!key) return new Response(null, { status: 503 });
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Bearer "))
    return new Response(null, { status: 401 });
  try {
    const client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
    const { data, error } = await client.auth.getUser(header.slice(7));
    if (error || !data.user) return new Response(null, { status: 401 });
    url.searchParams.set("api_key", key);
    const result = await fetch(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!result.ok) return new Response(null, { status: result.status });
    const payload = await result.json();
    if (url.searchParams.has("append_to_response")) {
      const first = Number(new URL(req.url).searchParams.get("seasonStart"));
      const seasons = (payload.seasons ?? [])
        .filter(
          (s: { season_number: number }) =>
            s.season_number >= first && s.season_number < first + 5,
        )
        .sort(
          (a: { season_number: number }, b: { season_number: number }) =>
            a.season_number - b.season_number,
        );
      const episodes: number[] = [],
        dates: string[] = [];
      for (const season of seasons) {
        const rows = payload["season/" + season.season_number]?.episodes;
        if (!rows && season.episode_count)
          return new Response(null, { status: 502 });
        for (const episode of rows || []) {
          if (
            episode.air_date &&
            episode.air_date > new Date().toISOString().slice(0, 10)
          )
            continue;
          episodes.push(episode.runtime || 0);
          dates.push(episode.air_date || "");
        }
      }
      return Response.json(
        {
          episodes,
          dates,
          runtime: payload.episode_run_time?.[0],
          more: payload.seasons?.some(
            (s: { season_number: number }) => s.season_number >= first + 5,
          ),
        },
        {
          headers: {
            "Cache-Control": "private, max-age=86400",
            Vary: "Authorization",
          },
        },
      );
    }
    return Response.json(payload, {
      headers: {
        "Cache-Control": "private, max-age=300",
        Vary: "Authorization",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
