import { cmd, pipe, dbReady } from "../lib/db.js";
import { randomUUID, randomBytes, createHmac } from "node:crypto";
import webpush from "web-push";
import { SIGNS, TIMES, sha, norm, str, json, limited, geocode, cleanCity, cleanSong, isCountryLevel } from "../lib/core.js";
const cKey = c => `k:${norm(c?.country)}`, ckKey = c => `kc:${norm(c?.country)}`;

const MAX_YEAR = new Date().getFullYear();
const PUSH_OK = !!(process.env.VAPID_PUBLIC && process.env.VAPID_PRIVATE);
if (PUSH_OK) webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:hello@parastoo.studio", process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
const PLAT = { ig: 1, tt: 1, sc: 1, x: 1 };
// ---- email alerts (Resend). Off until RESEND_API_KEY is set.
const MAIL_OK = !!process.env.RESEND_API_KEY;
const MAIL_FROM = process.env.MAIL_FROM || "Find My Audio Twin <twin@mail.parastoo.studio>";
const SITE = "https://audiotwins.vercel.app";
const cleanEmail = v => { const s = String(v || "").trim().toLowerCase(); return s.length <= 120 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(s) ? s : ""; };
const unsubTok = id => createHmac("sha256", process.env.STATS_KEY || "audiotwin").update("unsub:" + id).digest("base64url").slice(0, 24);
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
async function mailTo(u, uid, subject, line) {
  if (!MAIL_OK || !u?.em) return false;
  const unsub = `${SITE}/api/twin?unsub=${uid}&k=${unsubTok(uid)}`;
  const html = `<div style="background:#121212;padding:40px 24px;font-family:-apple-system,Helvetica,Arial,sans-serif;color:#fff"><div style="max-width:460px;margin:0 auto">
<p style="color:#cdf564;font-size:14px;font-weight:600;margin:0 0 28px">● Find My Audio Twin</p>
<h1 style="font-size:30px;line-height:1.15;margin:0 0 14px;letter-spacing:-.5px">${esc(subject)}</h1>
<p style="font-size:17px;line-height:1.5;color:#cfcfcf;margin:0 0 28px">${esc(line)}</p>
<a href="${SITE}/?match=1" style="display:inline-block;background:#cdf564;color:#121212;text-decoration:none;font-weight:700;font-size:16px;padding:14px 26px;border-radius:40px">Open the app</a>
<p style="font-size:12px;color:#777;margin:36px 0 0">You asked to hear when your twin shows up. <a href="${unsub}" style="color:#a7a0ff">Stop these emails</a></p></div></div>`;
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(4000),
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: MAIL_FROM, to: [u.em], subject, html, text: `${subject}\n\n${line}\n\nOpen the app: ${SITE}/?match=1\n\nStop these emails: ${unsub}`, headers: { "List-Unsubscribe": `<${unsub}>` } }) });
    return r.ok;
  } catch { return false; }
}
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
// tell someone their twin just showed up (once per pair)
async function notify(otherId, fromId, city) {
  const u = await getUser(otherId);
  if (!u || (!u.sub && !u.em) || u.seen.includes(fromId)) return;
  let sent = false;
  if (PUSH_OK && u.sub) {
    const payload = JSON.stringify({ title: "Your Audio Twin just showed up 🎧", body: `Someone near ${city} matches your card. Tap to say hi.`, url: "/?match=1" });
    try { await webpush.sendNotification(u.sub, payload, { TTL: 60 * 60 * 24 * 7 }); sent = true; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await cmd("HDEL", `u:${otherId}`, "sub").catch(() => {}); }
  }
  if (await mailTo(u, otherId, "Your Audio Twin just showed up 🎧", `Someone near ${city} matches your Spotify Wrapped twin card, both ways. Open the app to see their @ and say hi.`)) sent = true;
  if (!sent) return;
  await cmd("HSET", `u:${otherId}`, "seen", JSON.stringify([...u.seen, fromId].slice(-50))).catch(() => {});
}

async function pushTo(u, uid, payload) {
  if (!PUSH_OK || !u?.sub) return;
  try { await webpush.sendNotification(u.sub, JSON.stringify(payload), { TTL: 60 * 60 * 24 * 7 }); }
  catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await cmd("HDEL", `u:${uid}`, "sub").catch(() => {}); }
}
// does `seeker`'s twin card describe `p` (same city, or same country when one side only gave a country)?
function describes(seekerTwin, p) {
  const a = seekerTwin.city, b = p.city;
  const place = a.id === b.id || ((isCountryLevel(a) || isCountryLevel(b)) && norm(a.country) === norm(b.country));
  const c = compare(seekerTwin, p);
  return place && c.miss.length <= 2 && !signOff(c);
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

// the star sign is printed on the Wrapped twin card, so it never gets the one-detail slack: a different sign is a different person
const signOff = c => c.miss.includes("sign");

async function getUser(id) {
  if (!/^[0-9a-f-]{36}$/.test(String(id || ""))) return null;
  const a = await cmd("HGETALL", `u:${id}`);
  if (!a || !a.length) return null;
  const o = {}; for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1];
  try { o.d = o.d ? JSON.parse(o.d) : null; o.sub = o.sub ? JSON.parse(o.sub) : null; o.seen = o.seen ? JSON.parse(o.seen) : []; o.waves = o.waves ? JSON.parse(o.waves) : []; } catch { return null; }
  return o;
}
async function owned(id, token) {
  if (!token) return null;
  const u = await getUser(id);
  return u && u.h === sha(token) ? u : null;
}
let countCache = { n: 0, at: 0 };
async function loadUsers(ids) {
  const rows = await pipe(ids.map(id => ["HGET", `u:${id}`, "d"]));
  return rows.map(r => { try { return r ? JSON.parse(r) : null; } catch { return null; } }).filter(e => e && e.me && e.twin);
}
async function stats() {
  const all = await loadUsers((await cmd("SMEMBERS", "all")).slice(0, 5000));
  let mutual = 0, oneWay = 0; const cities = {};
  for (const e of all) { const k = e.me.city?.name; if (k) cities[k] = (cities[k] || 0) + 1; }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const A = all[i], B = all[j];
    const ab = B.me.city?.id === A.twin.city?.id ? compare(A.twin, B.me).miss.length : 9;
    const ba = A.me.city?.id === B.twin.city?.id ? compare(B.twin, A.me).miss.length : 9;
    if (ab <= 1 && ba <= 1 && !signOff(compare(A.twin, B.me)) && !signOff(compare(B.twin, A.me))) mutual++; else if (ab <= 1 || ba <= 1) oneWay++;
  }
  return { entries: all.length, mutualPairs: mutual, oneWay, topCities: Object.entries(cities).sort((a, b) => b[1] - a[1]).slice(0, 8) };
}
export async function GET(request) {
  const u = new URL(request.url);
  if (u.searchParams.get("unsub")) {
    const id = u.searchParams.get("unsub");
    if (/^[0-9a-f-]{36}$/.test(id) && u.searchParams.get("k") === unsubTok(id)) await cmd("HDEL", `u:${id}`, "em").catch(() => {});
    return new Response(`<!doctype html><meta name=viewport content="width=device-width"><body style="background:#121212;color:#fff;font:17px -apple-system,Helvetica,sans-serif;display:grid;place-items:center;height:90vh;text-align:center"><div><p style="color:#cdf564;font-weight:600">● Find My Audio Twin</p><h2>Done, no more emails.</h2><p style="color:#aaa">Your card is still on the app.</p></div>`, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  if (u.searchParams.get("stats") && process.env.STATS_KEY && u.searchParams.get("stats") === process.env.STATS_KEY) return json(await stats(), 200, { "cache-control": "no-store" });
  if (u.searchParams.get("nudge") && process.env.STATS_KEY && u.searchParams.get("nudge") === process.env.STATS_KEY) {
    // one-off: tell people with alerts on that someone's twin card describes them. dry=1 only counts.
    const dry = u.searchParams.get("dry") !== "0";
    const ids = (await cmd("SMEMBERS", "all")).slice(0, 5000);
    const rows = await pipe(ids.flatMap(i => [["HGET", `u:${i}`, "d"], ["HGET", `u:${i}`, "sub"], ["HGET", `u:${i}`, "nudged"]]));
    const people = ids.map((i, k) => { try { return { id: i, d: JSON.parse(rows[k * 3]), sub: rows[k * 3 + 1] ? JSON.parse(rows[k * 3 + 1]) : null, nudged: !!rows[k * 3 + 2] }; } catch { return null; } }).filter(x => x?.d?.me && x?.d?.twin);
    let described = 0, reachable = 0, sent = 0;
    const groups = { strong: 0, close: 0, cityOnly: 0 }, list = [];
    for (const p of people) {
      const by = people.filter(o => o.id !== p.id && describes(o.d.twin, p.d.me));
      if (!by.length) continue;
      described++;
      const best = Math.min(...by.map(o => compare(o.d.twin, p.d.me).miss.length));
      const g = best === 0 ? "strong" : best === 1 ? "close" : "cityOnly";
      groups[g]++;
      if (g !== "cityOnly") list.push({ level: g, contact: p.d.contact || "", city: p.d.me.city?.name || "", lookingForThem: by.length,
        seekers: by.map(o => ({ contact: o.d.contact || "", from: o.d.me?.city?.name || "", off: compare(o.d.twin, p.d.me).miss,
          card: { city: o.d.twin.city?.name, country: o.d.twin.city?.country, age: o.d.twin.age, sign: o.d.twin.sign, time: o.d.twin.time, year: o.d.twin.year, song: o.d.song ? `${o.d.song.title} – ${o.d.song.artist}` : null } })).sort((a, b) => a.off.length - b.off.length) });
      if (g === "cityOnly") continue;
      const em = await cmd("HGET", `u:${p.id}`, "em").catch(() => null);
      if ((!p.sub && !em) || p.nudged) continue;
      reachable++;
      if (!dry) {
        await pushTo(p, p.id, { title: "Someone described you 👀", body: `${by.length === 1 ? "Someone" : by.length + " people"} on Audio Twin Finder described someone just like you. Tap to see if it's your twin.`, url: "/?match=1" });
        await mailTo({ em }, p.id, "Someone's looking for you 👀", `A Spotify Wrapped twin card on the app sounds a lot like you. Open the app, check your result and tap "That's me" if it's you.`);
        await cmd("HSET", `u:${p.id}`, "nudged", "1"); sent++;
      }
    }
    const out = { people: people.length, described, ...groups, withAlerts: reachable, sent, dry };
    if (u.searchParams.get("list") === "1") out.list = list.sort((a, b) => (a.level > b.level ? -1 : 1));
    return json(out, 200, { "cache-control": "no-store" });
  }
  if (u.searchParams.get("backfill") && process.env.STATS_KEY && u.searchParams.get("backfill") === process.env.STATS_KEY) {
    const ids = (await cmd("SMEMBERS", "all")).slice(0, 5000);
    const rows = await pipe(ids.map(i => ["HGET", `u:${i}`, "d"]));
    const ops = [];
    rows.forEach((r, k) => { try { const e = JSON.parse(r); if (e?.twin?.city?.id) ops.push(["SADD", `t:${e.twin.city.id}`, ids[k]]);
      if (e?.me?.city?.country) ops.push(["SADD", cKey(e.me.city), ids[k]]);
      if (isCountryLevel(e?.me?.city)) ops.push(["SADD", ckKey(e.me.city), ids[k]]); } catch {} });
    for (let i = 0; i < ops.length; i += 200) await pipe(ops.slice(i, i + 200));
    return json({ indexed: ops.length }, 200, { "cache-control": "no-store" });
  }
  if (!dbReady) return json({ count: 0 }, 200);
  if (Date.now() - countCache.at > 60_000) {
    try { countCache = { n: await cmd("SCARD", "all"), at: Date.now() }; } catch {}
  }
  return json({ count: countCache.n }, 200, { "cache-control": "public, s-maxage=60" });
}

export async function POST(request) {
  if (!dbReady) return json({ error: "We're upgrading. Back in a few minutes!" }, 503);
  if (limited(request, "twin", 20, 60_000)) return json({ error: "Too many tries. Give it a minute." }, 429);
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: "Bad request" }, 400);

  if (body.action === "push") {
    const p = await owned(body.id, body.token);
    if (!p) return json({ error: "Save your cards first." }, 404);
    const sub = cleanSub(body.sub);
    if (!sub) return json({ error: "Couldn't turn on notifications." }, 400);
    await cmd("HSET", `u:${body.id}`, "sub", JSON.stringify(sub));
    return json({ ok: true });
  }
  if (body.action === "get") {
    const p = await owned(body.id, body.token);
    if (!p) return json({ error: "Not found" }, 404);
    const e = p.d;
    if (!e) return json({ error: "Not found" }, 404);
    return json({ entry: { me: e.me, twin: e.twin, song: e.song, genre: e.genre, artists: e.artists, contact: e.contact, email: p.em || "" }, push: !!p.sub });
  }
  if (body.action === "wave") {
    // "That's me": share MY handle with someone whose twin card describes me
    if (limited(request, "wave", 10, 60_000)) return json({ error: "Slow down a little 🙂" }, 429);
    const p = await owned(body.id, body.token);
    if (!p?.d) return json({ error: "Save your cards first." }, 404);
    if (!p.d.contact) return json({ error: "Add your @ first so they can say hi." }, 400);
    const to = String(body.to || "");
    if (to === body.id) return json({ error: "That's you!" }, 400);
    const t = await getUser(to);
    if (!t?.d?.twin || !describes(t.d.twin, p.d.me)) return json({ error: "Couldn't send that one." }, 404);
    if (!t.waves.some(w => w.from === body.id)) {
      const w = { from: body.id, contact: p.d.contact, me: { city: { name: p.d.me.city.name, country: p.d.me.city.country }, age: p.d.me.age, sign: p.d.me.sign }, song: p.d.song || null, at: Date.now() };
      await cmd("HSET", `u:${to}`, "waves", JSON.stringify([...t.waves, w].slice(-20)));
      await pushTo(t, to, { title: "Your Audio Twin found you 👋", body: `Someone in ${p.d.me.city.name} says they're your twin. Tap to say hi.`, url: "/?match=1" });
      await mailTo(t, to, "Your Audio Twin found you 👋", `Someone in ${p.d.me.city.name} saw your twin card and says it's them. Open the app to see their @ and say hi.`);
    }
    return json({ ok: true });
  }
  if (body.action === "delete") {
    const p = await owned(body.id, body.token);
    if (!p) return json({ error: "Not found" }, 404);
    await pipe([["DEL", `u:${body.id}`], ["SREM", `c:${p.d?.me?.city?.id}`, body.id], ["SREM", `t:${p.d?.twin?.city?.id}`, body.id], ["SREM", cKey(p.d?.me?.city), body.id], ["SREM", ckKey(p.d?.me?.city), body.id], ["SREM", "all", body.id]]).catch(() => {});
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
  const email = cleanEmail(body.email);

  let id, token, old = null;
  if (body.id && body.token && (old = await owned(body.id, String(body.token)))) { id = body.id; token = String(body.token); }
  else { id = randomUUID(); token = randomBytes(24).toString("base64url"); }

  const entry = { id, me, twin, song, genre, artists, contact, at: Date.now() };
  const ops = [["HSET", `u:${id}`, "d", JSON.stringify(entry), "h", sha(token)], ["SADD", `c:${me.city.id}`, id], ["SADD", `t:${twin.city.id}`, id], ["SADD", "all", id]];
  if (email) ops.push(["HSET", `u:${id}`, "em", email]); else if (old && "email" in body) ops.push(["HDEL", `u:${id}`, "em"]);
  if (me.city.country) ops.push(["SADD", cKey(me.city), id]);
  if (isCountryLevel(me.city)) ops.push(["SADD", ckKey(me.city), id]);
  if (old?.d?.me?.city?.country && norm(old.d.me.city.country) !== norm(me.city.country)) ops.push(["SREM", cKey(old.d.me.city), id], ["SREM", ckKey(old.d.me.city), id]);
  if (old?.d?.me?.city && isCountryLevel(old.d.me.city) && !isCountryLevel(me.city)) ops.push(["SREM", ckKey(old.d.me.city), id]);
  if (old && old.d?.me?.city?.id && old.d.me.city.id !== me.city.id) ops.push(["SREM", `c:${old.d.me.city.id}`, id]);
  if (old && old.d?.twin?.city?.id && old.d.twin.city.id !== twin.city.id) ops.push(["SREM", `t:${old.d.twin.city.id}`, id]);
  await pipe(ops);
  if (!old) countCache.at = 0;

  // twin city given as a whole country -> anyone living in that country; otherwise that city,
  // plus people who typed the country itself as their own city
  let pool = isCountryLevel(twin.city) ? await cmd("SMEMBERS", cKey(twin.city))
    : [...new Set([...(await cmd("SMEMBERS", `c:${twin.city.id}`)), ...(twin.city.country ? await cmd("SMEMBERS", ckKey(twin.city)) : [])])];
  const ids = pool.filter(x => x !== id).slice(0, 500);
  const people = await loadUsers(ids);

  const matches = [], toNotify = [], near = [];
  for (const o of people) {
    if (!o.me || !o.twin || o.id === id) continue;
    const fwd = compare(twin, o.me);
    // "near twins": in your twin's city, off by two details. No contact, ever.
    if (fwd.miss.length === 2 || (fwd.miss.length === 1 && signOff(fwd))) { near.push({ me: o.me, song: o.song || null, genre: o.genre || null, off: fwd.miss, score: fwd.hit.length }); continue; }
    if (fwd.miss.length > 1) continue;
    const back = o.twin.city?.id === me.city.id ? compare(o.twin, me) : { hit: [], miss: ["city"] };
    let shared = null; // twins see the same shared genre and artist count
    if (genre && o.genre) shared = norm(genre) === norm(o.genre);
    if (artists != null && o.artists != null) shared = (shared ?? true) && artists === o.artists;
    const mutual = back.miss.length <= 1 && !signOff(back) && shared !== false;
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
  near.sort((a, b) => b.score - a.score);

  // people whose twin lives in YOUR city, and how many of them describe someone like you
  let looking = 0, forYou = 0, seekers = [];
  try {
    const lids = (await cmd("SMEMBERS", `t:${me.city.id}`)).filter(x => x !== id).slice(0, 500);
    const lp = await loadUsers(lids);
    looking = lp.length;
    const fy = lp.filter(o => o.twin).map(o => ({ o, c: compare(o.twin, me) })).filter(x => x.c.miss.length <= 2 && !signOff(x.c)).sort((a, b) => a.c.miss.length - b.c.miss.length);
    forYou = fy.length;
    // who is looking for someone like you: their own card only, never their contact
    const top = fy.slice(0, 3);
    const wv = top.length ? await pipe(top.map(({ o }) => ["HGET", `u:${o.id}`, "waves"])) : [];
    seekers = top.map(({ o, c }, i) => ({ ref: o.id, waved: (() => { try { return JSON.parse(wv[i] || "[]").some(w => w.from === id); } catch { return false; } })(), me: { city: { name: o.me.city.name, country: o.me.city.country }, age: o.me.age, sign: o.me.sign, time: o.me.time || null }, song: o.song || null, off: c.miss }));
  } catch {}
  const label = [me.city.name, me.city.country].filter(Boolean).join(", ");
  await Promise.allSettled(toNotify.slice(0, 10).map(oid => Promise.race([notify(oid, id, label), new Promise(r => setTimeout(r, 4000))])));
  return json({ id, token, matches: matches.slice(0, 20).map(({ score, ...m }) => m), inCity: people.length,
    near: near.slice(0, 3).map(({ score, ...m }) => m), looking, forYou, seekers,
    waves: (old?.waves || []).slice(-5).reverse().map(({ from, ...w }) => w) });
}
