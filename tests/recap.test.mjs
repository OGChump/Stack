import {annualRecap} from "../lib/annualRecap.ts";
import assert from "node:assert/strict";
import test from "node:test";
const p=(date,extra={})=>({title:"Title",date,type:"Movie",...extra});
test("year boundaries and unknown dates",()=>{const r=annualRecap([p("2025-12-31"),p("2026-01-01"),p("2026-12-31"),p(""),p("2026-13-01"),p("2027-01-01")],"2026");assert.equal(r.total,2);assert.equal(r.bins[0].length,1);assert.equal(r.bins[11].length,1)});
test("recap ratings count zero and exclude missing or invalid",()=>{const r=annualRecap([p("2026-01-01",{rating:0}),p("2026-01-02",{rating:10}),p("2026-01-03"),p("2026-01-04",{rating:11})],"2026");assert.equal(r.average,5);assert.equal(r.rated,2)});
test("recap aggregates deduplicated tags, favorites, type and minutes",()=>{const r=annualRecap([p("2026-01-01",{tags:["Drama","Drama"],favorite:true,minutes:120}),p("2026-01-02",{tags:["Drama"],type:"TV",minutes:60})],"2026");assert.equal(r.tags[0].count,2);assert.equal(r.favorites.length,1);assert.equal(r.minutes,180);assert.equal(r.types.length,2);assert.equal(r.bestMonth,0)});
test("empty year has no false rating or busiest month",()=>{const r=annualRecap([],"2026");assert.equal(r.average,null);assert.equal(r.bestMonth,-1);assert.equal(r.total,0)});
