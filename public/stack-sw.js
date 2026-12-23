/* Stack stays online for every account operation. Do not add runtime caching
   for HTML, auth redirects, API requests, Supabase, or user libraries. */
const OFFLINE_SCREEN = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#070a12"><title>Stack is offline</title>
<style>
  *{box-sizing:border-box}html{background:#070a12;color:#eaf0ff;font-family:system-ui,sans-serif;color-scheme:dark}
  body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:max(24px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left))}
  main{max-width:24rem}h1{font-size:1.7rem;letter-spacing:-.04em}p{color:#aebbd3;line-height:1.6}a{display:inline-block;border:1px solid #334155;background:#142640;border-radius:12px;padding:14px 20px;color:#eaf0ff;text-decoration:none}
</style></head><body><main><h1>You're offline</h1>
<p>Reconnect to the internet to open Stack and sync your library. No account data is shown or changed on this screen.</p>
<a href="/">Try again</a></main></body></html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  // Leave OAuth callbacks, API calls, assets and external requests untouched.
  if (url.origin !== self.location.origin || url.search || url.hash ||
      url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return;
  // Only existing, normal Stack UI pages. Do not intercept auth endpoints.
  const page = /^\/(?:completed|in-progress|planned|dropped|stats|add|friends|feed|discover|feedback|settings|profile\/[^/]+)?\/?$/;
  if (!page.test(url.pathname)) return;

  // Preserve server responses, redirects, and HTTP errors. Fall back only
  // on a genuine network failure, never to a stale account snapshot.
  // A cold Home Screen launch must fetch the deployed HTML rather than an
  // older HTTP-cache entry. Hashed assets and all account requests are untouched.
  event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response(OFFLINE_SCREEN, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  })));
});
