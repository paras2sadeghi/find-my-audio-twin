import { ImageResponse } from "@vercel/og";

async function font(family) {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family}`)).text();
    const url = css.match(/src:\s*url\(([^)]+)\)\s*format\('(?:truetype|opentype)'\)/)?.[1];
    return url ? await (await fetch(url)).arrayBuffer() : null;
  } catch { return null; }
}
const h = (type, style, ...children) => ({ type, props: { style, children: children.length > 1 ? children : children[0] } });

export async function GET() {
  const [head, body] = await Promise.all([font("Archivo:wdth,wght@125,800"), font("Instrument+Sans:wght@600")]);
  const fonts = [];
  if (head) fonts.push({ name: "H", data: head, weight: 400, style: "normal" });
  if (body) fonts.push({ name: "B", data: body, weight: 400, style: "normal" });
  const tree = h("div", { width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", position: "relative", color: "#cdf564", background: "#121212",
      backgroundImage: "radial-gradient(circle at 15% 105%, rgba(255,90,122,.55), transparent 32%), radial-gradient(circle at 50% 118%, rgba(185,242,90,.5), transparent 34%), radial-gradient(circle at 88% 108%, rgba(94,231,240,.5), transparent 32%), radial-gradient(circle at 50% -30%, rgba(167,160,255,.45), transparent 45%)" },
    h("div", { display: "flex", width: 84, height: 84, borderRadius: 999, background: "#fff", alignItems: "center", justifyContent: "center", marginBottom: 34 },
      { type: "div", props: { style: { display: "flex", width: 52, height: 30, position: "relative" }, children: [
        { type: "div", props: { style: { position: "absolute", left: 0, top: 0, width: 30, height: 30, borderRadius: 999, border: "5px solid #121212" } } },
        { type: "div", props: { style: { position: "absolute", left: 22, top: 0, width: 30, height: 30, borderRadius: 999, border: "5px solid #121212" } } }] } }),
    h("div", { fontFamily: "H", fontSize: 64, lineHeight: 1.08, textAlign: "center", width: 1000, display: "flex", justifyContent: "center" }, "Don't freak out, but your twin is out there"),
    h("div", { display: "flex", marginTop: 40, background: "#fff", color: "#121212", fontFamily: "B", fontSize: 30, padding: "16px 36px", borderRadius: 999 }, "Find your Audio Twin")
  );
  return new ImageResponse(tree, { width: 1200, height: 630, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, s-maxage=604800, max-age=86400" } });
}
