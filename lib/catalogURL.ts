export function catalogURL(input: URL) {
  const path = input.pathname.replace(/^\/api\/stack-catalog\//,"");
  if (!/^(?:collection\/[1-9]\d{0,11}|(?:movie|tv)\/[1-9]\d{0,11}(?:\/recommendations)?|(?:search|discover)\/(?:movie|tv)|genre\/(?:movie|tv)\/list|trending\/(?:movie|tv)\/week)$/.test(path)) return null;
  const url = new URL("https://api.themoviedb.org/3/" + path);
  const params = input.searchParams;
  if (params.has("seasonStart")) {
    const first=Number(params.get("seasonStart"));
    if (!/^tv\/\d+$/.test(path)||!Number.isInteger(first)||first<1||first>300) return null;
    url.searchParams.set("append_to_response",Array.from({length:5},(_,n)=>"season/"+(first+n)).join(","));
  }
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
    const date=path.endsWith("movie")?"primary_release_date":"first_air_date";
    for(const bound of ["gte","lte"]){
      const raw=params.get(bound);
      if(!raw)continue;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(raw)||!Number.isFinite(Date.parse(raw))||new Date(raw).toISOString().slice(0,10)!==raw)return null;
      url.searchParams.set(date+"."+bound,raw);
    }
    if((params.get("gte")||"")>(params.get("lte")||"9999-12-31"))return null;
    if(params.get("sort_by")==="newest")url.searchParams.set("sort_by",date+".desc");
    if(params.get("sort_by")==="rating"){
      url.searchParams.set("sort_by","vote_average.desc");
      url.searchParams.set("vote_count.gte","100");
    }
    const genres = params.get("with_genres");
    if (genres) {
      // TMDB accepts comma for intersection and pipe for union.
      const separator = genres.includes("|") ? "|" : ",";
      const ids = genres.split(separator);
      if (ids.length > 32 || ids.some(id => !/^[1-9]\d{0,8}$/.test(id))) return null;
      url.searchParams.set("with_genres",genres);
    }
  }
  return url;
}
