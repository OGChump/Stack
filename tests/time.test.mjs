import { seriesMinutes } from "../lib/seriesMinutes.ts";
import assert from "node:assert/strict";
import test from "node:test";

const legacy = {
  type: "anime",
  importSource: "myanimelist",
  runtime: 288,
  progressTotal: 12,
};
test("older MAL series count episode duration once", () =>
  assert.equal(seriesMinutes(legacy), 288));
test("progress overrides scale older runtimes", () =>
  assert.equal(seriesMinutes({ ...legacy, progressCurOverride: 3 }), 72));
test("new imports already contain per-episode minutes", () =>
  assert.equal(
    seriesMinutes({ ...legacy, runtime: 24, runtimeUnit: "episode" }),
    288,
  ));
test("manual entries remain per episode", () =>
  assert.equal(
    seriesMinutes({ type: "anime", runtime: 24, progressTotal: 12 }),
    288,
  ));
test("TV keeps its existing runtime units", () =>
  assert.equal(seriesMinutes({ ...legacy, type: "tv", runtime: 48 }), 576));
test("zero progress is preserved", () =>
  assert.equal(seriesMinutes({ ...legacy, progressCur: 0 }), 0));

import {
  timeReport,
  completionDay,
  statsDate,
  minutesLabel,
} from "../lib/seriesMinutes.ts";
const show = {
  id: "a",
  title: "Show",
  type: "tv",
  tmdbId: 9,
  status: "completed",
  progressTotal: 3,
  createdAt: "2025-01-01",
};
const data = new Map([
  [
    "tv:9",
    {
      episodes: [21, 41, 55],
      dates: ["2024-01-01", "2024-02-01", "2025-03-01"],
    },
  ],
]);
const elapsed = (props) => timeReport([{ ...show, ...props }], data).get("a");
test("use the actual runtimes of watched episodes in order", () => {
  assert.equal(elapsed({}).minutes, 117);
  assert.equal(elapsed({ progressCurOverride: 2 }).minutes, 62);
  assert.equal(elapsed({ progressCurOverride: 0 }).minutes, 0);
  assert.equal(elapsed({ dateFinished: "2024-02-15" }).minutes, 62);
  assert.equal(elapsed({ importYearMonth: "2024-01" }).minutes, 21);
  assert.equal(
    elapsed({ progressCurOverride: 3, dateFinished: "2024-01-30" }).minutes,
    117,
  );
});
test("catalog averages are estimates; missing playtime is flagged", () => {
  assert.equal(elapsed({ type: "anime", runtime: 24 }).minutes, 72);
  assert.equal(elapsed({ type: "anime", runtime: 24 }).estimated, true);
  assert.equal(elapsed({ type: "game" }).missing, true);
  assert.equal(
    elapsed({ type: "game", hoursPlayed: 1.25, rewatchCount: 2 }).minutes,
    75,
  );
  assert.equal(elapsed({ type: "book", loggedMinutes: 134 }).minutes, 134);
  assert.equal(elapsed({ type: "manga" }).missing, true);
  assert.equal(elapsed({ loggedMinutes: 85, rewatchCount: 1 }).minutes, 85);
});
test("additional rows do not multiply the original watch", () => {
  const film = { ...show, type: "movie", runtime: 92 };
  const next = { ...film, id: "b", createdAt: "2026-01-01", rewatchCount: 1 };
  const times = timeReport([next, film], data);
  assert.equal(times.get("a").minutes + times.get("b").minutes, 184);
  assert.equal(
    timeReport([{ ...film, rewatchCount: 2 }], data).get("a").minutes,
    276,
  );
  assert.equal(timeReport([{ ...film, status: "planned" }], data).size, 0);
});
test("unknown and partial dates never create streak days", () => {
  assert.equal(statsDate(show), "");
  assert.equal(statsDate({ ...show, importYearMonth: "2024-02" }), "2024-02");
  assert.equal(completionDay({ ...show, importYearMonth: "2024-02" }), "");
  assert.equal(completionDay({ ...show, dateFinished: "2025-02-29" }), "");
  assert.equal(
    completionDay({ ...show, dateFinished: "2024-02-29" }),
    "2024-02-29",
  );
  assert.equal(minutesLabel(119.7), "2h 00m");
});
