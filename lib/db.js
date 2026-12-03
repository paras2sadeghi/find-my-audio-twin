// Tiny Upstash Redis REST client (no dependency). Works with the env vars Vercel's Upstash integration adds.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const dbReady = !!(URL_ && TOKEN);
async function req(path, body) {
  const r = await fetch(URL_ + path, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) throw new Error("db " + r.status);
  return d;
}
export async function cmd(...args) { const d = await req("", args.map(String)); if (d.error) throw new Error(d.error); return d.result; }
export async function pipe(cmds) {
  if (!cmds.length) return [];
  const d = await req("/pipeline", cmds.map(c => c.map(String)));
  return d.map(x => (x.error ? null : x.result));
}
