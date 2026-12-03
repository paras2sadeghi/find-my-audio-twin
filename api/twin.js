import { put, list, del } from "@vercel/blob";
import { randomUUID, randomBytes } from "node:crypto";
import webpush from "web-push";
import { SIGNS, TIMES, sha, norm, str, json, limited, geocode, cleanCity, cleanSong } from "../lib/core.js";

const OPTS = { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60 };
const MAX_YEAR = new Date().getFullYear();
const PUSH_OK = !!(process.env.VAPID_PUBLIC && process.env.VAPID_PRIVATE);
if (PUSH_OK) webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:hello@parastoo.studio", process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
const PLAT = { ig: 1, tt: 1, sc: 1, x: 1 };
function cleanContact(v) {
  const s = str(v, 80); if (!s) return "";
  const m = s.match(/^(ig|tt|sc|x):@?([A-Za-z0-9._]{2,30})$/);
  return m && PLAT[m[1]] ? `${m[1]}:${m[2]}` : s; // older free-text handles stay as they were
}
function cleanSub(sub) {
  if (!sub || typeof sub !== "object") return null;
  const ep = String(sub.endpoint || ""), k = sub.keys || {};
  if (!/^https:\/\//.test(ep) || ep.length > 600 || typeof k.p256dh !== "string" || typeof k.auth !== "string" || k.p256dh.length > 200 || k.auth.length > 100) return null;
  return { endpoint: ep, keys: { p256dh: k.p256dh, auth: k.auth } };
}
async function readPointer(id) {
  const r = await list({ prefix: `k/${id}.json`, limit: 1 });
  return r.blobs[0] ? await readJson(r.blobs[0].url) : null;
}
// tell someone their twin just showed up (once per pair)
async function notify(otherId, fromId, city) {
  if (!PUSH_OK) return;
  const p = await readPointer(otherId);
  if (!p || !p.sub) return;
  const seen = Array.isArray(p.seen) ? p.seen : [];
  if (seen.includes(fromId)) return;
  const payload = JSON.stringify({ title: "Your Audio Twin just showed up 🎧", body: `Someone near ${city} matches your card. Tap to say hi.`, url: "/?match=1" });
  try { await webpush.sendNotification(p.sub, payload, { TTL: 60 * 60 * 24 * 7 }); }
  catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) { delete p.sub; } else return; }
  p.seen = [...seen, fromId].slice(-50);
  await put(`k/${otherId}.json`, JSON.stringify(p), OPTS).catch(() => {});
}

async function person(p, needTime) {
  if (!p || typeof p !== "object") return null;
  let city = cleanCity(p.city);
  if (!city && p.cityText) { const [c] = await geocode(p.cityText); city = c ? cleanCity(c) : null; }
  const age = parseInt(p.age, 10), year = parseInt(p.year, 10);
  const time = TIMES.includes(p.time) ? p.time : null;
  if (!city || !(age >= 10 && age <= 99) || !SIGNS.includes(p.sign) || (needTime && !time)) return null;
  return { city, age, sign: p.sign, time, year: year >= 2006 && year <= MAX_YEAR ? year : null };
}

// compare a description of someone with a real person; city already matches (same bucket)
function compare(desc, p) {
  const hit = ["city"], miss = [];
  (Math.abs(desc.age - p.age) <= 1 ? hit : miss).push("age");
  (desc.sign === p.sign ? hit : miss).push("sign");
  if (desc.time && p.time) (desc.time === p.time ? hit : miss).push("time");
  if (desc.year && p.year) (desc.year === p.year ? hit : miss).push("year");
  return { hit, miss };
}

async function readJson(url) {
  try { const r = await fetch(url + "?v=" + Date.now(), { cache: "no-store" }); return r.ok ? await r.json() : null; }
  catch { return null; }
}
async function listAll(prefix, max) {
  const out = []; let cursor;
  do { const r = await list({ prefix, cursor, limit: 1000 }); out.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined; }
  while (cursor && out.length < max);
  return out.slice(0, max);
}
async function owned(id, token) {
  if (!/^[0-9a-f-]{36}$/.test(String(id || "")) || !token) return null;
  const r = await list({ prefix: `k/${id}.json`, limit: 1 });
  const p = r.blobs[0] ? await readJson(r.blobs[0].url) : null;
  return p && p.h === sha(token) ? p : null;
}

let countCache = { n: 0, at: 0 };
async function stats() {
  const blobs = await listAll("c/", 5000);
  const all = (await Promise.all(blobs.map(b => readJson(b.url)))).filter(e => e && e.me && e.twin);
  let mutual = 0, oneWay = 0, notifyOn = 0; const cities = {};
  for (const e of all) { const k = e.me.city?.name; if (k) cities[k] = (cities[k] || 0) + 1; }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const A = all[i], B = all[j];
    const ab = B.me.city?.id === A.twin.city?.id ? compare(A.twin, B.me).miss.length : 9;
    const ba = A.me.city?.id === B.twin.city?.id ? compare(B.twin, A.me).miss.length : 9;
    if (ab <= 1 && ba <= 1) mutual++; else if (ab <= 1 || ba <= 1) oneWay++;
  }
  const top = Object.entries(cities).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return { entries: all.length, mutualPairs: mutual, oneWay, topCities: top };
}
export async function GET(request) {
  const u = new URL(request.url);
  if (u.searchParams.get("stats") && process.env.STATS_KEY && u.searchParams.get("stats") === process.env.STATS_KEY) return json(await stats(), 200, { "cache-control": "no-store" });
  if (Date.now() - countCache.at > 60_000) {
    try { countCache = { n: (await listAll("k/", 20000)).length, at: Date.now() }; } catch {}
  }
  return json({ count: countCache.n }, 200, { "cache-control": "public, s-maxage=60" });
}

export async function POST(request) {
  if (limited(request, "twin", 20, 60_000)) return json({ error: "Too many tries. Give it a minute." }, 429);
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: "Bad request" }, 400);

  if (body.action === "push") {
    const p = await owned(body.id, body.token);
    if (!p) return json({ error: "Save your cards first." }, 404);
    const sub = cleanSub(body.sub);
    if (!sub) return json({ error: "Couldn't turn on notifications." }, 400);
    await put(`k/${body.id}.json`, JSON.stringify({ ...p, sub }), OPTS);
    return json({ ok: true });
  }
  if (body.action === "get") {
    const p = await owned(body.id, body.token);
    if (!p) return json({ error: "Not found" }, 404);
    const r = await list({ prefix: p.path, limit: 1 });
    const e = r.blobs[0] ? await readJson(r.blobs[0].url) : null;
    if (!e) return json({ error: "Not found" }, 404);
    return json({ entry: { me: e.me, twin: e.twin, song: e.song, genre: e.genre, artists: e.artists, contact: e.contact }, push: !!p.sub });
  }
  if (body.action === "delete") {
    const p = await owned(body.id, body.token);
    if (!p) return json({ error: "Not found" }, 404);
    await del([p.path, `k/${body.id}.json`]).catch(() => {});
    countCache.at = 0;
    return json({ ok: true });
  }

  const me = await person(body.me, false);
  const twin = await person(body.twin, true);
  if (!twin) return json({ error: "Your twin's card needs a city, age, star sign and listening time." }, 400);
  if (!me) return json({ error: "Your card needs your city, age and star sign." }, 400);
  const song = cleanSong(body.song);
  const genre = str(body.genre, 60) || null;
  const artists = Number.isInteger(+body.artists) && body.artists !== "" && body.artists != null && +body.artists >= 0 && +body.artists <= 100 ? +body.artists : null;
  const contact = cleanContact(body.contact);

  let id, token, old = null;
  if (body.id && body.token && (old = await owned(body.id, String(body.token)))) { id = body.id; token = String(body.token); }
  else { id = randomUUID(); token = randomBytes(24).toString("base64url"); }

  const path = `c/${me.city.id}/${id}.json`;
  if (old && old.path !== path) await del(old.path).catch(() => {});
  await put(path, JSON.stringify({ id, me, twin, song, genre, artists, contact, at: Date.now() }), OPTS);
  await put(`k/${id}.json`, JSON.stringify({ ...(old || {}), h: sha(token), path }), OPTS);
  if (!old) countCache.at = 0;

  const blobs = (await listAll(`c/${twin.city.id}/`, 500)).filter(b => !b.pathname.endsWith(`/${id}.json`));
  const people = (await Promise.all(blobs.map(b => readJson(b.url)))).filter(Boolean);

  const matches = [], toNotify = [];
  for (const o of people) {
    if (!o.me || !o.twin || o.id === id) continue;
    const fwd = compare(twin, o.me);
    if (fwd.miss.length > 1) continue;
    const back = o.twin.city?.id === me.city.id ? compare(o.twin, me) : { hit: [], miss: ["city"] };
    let shared = null; // twins see the same shared genre and artist count
    if (genre && o.genre) shared = norm(genre) === norm(o.genre);
    if (artists != null && o.artists != null) shared = (shared ?? true) && artists === o.artists;
    const mutual = back.miss.length <= 1 && shared !== false;
    const level = mutual && !fwd.miss.length && !back.miss.length && shared !== false ? 3 : mutual ? 2 : 1;
    if (mutual) toNotify.push(o.id);
    matches.push({
      level, fwd: fwd.hit, shared,
      me: o.me, genre: o.genre || null, artists: o.artists ?? null, song: o.song || null,
      contact: mutual ? (o.contact || "") : "",
      score: level * 10 + fwd.hit.length + back.hit.length + (shared ? 3 : 0)
    });
  }
  matches.sort((a, b) => b.score - a.score);
  const label = [me.city.name, me.city.country].filter(Boolean).join(", ");
  await Promise.allSettled(toNotify.slice(0, 10).map(oid => Promise.race([notify(oid, id, label), new Promise(r => setTimeout(r, 4000))])));
  return json({ id, token, matches: matches.slice(0, 20).map(({ score, ...m }) => m), inCity: people.length });
}
