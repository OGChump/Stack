import {normTitle, similarityScore, topTags} from "../lib/stackMatching.ts";
import assert from "node:assert/strict";
import test from "node:test";

test("search retains non-Latin names", () => {
  assert.equal(similarityScore("空","空"),1);
  assert.notEqual(normTitle("海"),normTitle("空"));
});
test("accent-insensitive search puts exact matches first", () => {
  assert.equal(similarityScore("Amélie","amelie"),1);
  assert.ok(similarityScore("Alien","Aliens") < 1);
});
test("profile genres count unique titles per tag", () => {
  assert.deepEqual(topTags([{tags:["Drama"," drama ","Music"]},{tags:["DRAMA"]}]),[["Drama",2],["Music",1]]);
});
