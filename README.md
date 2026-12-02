# Find Your Audio Twin

An unofficial, fan-made tool for Spotify Wrapped 2026. Wrapped pairs you with an anonymous "Audio Twin". This site helps the two of you find each other.

## How it works
1. Upload your Audio Twin screenshot (a vision model reads it) or type the card in.
2. Add a little about yourself (city, age, star sign).
3. When your card describes someone *and* their card describes you, you're matched and can see each other's contact.

## Stack
- Static `index.html` (no build step)
- Vercel Functions in `api/`
  - `twin.js` – save, match, delete (Vercel Blob storage, entries bucketed by city id)
  - `search.js` – city search (Open-Meteo geocoding) and song search (iTunes Search API)
  - `read.js` – screenshot reading through Vercel AI Gateway
  - `og.js` – link preview image
- Needs `BLOB_READ_WRITE_TOKEN` (set by the connected Blob store). Screenshot reading uses the deployment's OIDC token with AI Gateway.

Not affiliated with, endorsed or sponsored by Spotify.
