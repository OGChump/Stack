import test from "node:test";
import assert from "node:assert/strict";
import { rank, matches, weight } from "../lib/discovery.ts";
import { catalogURL } from "../lib/catalogURL.ts";
const item = {
  type: "book",
  bookKey: "/works/42",
  title: "Sample",
  status: "completed",
  favorite: true,
  tags: ["Mystery"],
  rating: 9,
};
const results = [
  { type: "movie", title: "Adventure", tags: ["Comedy"], id: 1 },
  { type: "tv", title: "Investigation", tags: ["mystery"], id: 2 },
];
test("taste spans formats, favorites, low ratings and dropped titles", () => {
  assert.equal(rank(results, [item])[0].id, 2);
  assert.equal(
    rank(results, [
      { ...item, status: "dropped", favorite: false, rating: 1 },
    ])[0].id,
    1,
  );
  assert.ok(weight(item) > weight({ ...item, favorite: false }));
  assert.equal(rank(results, [item], item).length, 1);
});
test("linked identities avoid title collisions", () => {
  assert.equal(matches(item, { ...item, bookKey: "/works/99" }), false);
  assert.equal(matches(item, { ...item, title: "Translated" }), true);
  assert.equal(rank([item], [item]).length, 0);
});
test("calendar date fields, sort allowlist and invalid ranges", () => {
  const query = (q) =>
    catalogURL(new URL("https://example.org/api/stack-catalog/discover/" + q));
  assert.equal(
    query("tv?gte=2026-01-01").searchParams.get("first_air_date.gte"),
    "2026-01-01",
  );
  assert.equal(
    query("movie?lte=2026-01-01").searchParams.get("primary_release_date.lte"),
    "2026-01-01",
  );
  assert.equal(query("movie?gte=2026-02-30"), null);
  assert.equal(query("tv?gte=2026-01-01&lte=2025-01-01"), null);
  assert.equal(
    query("tv?sort_by=rating").searchParams.get("vote_count.gte"),
    "100",
  );
});

import { nextEight, standby, titleKey } from "../lib/discovery.ts";
test("mixed pages include books and games and rotate without duplicate titles", () => {
  const seen = new Set();
  const pool = [...standby("book"), ...standby("game"), ...results, ...results];
  const first = nextEight(pool, seen, true),
    second = nextEight(pool, seen, true);
  assert.equal(first.length, 8);
  assert.equal(second.length, 8);
  assert.deepEqual(
    new Set(first.map((i) => i.type)),
    new Set(["book", "game", "movie", "tv"]),
  );
  assert.equal(new Set([...first, ...second].map(titleKey)).size, 16);
});
test("low format weights still leave unseen recommendations", () => {
  const books = standby("book");
  const rejected = books.map((b) => ({
    ...b,
    title: "Old " + b.title,
    status: "dropped",
    rating: 1,
  }));
  assert.equal(nextEight(rank(books, rejected), new Set(), false).length, 8);
});

import {libraryLookup} from "../lib/discovery.ts";
test("indexed lookup preserves manual entries, remakes and the latest rewatch",()=>{
  const items=[{type:"movie",title:"A",tmdbId:3},{type:"movie",title:"A"},{type:"movie",title:"A",tmdbId:9},item];
  const lookup=libraryLookup(items);
  for(const type of ["tv","movie","book"]) for(const title of [" A ","Sample","Different"]) for(const id of [0,3,9,10]){
    const row={type,title,id};
    assert.equal(lookup(row),items.find(i=>matches(i,row)));
  }
});
