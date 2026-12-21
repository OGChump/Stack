export function catalogURL(input: URL) {
  const path = input.pathname.replace(/^\/api\/stack-catalog\//,"");
  if (!/^(?:collection\/[1-9]\d{0,11}|(?:movie|tv)\/[1-9]\d{0,11}(?:\/recommendations)?|(?:search|discover)\/(?:movie|tv)|genre\/(?:movie|tv)\/list|trending\/(?:movie|tv)\/week)$/.test(path)) return null;
  const url = new URL("https://api.themoviedb.org/3/" + path);
  const params = input.searchParams;
  if (path.startsWith("search/")) {
    const title = params.get("query")?.trim();
    if (!title || title.length > 500) return null;
    url.searchParams.set("query",title);
    url.searchParams.set("include_adult","false");
  }
  if (path.startsWith("discover/")) {
    const page = Number(params.get("page") || 1);
    if (!Number.isInteger(page) || page < 1 || page > 500) return null;
    url.searchParams.set("page",String(page));
    url.searchParams.set("include_adult","false");
    url.searchParams.set("sort_by",params.get("sort_by")==="vote_count.desc"?"vote_count.desc":"popularity.desc");
    if(params.get("upcoming")==="1"){
      const date=path.endsWith("movie")?"primary_release_date":"first_air_date";
      url.searchParams.set(date+".gte",new Date().toISOString().slice(0,10));
      url.searchParams.set(date+".lte",new Date(Date.now()+90*86400000).toISOString().slice(0,10));
    }
    const genres = params.get("with_genres");
    if (genres) {
      if (!/^\d{1,9}(,\d{1,9}){0,10}$/.test(genres)) return null;
      url.searchParams.set("with_genres",genres);
    }
  }
  return url;
}
