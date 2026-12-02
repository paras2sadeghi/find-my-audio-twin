import { ImageResponse } from "@vercel/og";

// topographic contour rings, like the 2026 Wrapped map language
function topo(cx, cy, color) {
  let d = "";
  for (let k = 1; k <= 11; k++) {
    const R = k * 30; let p = "";
    for (let i = 0; i <= 72; i++) { const a = i / 72 * Math.PI * 2, w = 1 + .15 * Math.sin(3 * a + 1.3) + .09 * Math.sin(5 * a + k * .3); p += (i ? "L" : "M") + (cx + Math.cos(a) * R * w).toFixed(1) + " " + (cy + Math.sin(a) * R * w * .85).toFixed(1); }
    d += `<path d="${p}Z" fill="none" stroke="${color}" stroke-width="2" opacity="${(0.6 * (1 - k / 12)).toFixed(2)}"/>`;
  }
  return d;
}
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">${topo(930, 220, "#ff3ecf")}${topo(1080, 560, "#3ef0ff")}<circle cx="930" cy="220" r="14" fill="#ff3ecf"/><circle cx="1080" cy="560" r="14" fill="#3ef0ff"/></svg>`;

async function font(family) {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family}`)).text();
    const url = css.match(/src:\s*url\(([^)]+)\)\s*format\('(?:truetype|opentype)'\)/)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch { return null; }
}
const h = (type, style, ...children) => ({ type, props: { style, children: children.length > 1 ? children : children[0] } });

export async function GET() {
  const [head, body] = await Promise.all([font("Unbounded:wght@800"), font("Instrument+Sans:wght@600")]);
  const fonts = [];
  if (head) fonts.push({ name: "H", data: head, weight: 400, style: "normal" });
  if (body) fonts.push({ name: "B", data: body, weight: 400, style: "normal" });
  const bg = { type: "img", props: { src: "data:image/svg+xml;base64," + Buffer.from(SVG).toString("base64"), width: 1200, height: 630, style: { position: "absolute", left: 0, top: 0 } } };
  const tree = h("div", { width: "100%", height: "100%", display: "flex", position: "relative", color: "#fff", background: "#0b0a10",
      backgroundImage: "radial-gradient(circle at 80% 30%, rgba(255,62,207,.55), transparent 45%), radial-gradient(circle at 95% 95%, rgba(62,240,255,.4), transparent 40%)" },
    bg,
    h("div", { display: "flex", flexDirection: "column", position: "absolute", left: 70, top: 70, width: 820 },
      h("div", { fontFamily: "B", fontSize: 26, color: "rgba(255,255,255,.7)" }, "Wrapped 2026 · Audio Twin"),
      h("div", { display: "flex", flexDirection: "column", fontFamily: "H", fontSize: 58, lineHeight: 1.05, letterSpacing: -2, marginTop: 24 },
        h("div", {}, "Somewhere out there,"), h("div", { color: "#ff3ecf" }, "someone listens"), h("div", { color: "#ff3ecf" }, "like you.")),
      h("div", { display: "flex", marginTop: 44, background: "#ff3ecf", color: "#0b0a10", fontFamily: "B", fontSize: 30, padding: "16px 34px", borderRadius: 999, alignSelf: "flex-start" }, "Find your Audio Twin")
    )
  );
  return new ImageResponse(tree, { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, s-maxage=604800, max-age=86400" } });
}
