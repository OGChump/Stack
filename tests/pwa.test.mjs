import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const manifest = JSON.parse(readFileSync(new URL("../app/manifest.json", import.meta.url), "utf8"));
const worker = readFileSync(new URL("../public/stack-sw.js", import.meta.url), "utf8");
const origin = "https://stack.example";

test("manifest launches the existing site as a standalone app", () => {
  assert.equal(manifest.id, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.display, "standalone");
  for (const icon of [...manifest.icons, { src: "/stack-apple-touch-icon.png", sizes: "180x180" }]) {
    const png = readFileSync(new URL("../public" + icon.src, import.meta.url));
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), Number(icon.sizes.split("x")[0]));
    assert.equal(png.readUInt32BE(20), Number(icon.sizes.split("x")[1]));
  }
});

function setup(network) {
  const callbacks = {};
  vm.runInNewContext(worker, {
    self: { location: { origin }, addEventListener: (type, fn) => { callbacks[type] = fn; } },
    URL, Response, fetch: network,
  });
  return (path, method = "GET", mode = "navigate") => {
    let result;
    callbacks.fetch({ request: { url: new URL(path, origin).href, method, mode }, respondWith: (promise) => { result = promise; } });
    return result;
  };
}

test("worker passes through the exact network response and fails closed offline", async () => {
  const online = new Response("live", { status: 200 });
  const httpError = new Response("unauthorized", { status: 401 });
  assert.equal(await setup(async () => online)("/"), online);
  assert.equal(await setup(async () => httpError)("/settings"), httpError);
  const offline = await setup(async () => { throw new Error("network failure"); })("/planned");
  assert.equal(offline.status, 503);
  assert.equal(offline.headers.get("cache-control"), "no-store");
  assert.match(await offline.text(), /Reconnect to the internet/);
});

test("worker ignores auth callbacks, API requests, writes, assets and other origins", () => {
  const request = setup(() => { throw new Error("must not intercept"); });
  for (const path of ["/?code=oauth", "/?error=auth", "/#access_token=test", "/auth/callback", "/api/stack-catalog", "/_next/static/a.js", "/favicon.ico", "https://supabase.example/auth/v1/token"]) {
    assert.equal(request(path), undefined, path);
  }
  assert.equal(request("/", "POST"), undefined);
  assert.equal(request("/", "GET", "cors"), undefined);
});

test("ordinary Home Screen navigations bypass the HTTP cache on every launch", async () => {
  let options;
  const response = new Response("latest", { status: 200 });
  assert.equal(await setup(async (_request, init) => { options = init; return response; })("/"), response);
  assert.equal(options.cache, "no-store");
});
