import { createClient } from "@supabase/supabase-js";
import { catalogURL } from "@/lib/catalogURL";

export async function GET(req: Request) {
  const url = catalogURL(new URL(req.url));
  if (!url) return new Response(null,{status:400});
  const key = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_KEY;
  if (!key) return new Response(null,{status:503});
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return new Response(null,{status:401});
  try {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: {persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
      });
    const {data, error} = await client.auth.getUser(header.slice(7));
    if (error || !data.user) return new Response(null,{status:401});
    url.searchParams.set("api_key",key);
    const result = await fetch(url, {redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
    if (!result.ok) return new Response(null,{status:result.status});
    return Response.json(await result.json(),{headers:{"Cache-Control":"private, max-age=300","Vary":"Authorization"}});
  } catch {
    return new Response(null,{status:502});
  }
}
