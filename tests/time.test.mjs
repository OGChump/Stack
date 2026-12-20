import {seriesMinutes} from "../lib/seriesMinutes.ts";
import assert from "node:assert/strict";
import test from "node:test";

const legacy = {type:"anime", importSource:"myanimelist", runtime:288, progressTotal:12};
test("older MAL series count episode duration once",()=>assert.equal(seriesMinutes(legacy),288));
test("progress overrides scale older runtimes",()=>assert.equal(seriesMinutes({...legacy,progressCurOverride:3}),72));
test("new imports already contain per-episode minutes",()=>assert.equal(seriesMinutes({...legacy,runtime:24,runtimeUnit:"episode"}),288));
test("manual entries remain per episode",()=>assert.equal(seriesMinutes({type:"anime",runtime:24,progressTotal:12}),288));
test("TV keeps its existing runtime units",()=>assert.equal(seriesMinutes({...legacy,type:"tv",runtime:48}),576));
test("zero progress is preserved",()=>assert.equal(seriesMinutes({...legacy,progressCur:0}),0));
