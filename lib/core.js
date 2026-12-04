import { createHash } from "node:crypto";

export const SIGNS = ["Aries","Taurus","Gemini","Cancer","Leo","Virgo","Libra","Scorpio","Sagittarius","Capricorn","Aquarius","Pisces"];
export const TIMES = ["Early morning","Morning","Afternoon","Early evening","Evening","Night","Late night"];

export const sha = s => createHash("sha256").update(String(s)).digest("hex");
export const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]/gu, "");
export const str = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, n);

export const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

// tiny per-instance rate limiter (best effort)
const hits = new Map();
export function limited(request, key, max, windowMs) {
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "anon";
  const k = key + ":" + ip, now = Date.now();
  const arr = (hits.get(k) || []).filter(t => now - t < windowMs);
  arr.push(now); hits.set(k, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > max;
}

export async function geocode(q, country) {
  q = str(q, 60);
  if (q.length < 2) return [];
  const u = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=10&language=en&format=json`;
  try {
    const r = await fetch(u);
    if (!r.ok) return [];
    const d = await r.json();
    // real places only: cities/towns, plus whole countries (some twin cards only show the country). No islands, airports, etc.
    let res = (d.results || []).filter(x => !x.feature_code || x.feature_code.startsWith("PPL") || x.feature_code.startsWith("PCL")).map(x => ({ id: x.id, name: x.name, region: x.admin1 || "", country: x.country || "", cc: x.country_code || "", lat: x.latitude, lon: x.longitude, pop: x.population || 0, ...(String(x.feature_code || "").startsWith("PCL") ? { whole: true, region: "" } : {}) }));
    if (country) {
      const c = norm(country);
      const f = res.filter(x => norm(x.country) === c || norm(x.cc) === c || norm(x.country).includes(c) || c.includes(norm(x.country)));
      if (f.length) res = f;
    }
    return res.slice(0, 8);
  } catch { return []; }
}

// words of a string, accent-free, for loose matching ("Björk" -> ["bjork"])
const words = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const toSong = x => ({ title: x.trackName, artist: x.artistName, art: String(x.artworkUrl100 || "").replace("100x100", "200x200") });

// Apple's search sometimes hides a famous track (e.g. "Closer" by Nine Inch Nails).
// If the query names an artist that shows up in the results, also read that artist's
// catalogue and put songs whose title is in the query at the top.
export async function songSearch(q) {
  q = str(q, 80);
  if (q.length < 2) return [];
  try {
    const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=25`);
    if (!r.ok) return [];
    const d = await r.json();
    const raw = (d.results || []).filter(x => x.trackName && x.artistName);
    const qw = new Set(words(q));
    const has = s => { const w = words(s); return w.length > 0 && w.every(t => qw.has(t)); };

    let boost = [];
    const artistIds = [...new Set(raw.filter(x => x.artistId && has(x.artistName)).map(x => x.artistId))].slice(0, 2);
    if (artistIds.length) {
      const looks = await Promise.all(artistIds.map(id =>
        fetch(`https://itunes.apple.com/lookup?id=${id}&entity=song&limit=200`).then(x => x.ok ? x.json() : { results: [] }).catch(() => ({ results: [] }))));
      for (const l of looks) {
        const songs = (l.results || []).filter(x => x.wrapperType === "track" && x.trackName && has(x.trackName.replace(/\s*[\(\[].*$/, "")));
        // plain studio versions first ("Closer" before "Closer (Live)")
        songs.sort((a, b) => (/[\(\[]/.test(a.trackName) - /[\(\[]/.test(b.trackName)));
        boost.push(...songs.slice(0, 2));
      }
    }
    const seen = new Set(), out = [];
    for (const x of [...boost, ...raw]) {
      const k = norm(x.trackName) + "|" + norm(x.artistName);
      if (seen.has(k)) continue;
      seen.add(k); out.push(toSong(x));
      if (out.length >= 7) break;
    }
    return out;
  } catch { return []; }
}

export function cleanCity(c) {
  if (!c || typeof c !== "object") return null;
  const id = parseInt(c.id, 10);
  const name = str(c.name, 60);
  if (!(id > 0) || !name) return null;
  const lat = +c.lat, lon = +c.lon;
  return { id, name, region: str(c.region, 60), country: str(c.country, 60), ...(Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : {}) };
}

export function cleanSong(s) {
  if (!s || typeof s !== "object") return null;
  const title = str(s.title, 120), artist = str(s.artist, 120);
  if (!title) return null;
  let art = str(s.art, 300);
  if (!/^https:\/\/[a-z0-9.-]+\.mzstatic\.com\//i.test(art)) art = "";
  return { title, artist, art };
}

// a "city" that is really a whole country (older entries typed "India" as the city)
export const isCountryLevel = c => !!c && !c.region && !!c.country && norm(c.name) === norm(c.country);
