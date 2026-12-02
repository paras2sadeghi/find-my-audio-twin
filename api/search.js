import { geocode, songSearch, json, limited } from "../lib/core.js";

export async function GET(request) {
  if (limited(request, "search", 120, 60_000)) return json({ error: "Slow down a little." }, 429);
  const u = new URL(request.url);
  const type = u.searchParams.get("type"), q = u.searchParams.get("q") || "";
  const results = type === "city" ? await geocode(q) : type === "song" ? await songSearch(q) : [];
  return json({ results }, 200, { "cache-control": "public, s-maxage=86400, max-age=300" });
}
