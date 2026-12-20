import {parseLetterboxdFiles} from "../lib/stackImporters.ts";
import assert from "node:assert/strict";
import test from "node:test";

const parse = csv => parseLetterboxdFiles([new File([csv], "diary.csv")]);

test("preserves Japanese titles released in the same year", async () => {
  assert.equal((await parse("Name,Year\n空,2020\n海,2020")).length, 2);
});

test("respects rating scales", async () => {
  for (const [field, score] of [["Rating", 8], ["Rating10", 4]]) {
    assert.equal((await parse("Name," + field + "\nFilm,4"))[0].rating, score);
  }
});

test("duplicate older diary rows do not inflate rewatches", async () => {
  const rows = await parse("Name,Watched Date\nFilm,2025-02-01\nFilm,2025-01-01\nFilm,2025-01-01");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rewatchCount, 1);
  assert.equal(rows[0].dateFinished, "2025-02-01");
});
