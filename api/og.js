import { ImageResponse } from "@vercel/og";

const pts = [];
for (let i = 0; i < 32; i++) { const a = i * Math.PI / 16, r = i % 2 ? 95 : 210; pts.push(`${(220 + Math.cos(a) * r).toFixed(1)},${(220 + Math.sin(a) * r).toFixed(1)}`); }
const STAR = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="440" viewBox="0 0 440 440"><polygon points="${pts.join(" ")}" fill="#111"/></svg>`;

async function font(family) {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family}`)).text();
    const url = css.match(/src:\s*url\(([^)]+)\)\s*format\('(?:truetype|opentype)'\)/)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch { return null; }
}

const h = (type, style, ...children) => ({ type, props: { style, children: children.length > 1 ? children : children[0] } });

export async function GET() {
  const [head, body] = await Promise.all([font("Big+Shoulders+Display:wght@900"), font("Instrument+Sans:wght@700")]);
  const fonts = [];
  if (head) fonts.push({ name: "H", data: head, weight: 400, style: "normal" });
  if (body) fonts.push({ name: "B", data: body, weight: 400, style: "normal" });
  const star = { type: "img", props: { src: "data:image/svg+xml;base64," + Buffer.from(STAR).toString("base64"), width: 440, height: 440, style: { position: "absolute", right: -60, top: -40 } } };
  const tree = h("div", { width: "100%", height: "100%", display: "flex", background: "#ff3ea5", color: "#111", position: "relative" },
    star,
    h("div", { display: "flex", flexDirection: "column", position: "absolute", left: 70, top: 56, width: 860 },
      h("div", { fontFamily: "B", fontSize: 28 }, "WRAPPED 2026 · AUDIO TWIN"),
      h("div", { fontFamily: "H", fontSize: 110, lineHeight: 0.9, marginTop: 22, textTransform: "uppercase" }, "Somewhere out there, someone listens like you.")
    ),
    h("div", { display: "flex", position: "absolute", left: 0, right: 0, bottom: 0, height: 96, background: "#111", alignItems: "center", paddingLeft: 70, color: "#ff3ea5", fontFamily: "H", fontSize: 56 }, "FIND YOUR AUDIO TWIN")
  );
  return new ImageResponse(tree, { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, s-maxage=604800, max-age=86400" } });
}
