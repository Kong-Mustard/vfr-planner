/* VFR Planner — ตัวกลางดึง METAR/TAF (Cloudflare Worker)
   aviationweather.gov ไม่เปิด CORS → เบราว์เซอร์ดึงตรงไม่ได้ · Worker นี้ดึงแทนแล้วส่งต่อพร้อม CORS header
   ใช้: https://<ชื่อ>.workers.dev/?kind=metar&ids=VTBD,VTBS   (kind = metar | taf)
   แคชไว้ 3 นาที กันยิง NOAA ถี่เกิน · รับเฉพาะรหัส ICAO 4 ตัว · ไม่เก็บข้อมูลผู้ใช้ */
const ALLOW = ["https://kong-mustard.github.io", "http://localhost", "http://127.0.0.1"];
export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOW.some(a => origin === a || origin.startsWith(a + ":")) ? origin : ALLOW[0],
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Vary": "Origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "GET") return new Response("method", { status: 405, headers: cors });
    const u = new URL(req.url);
    const kind = u.searchParams.get("kind");
    const ids = (u.searchParams.get("ids") || "").toUpperCase();
    if (!["metar", "taf"].includes(kind) || !/^[A-Z0-9]{4}(,[A-Z0-9]{4}){0,199}$/.test(ids))
      return new Response(JSON.stringify({ error: "bad request" }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
    const src = `https://aviationweather.gov/api/data/${kind}?ids=${ids}&format=json` + (kind === "metar" ? "&hours=3" : "");
    const cache = caches.default, key = new Request(src);
    let r = await cache.match(key);
    if (!r) {
      let up;
      try {
        up = await fetch(src, { headers: { "User-Agent": "vfr-planner-proxy" }, cf: { cacheTtl: 0 } });
      } catch (e) {
        return new Response(JSON.stringify({ error: "upstream " + e.message }), { status: 502, headers: { ...cors, "Content-Type": "application/json" } });
      }
      if (!up.ok) return new Response(JSON.stringify({ error: "upstream " + up.status }), { status: 502, headers: { ...cors, "Content-Type": "application/json" } });
      r = new Response(await up.text(), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=180" } });
      ctx.waitUntil(cache.put(key, r.clone()));
    }
    const out = new Response(r.body, r);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    out.headers.set("Cache-Control", "no-store");
    return out;
  },
};
