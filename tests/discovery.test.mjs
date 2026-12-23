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
