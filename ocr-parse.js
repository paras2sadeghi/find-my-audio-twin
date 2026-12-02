// Turns OCR text from Audio Twin screenshots into card fields. Runs in the browser (and in Node for tests).
(function (root) {
  const SIGNS = ["Aries","Taurus","Gemini","Cancer","Leo","Virgo","Libra","Scorpio","Sagittarius","Capricorn","Aquarius","Pisces"];
  // longest phrases first so "early evening" wins over "evening"
  const TIMES = [
    ["Early morning", /early (in the )?morning|crack of dawn|dawn/],
    ["Late night", /late[- ]?night|late at night|after midnight|midnight|small hours/],
    ["Early evening", /early (in the )?evening/],
    ["Afternoon", /afternoon/],
    ["Morning", /morning/],
    ["Evening", /evening/],
    ["Night", /night/]
  ];
  const clean = s => s.replace(/[|_~`^*{}\[\]<>]/g, " ").replace(/[ \t]+/g, " ").trim();

  function parseTwin(raw) {
    const text = clean(String(raw || "").replace(/\r/g, ""));
    const lines = text.split("\n").map(clean).filter(Boolean);
    const flat = lines.join(" ");
    const low = flat.toLowerCase();
    const out = { city: null, country: null, age: null, sign: null, time: null, year: null, artists: null, genre: null, song_title: null, song_artist: null };

    // place: "based in City, Country" (may wrap to the next line)
    let m = flat.match(/based in[:\s]+([^,\n.!?]{2,40}),\s*([A-Za-zÀ-ÿ' .-]{2,40})/i);
    if (!m) m = flat.match(/(?:lives in|from|located in)[:\s]+([^,\n.!?]{2,40}),\s*([A-Za-zÀ-ÿ' .-]{2,40})/i);
    if (m) { out.city = m[1].trim(); out.country = m[2].trim().split(/\s{2,}| (?=[A-Z][a-z]+ )/)[0].replace(/\b(they|their|and)\b.*$/i, "").trim(); }
    else {
      const ln = lines.find(l => /^[A-ZÀ-Ý][\wÀ-ÿ' .-]{1,30},\s*[A-ZÀ-Ý][\wÀ-ÿ' .-]{1,30}$/.test(l));
      if (ln) { const [c, k] = ln.split(","); out.city = c.trim(); out.country = k.trim(); }
    }

    // age
    m = low.match(/they(?:'|’)?re\s+(\d{2})\b/) || low.match(/\b(\d{2})\s*(?:years?|yrs?|y\/o|yo)\b/) || low.match(/\bage[d:]?\s*(\d{2})\b/) || low.match(/\b(\d{2})\s*(?:,|and)\s*(?:an?\s+)?(?:aries|taurus|gemini|cancer|leo|virgo|libra|scorpio|sagittarius|capricorn|aquarius|pisces)/);
    if (m) { const a = +m[1]; if (a >= 10 && a <= 99) out.age = a; }

    // star sign
    for (const s of SIGNS) if (new RegExp("\\b" + s + "\\b", "i").test(flat)) { out.sign = s; break; }

    // when they listen
    const listenBit = (low.match(/listen[a-z]*[^.!?\n]{0,60}/) || [low])[0];
    for (const [name, re] of TIMES) if (re.test(listenBit)) { out.time = name; break; }
    if (!out.time) for (const [name, re] of TIMES) if (re.test(low)) { out.time = name; break; }

    // joined year
    m = low.match(/(?:joined|since|member|listening since|on spotify)[^0-9]{0,25}((?:19|20)\d\d)/);
    if (m) out.year = +m[1];

    // shared artists / genre
    m = low.match(/(\d{1,3})\s+(?:of\s+your\s+)?(?:shared\s+|common\s+)?(?:top\s+)?artists?/) || low.match(/artists?(?:\s+in\s+common)?[:\s]+(\d{1,3})\b/);
    if (m && +m[1] <= 100) out.artists = +m[1];
    m = flat.match(/genre[:\s]+([A-Za-zÀ-ÿ0-9&' -]{2,40}?)(?:\s{2,}|$|\.|,|\s+(?:they|you|a gift|gift)\b)/i);
    if (m) out.genre = m[1].trim();

    // gifted song: the two lines after a line mentioning "gift"
    const gi = lines.findIndex(l => /gift/i.test(l));
    if (gi >= 0) {
      const after = lines.slice(gi + 1).filter(l => l.length > 1 && !/^(play|listen|share|save|tap|next|\d+:\d+)\b/i.test(l));
      if (after[0]) out.song_title = after[0].replace(/^["“]|["”]$/g, "");
      if (after[1] && after[1].length < 60) out.song_artist = after[1];
    }

    out.found = !!(out.city || out.age || out.sign) && /twin|based|listen|share/i.test(flat);
    return out;
  }

  root.parseTwin = parseTwin;
  if (typeof module !== "undefined") module.exports = { parseTwin };
})(typeof window !== "undefined" ? window : globalThis);
