/* Service worker: ทำให้แอปเปิดได้แบบ offline
   - แอป/ไลบรารี: เก็บไว้ล่วงหน้า
   - ข้อมูล (eAIP, METAR): ใช้ของใหม่ถ้าต่อเน็ตได้ ไม่ได้ใช้ของล่าสุดที่เก็บไว้
   - ภาพแผนที่: เก็บภาพที่เคยเปิดดู (สูงสุด ~6000 ภาพ) */
const V = "vfr-v305";
const SHELL = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "eaip_data.json", "metar.json", "notam.json", "BASE_template.xlsx", "contacts_template.xlsx", "provinces.json", "ppc_tpl.json",
  "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css",
  "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js",
  "https://cdn.jsdelivr.net/npm/mgrs@2.1.0/dist/mgrs.min.js",
  "https://cdn.jsdelivr.net/npm/leaflet-rotate@0.2.8/dist/leaflet-rotate.js",
  "https://cdn.jsdelivr.net/npm/leaflet-velocity@2.1.4/dist/leaflet-velocity.min.js",
  "https://cdn.jsdelivr.net/npm/leaflet-velocity@2.1.4/dist/leaflet-velocity.min.css",
  "fpl_template.pdf", "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js",
  "https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js", "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/lottie-web/5.12.2/lottie.min.js",
  "https://cdn.jsdelivr.net/npm/pmtiles@3.2.1/dist/pmtiles.js"];
const TILE_HOSTS = ["arcgisonline.com", "opentopomap.org", "tile.openstreetmap.org", "tilecache.rainviewer.com", "elevation-tiles-prod", "basemaps.cartocdn.com"];
const MAX_TILES = 6000;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: "reload" })).catch(() => null)))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== "vfr-tiles" && k !== "vfr-offline" && k !== "vfr-lz").map(k => caches.delete(k)))));
  self.clients.claim();
});

async function trimTiles() {
  const c = await caches.open("vfr-tiles"); const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  // ภาพแผนที่: cache-first
  if (TILE_HOSTS.some(h => url.hostname.includes(h) || url.pathname.includes(h))) {
    // โหลดแผนที่ออฟไลน์ (หน้าแอปเก็บเองใน vfr-offline) → ส่งผ่าน ไม่เก็บซ้ำใน vfr-tiles
    if (url.searchParams.has("vfroff")) { url.searchParams.delete("vfroff"); e.respondWith(fetch(url.href, { mode: "cors", credentials: "omit" })); return; }
    e.respondWith(caches.open("vfr-tiles").then(async c => {
      const off = await caches.open("vfr-offline").then(o => o.match(req.url)).catch(() => null);
      if (off) return off;
      const hit = await c.match(req);
      // คำขอแบบ CORS (เช่น ตอนสร้าง PDF จากภาพ) ใช้ภาพที่เก็บแบบ opaque ไม่ได้ → ดึงใหม่
      if (hit && !(req.mode === "cors" && hit.type === "opaque")) return hit;
      try { const res = await fetch(req); if (res.ok || res.type === "opaque") { c.put(req, res.clone()); if (Math.random() < 0.02) trimTiles(); } return res; }
      catch (err) { return hit || new Response("", { status: 504 }); }
    }));
    return;
  }
  // ไลบรารี/ฟอนต์จาก CDN: cache-first
  if (/cdnjs|jsdelivr|unpkg|fonts\.(googleapis|gstatic)/.test(url.hostname)) {
    // เก็บเฉพาะไฟล์ที่โหลดสำเร็จ (ไม่เก็บ 404/500 ค้างไว้) · คำขอแบบ CORS (มี integrity) ใช้ไฟล์ opaque เดิมไม่ได้
    e.respondWith(caches.match(req).then(hit => (hit && !(req.mode === "cors" && hit.type === "opaque")) ? hit : fetch(req).then(res => { if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(req, cp)); } return res; }).catch(() => hit || Response.error())));
    return;
  }
  // หน้าแอปและข้อมูลของแอป + พยากรณ์: network-first
  if (url.origin === location.origin || url.hostname.includes("open-meteo.com") || url.hostname.includes("rainviewer.com")) {
    e.respondWith(fetch(req).then(res => { if (res.ok) { const cp = res.clone(); caches.open(V).then(c => c.put(req, cp)); } return res; })
      .catch(() => caches.match(req, { ignoreSearch: url.origin === location.origin }).then(hit => hit || (url.origin === location.origin ? caches.match("index.html") : Response.error()))));
  }
});
