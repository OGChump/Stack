// Session-memory cache for catalog responses only. Never store credentials or library items.
const responses = new Map<string, {expires:number; value:Awaited<ReturnType<Response["json"]>>}>();
export async function catalogJSON(user:string, url:string, init:RequestInit, refresh=false) {
  const key = JSON.stringify([user, url, init.method, init.body]);
  const hit = responses.get(key);
  if (!refresh && hit && hit.expires > Date.now()) return hit.value;
  const res = await fetch(url, init);
  if (!res.ok) throw new Error("Catalog unavailable");
  const value = await res.json();
  if (!init.signal?.aborted && value && !value.errors && !value.error) {
    responses.delete(key);
    if (responses.size >= 80) responses.delete(responses.keys().next().value!);
    responses.set(key, {expires:Date.now()+300000,value});
  }
  return value;
}
