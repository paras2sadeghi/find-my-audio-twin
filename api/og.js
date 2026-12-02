import { ImageResponse } from "@vercel/og";

const RECORDS = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="440" viewBox="0 0 440 440"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4ecd"/><stop offset=".52" stop-color="#7c5cff"/><stop offset="1" stop-color="#1ed760"/></linearGradient></defs><rect x="20" y="60" width="230" height="320" rx="28" fill="#242424" transform="rotate(-7 135 220)"/><rect x="190" y="40" width="230" height="320" rx="28" fill="url(#g)" transform="rotate(6 305 200)"/><circle cx="220" cy="200" r="44" fill="#1ed760" stroke="#121212" stroke-width="10"/></svg>`;

async function font(family) {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family}`)).text();
    const url = css.match(/src:\s*url\(([^)]+)\)\s*format\('(?:truetype|opentype)'\)/)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch { return null; }
}

const h = (type, style, ...children) => ({ type, props: { style, children: children.length > 1 ? children : children[0] } });

export async function GET() {
  const [black, regular] = await Promise.all([font("Figtree:wght@900"), font("Figtree:wght@600")]);
  const fonts = [];
  if (black) fonts.push({ name: "AB", data: black, weight: 400, style: "normal" });
  if (regular) fonts.push({ name: "AR", data: regular, weight: 400, style: "normal" });
  const img = { type: "img", props: { src: "data:image/svg+xml;base64," + Buffer.from(RECORDS).toString("base64"), width: 440, height: 440, style: { position: "absolute", right: 40, top: 95 } } };
  const tree = h("div", { width: "100%", height: "100%", display: "flex", background: "#121212", backgroundImage: "radial-gradient(circle at 85% 10%, rgba(124,92,255,.45), transparent 55%), radial-gradient(circle at 0% 100%, rgba(30,215,96,.3), transparent 50%)", color: "#ffffff", position: "relative" },
    h("div", { display: "flex", flexDirection: "column", position: "absolute", left: 80, top: 90, width: 640 },
      h("div", { fontFamily: "AB", fontSize: 26, color: "#1ed760", marginBottom: 18 }, "FOR SPOTIFY WRAPPED 2026"),
      h("div", { fontFamily: "AB", fontSize: 92, lineHeight: 1, letterSpacing: -2 }, "Find your Audio Twin."),
      h("div", { fontFamily: "AR", fontSize: 32, lineHeight: 1.3, marginTop: 24, color: "#b3b3b3" }, "Wrapped paired you with a stranger. Upload your screenshot and find them."),
      h("div", { display: "flex", marginTop: 34, background: "#1ed760", color: "#000000", fontFamily: "AB", fontSize: 28, padding: "14px 30px", borderRadius: 999, alignSelf: "flex-start" }, "Find my twin")
    ),
    img
  );
  return new ImageResponse(tree, { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, s-maxage=604800, max-age=86400" } });
}
