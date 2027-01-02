import type { MediaItem } from "../components/StackApp";
export type Kind = MediaItem["type"];
export type Result = {
  type: Kind;
  id: number;
  title: string;
  date?: string;
  posterUrl?: string;
  tags?: string[];
  bookKey?: string;
  reason?: string;
  year?: string;
};
export function matches(a: MediaItem, b: Result) {
  if (a.type !== b.type) return false;
  const id = a.tmdbId || a.igdbId || a.anilistId || a.bookKey;
  return id && (b.bookKey || b.id)
    ? id === (b.bookKey || b.id)
    : a.title.trim().toLowerCase() === b.title.trim().toLowerCase();
}
// Index once per batch, preserving title matching for manually logged titles
// and provider IDs for remakes with identical names.
export function libraryLookup(items: MediaItem[]) {
  const byId = new Map<string, number>();
  const manual = new Map<string, number>();
  const all = new Map<string, number>();
  for (let n = items.length - 1; n >= 0; n--) {
    const item = items[n];
    const id = item.tmdbId || item.igdbId || item.anilistId || item.bookKey;
    const title = item.type + ":" + item.title.trim().toLowerCase();
    all.set(title, n);
    if (id) byId.set(item.type + ":" + id, n);
    else manual.set(title, n);
  }
  return (r: Result): MediaItem | undefined => {
    const id = r.bookKey || r.id;
    const title = r.type + ":" + r.title.trim().toLowerCase();
    const index = id
      ? Math.min(byId.get(r.type + ":" + id) ?? items.length, manual.get(title) ?? items.length)
      : all.get(title);
    return index === undefined ? undefined : items[index];
  };
}
export function weight(i: MediaItem) {
  const rating =
    typeof i.rating === "number"
      ? (i.rating - 6) / 2
      : i.status === "completed"
        ? 0.45
        : i.status === "in_progress"
          ? 0.25
          : 0.05;
  return (
    rating +
    (i.favorite ? 3 : 0) +
    (i.status === "dropped" ? -3 : 0) +
    Math.min(1, (i.rewatchCount || 0) * 0.4)
  );
}
export function rank(rows: Result[], items: MediaItem[], focus?: MediaItem) {
  const lookup = libraryLookup(items);
  const scores = new Map<string, number>();
  const keys = (i: { type: Kind; tags?: string[] }) => [
    ":" + i.type,
    ...new Set(
      (i.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    ),
  ];
  for (const i of focus ? [focus] : items) {
    const signal = focus ? 1 : weight(i);
    for (const key of keys(i)) scores.set(key, (scores.get(key) || 0) + signal);
  }
  for (const [key,n] of scores) scores.set(key, Math.sign(n)*Math.log1p(Math.abs(n)));
  const value = (key:string) => scores.get(key) ?? 0;
  return rows
    .filter((r) => !lookup(r))
    .map((r, n) => {
      const [type, ...tags] = keys(r);
      const common = tags
        .filter((t) => value(t) > 0)
        .sort((a, b) => value(b) - value(a));
      // Dampen the advantage of providers that include many more tags.
      const matched = tags.filter(t => scores.has(t));
      const score =
        matched.reduce((sum,t)=>sum+value(t),0) / Math.sqrt(Math.max(1,matched.length)) +
        value(type) * 0.5 +
        (r.reason ? 4 : 0) +
        1 / (n + 1);
      return {
        score,
        card: {
          ...r,
          reason:
            r.reason ||
            (common.length
              ? (focus ? "Like " + focus.title : "You like") +
                " · " +
                common.slice(0, 2).join(", ")
              : "Popular in " + r.type),
        },
      };
    })
    .filter((x) => !focus || !x.card.reason.startsWith("Popular in"))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.card);
}
export function day(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
}

export function titleKey(r: Pick<Result, "title">) {
  return r.title.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}

export function nextEight(pool: Result[], seen: Set<string>, mix: boolean) {
  const available = pool.filter((r) => !seen.has(titleKey(r)));
  const out: Result[] = [];
  const take = (r: Result) => {
    if (out.length < 8 && !seen.has(titleKey(r))) {
      out.push(r);
      seen.add(titleKey(r));
    }
  };
  if (mix) {
    const kinds = new Set<Kind>();
    for (const r of available)
      if (!kinds.has(r.type)) {
        take(r);
        kinds.add(r.type);
      }
  }
  available.forEach(take);
  return out;
}

// Standby suggestions when an external provider times out. No fabricated catalog IDs.
export function standby(kind: Kind): Result[] {
  const titles =
    kind === "game"
      ? [
          "Hades|Action|Roguelike",
          "Hollow Knight|Adventure|Platform",
          "Persona 5 Royal|RPG",
          "Disco Elysium|RPG|Mystery",
          "Portal 2|Puzzle|Comedy",
          "Outer Wilds|Adventure|Science Fiction",
          "Celeste|Platform",
          "Elden Ring|RPG|Fantasy",
          "Stardew Valley|Simulation",
          "Control|Action|Mystery",
          "Slay the Spire|Strategy",
          "Baldur's Gate 3|RPG|Fantasy",
          "NieR:Automata|Action|Science Fiction",
          "The Last of Us|Drama|Action",
          "Alan Wake 2|Horror",
          "Ghost of Tsushima|Action|Adventure",
          "God of War|Action",
          "Dead Cells|Platform",
          "Tunic|Adventure",
          "Inscryption|Horror|Strategy",
          "Sekiro: Shadows Die Twice|Action",
          "Return of the Obra Dinn|Mystery",
          "Ori and the Blind Forest|Platform",
          "Red Dead Redemption 2|Adventure",
        ]
      : kind === "book"
        ? [
            "Dune|Science Fiction",
            "Project Hail Mary|Science Fiction",
            "Piranesi|Fantasy|Mystery",
            "The Hobbit|Fantasy",
            "The Secret History|Mystery",
            "Never Let Me Go|Drama|Science Fiction",
            "The Name of the Wind|Fantasy",
            "The Shining|Horror",
            "The Martian|Science Fiction",
            "Gone Girl|Thriller",
            "The Road|Drama",
            "Circe|Fantasy",
            "The Fifth Season|Fantasy",
            "The Song of Achilles|Romance",
            "The Three-Body Problem|Science Fiction",
            "The Silent Patient|Thriller",
            "Mexican Gothic|Horror",
            "The Book Thief|Drama",
            "The Lies of Locke Lamora|Fantasy",
            "The Left Hand of Darkness|Science Fiction",
            "Dark Matter|Thriller",
            "Kindred|Science Fiction",
            "Frankenstein|Horror",
            "The Count of Monte Cristo|Adventure",
          ]
        : [];
  return titles.map((s) => {
    const [title, ...tags] = s.split("|");
    return {
      type: kind,
      id: 0,
      title,
      tags,
    };
  });
}
