import { SIGNS, TIMES, geocode, songSearch, json, limited, str } from "../lib/core.js";

const MODEL = "google/gemini-2.5-flash";

const PROMPT = `You read screenshots from Spotify Wrapped 2026. Find the "Audio Twin" story: it describes ANOTHER listener (the user's twin), e.g. "Don't freak out, but you have a twin", where they're based, their age, star sign, when they listen most, maybe the year they joined Spotify, how many top artists they share, a shared top genre, and a song gifted from the twin's top tracks.
The screenshots may be in any language. Translate values to English: city and country in their usual English names, star sign as its English name.
Reply with JSON only, using exactly these keys (null when not visible):
{"found": boolean, "city": string|null, "country": string|null, "age": integer|null, "sign": one of ${JSON.stringify(SIGNS)} or null, "time": the closest of ${JSON.stringify(TIMES)} or null, "year": integer|null, "artists": integer|null (number of shared top artists), "genre": string|null (shared top genre), "song_title": string|null, "song_artist": string|null}
"found" is false if no Audio Twin information is visible. Never guess values that are not on screen.`;

export async function POST(request) {
  if (limited(request, "read", 8, 60_000)) return json({ error: "Too many screenshots at once. Try again in a minute." }, 429);
  const body = await request.json().catch(() => null);
  const images = Array.isArray(body?.images) ? body.images.slice(0, 3) : [];
  if (!images.length || images.some(i => typeof i !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(i) || i.length > 2_500_000))
    return json({ error: "Please upload a JPG or PNG screenshot." }, 400);

  const token = request.headers.get("x-vercel-oidc-token") || process.env.VERCEL_OIDC_TOKEN || process.env.AI_GATEWAY_API_KEY;
  if (!token) return json({ error: "Screenshot reading isn't available right now. Please type it in." }, 503);

  let out;
  try {
    const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: PROMPT },
          { role: "user", content: [{ type: "text", text: "Read my Audio Twin from these screenshots." }, ...images.map(url => ({ type: "image_url", image_url: { url } }))] }
        ]
      })
    });
    const d = await r.json();
    if (!r.ok) { console.error("gateway", r.status, JSON.stringify(d).slice(0, 500)); return json({ error: "Screenshot reading is taking a short break." }, 503); }
    const text = d.choices?.[0]?.message?.content || "";
    out = JSON.parse(text.replace(/^```(json)?|```$/g, "").trim());
  } catch (e) {
    console.error("read failed", e?.message);
    return json({ error: "Couldn't read that screenshot. Try another one, or type it in." }, 502);
  }

  if (!out || !out.found) return json({ found: false });

  const age = parseInt(out.age, 10);
  const year = parseInt(out.year, 10);
  const artists = parseInt(out.artists, 10);
  const twin = {
    city: null,
    cityText: str([out.city, out.country].filter(Boolean).join(", "), 80),
    age: age >= 10 && age <= 99 ? age : null,
    sign: SIGNS.includes(out.sign) ? out.sign : null,
    time: TIMES.includes(out.time) ? out.time : null,
    year: year >= 2006 && year <= 2030 ? year : null
  };
  if (out.city) {
    const [c] = await geocode(out.city, out.country);
    if (c) twin.city = c;
  }
  let song = null;
  if (out.song_title) {
    const [s] = await songSearch(`${out.song_title} ${out.song_artist || ""}`);
    song = s && s.title ? s : { title: str(out.song_title, 120), artist: str(out.song_artist, 120), art: "" };
  }
  return json({
    found: true, twin, song,
    genre: out.genre ? str(out.genre, 60) : null,
    artists: artists >= 0 && artists <= 100 ? artists : null
  });
}
