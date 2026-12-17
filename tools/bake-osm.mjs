// One-time data prep: downloads OpenStreetMap features for Berkeley Marina from the
// Overpass API, projects them to local metres and writes them into index.html
// (<script id="geo">). The app itself never calls Overpass.
// Data: © OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright
// Usage: node tools/bake-osm.mjs        (Node 18+, no dependencies)
// Raw responses are cached in tools/.osm-cache/; delete that folder to re-download.
import fs from 'node:fs';
import assert from 'node:assert';

const CORE = [37.852, -122.345, 37.880, -122.297];   // S,W,N,E: full detail (buildings, roads, docks)
const WIDE = [37.800, -122.500, 37.930, -122.240];   // S,W,N,E: coastline only (bay context)
const ORIGIN = [37.866, -122.318];                   // lat,lon of local (0,0): Berkeley Marina harbor
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const HTML = new URL('../index.html', import.meta.url);
const CACHE = new URL('./.osm-cache/', import.meta.url);

const bb = b => `(${b.join(',')})`;
const QUERIES = {
  core: `[out:json][timeout:120];(
    way["man_made"~"^(pier|breakwater|groyne)$"]${bb(CORE)};
    way["highway"]${bb(CORE)};
    nwr["building"]${bb(CORE)};
    nwr["leisure"~"^(park|marina|nature_reserve|playground|pitch|garden)$"]${bb(CORE)};
    nwr["natural"~"^(water|beach|wetland|scrub|grassland)$"]${bb(CORE)};
    way["landuse"~"^(grass|recreation_ground|meadow|village_green)$"]${bb(CORE)};
    way["amenity"="parking"]${bb(CORE)};
  );out geom;`,
  coast: `[out:json][timeout:120];way["natural"="coastline"]${bb(WIDE)};out geom;`,
};

async function overpass(name) {
  const file = new URL(name + '.json', CACHE);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  for (let attempt = 0, wait = 10; attempt < 8; attempt++, wait *= 2) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: QUERIES[name] }), headers: { 'User-Agent': 'osm-bake-script/1.0' } });
      const text = await r.text();
      if (r.ok && text.startsWith('{')) {
        fs.mkdirSync(CACHE, { recursive: true });
        fs.writeFileSync(file, text);
        return JSON.parse(text);
      }
      console.warn(`${name}: ${url} -> HTTP ${r.status}, retrying in ${wait}s`);
    } catch (e) { console.warn(`${name}: ${url} -> ${e.message}, retrying in ${wait}s`); }
    await new Promise(res => setTimeout(res, wait * 1000));
  }
  throw new Error(`Overpass unavailable for "${name}" — try again later`);
}

// ---- geometry helpers (x = metres east, y = metres north of ORIGIN) ----
const KX = 111320 * Math.cos(ORIGIN[0] * Math.PI / 180), KY = 110574;
const proj = g => g.map(p => [(p.lon - ORIGIN[1]) * KX, (p.lat - ORIGIN[0]) * KY]);
const rect = b => [(b[1] - ORIGIN[1]) * KX, (b[0] - ORIGIN[0]) * KY, (b[3] - ORIGIN[1]) * KX, (b[2] - ORIGIN[0]) * KY];
const R_CORE = rect(CORE), R_WIDE = rect(WIDE);
const key = p => p[0].toFixed(2) + ',' + p[1].toFixed(2);
const closed = a => a.length > 3 && key(a[0]) === key(a[a.length - 1]);
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// Join open ways sharing end nodes into longer chains (coastline must keep direction).
function join(ways, allowReverse) {
  const out = ways.map(w => w.slice());
  for (let merged = true; merged;) {
    merged = false;
    outer: for (let i = 0; i < out.length; i++) for (let j = 0; j < out.length; j++) {
      if (i === j || closed(out[i]) || closed(out[j])) continue;
      const a = out[i]; let b = out[j];
      if (allowReverse && key(a.at(-1)) === key(b.at(-1))) b = b.slice().reverse();
      if (key(a.at(-1)) === key(b[0])) { out[i] = a.concat(b.slice(1)); out.splice(j, 1); merged = true; break outer; }
    }
  }
  return out;
}

function clipSeg(a, b, [x0, y0, x1, y1]) { // Liang–Barsky
  let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [lerp(a, b, t0), lerp(a, b, t1), t1];
}

function clipLine(pts, r) {
  const out = []; let cur = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const s = clipSeg(pts[i], pts[i + 1], r);
    if (!s) { if (cur) out.push(cur), cur = null; continue; }
    if (!cur) cur = [s[0]];
    cur.push(s[1]);
    if (s[2] < 1) out.push(cur), cur = null;
  }
  if (cur) out.push(cur);
  return out.filter(l => l.length > 1);
}

function clipPoly(poly, [x0, y0, x1, y1]) { // Sutherland–Hodgman
  const ix = (a, b, k, v) => lerp(a, b, (v - a[k]) / (b[k] - a[k]));
  let out = poly;
  for (const [k, v, sgn] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const inp = out, inside = p => (p[k] - v) * sgn >= 0; out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length];
      if (inside(b)) { if (!inside(a)) out.push(ix(a, b, k, v)); out.push(b); } else if (inside(a)) out.push(ix(a, b, k, v));
    }
    if (out.length < 3) return [];
  }
  return out;
}

function simplify(pts, tol) { // Douglas–Peucker
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop(); const [ax, ay] = pts[s], [bx, by] = pts[e];
    const L = Math.hypot(bx - ax, by - ay) || 1e-9; let md = 0, mi = -1;
    for (let i = s + 1; i < e; i++) {
      const d = L > 1e-6 ? Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
      if (d > md) md = d, mi = i;
    }
    if (md > tol) { keep[mi] = 1; stack.push([s, mi], [mi, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const area = p => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const centroid = p => { let x = 0, y = 0; const A = area(p) || 1e-9;
  p.forEach((a, i) => { const b = p[(i + 1) % p.length], c = a[0] * b[1] - b[0] * a[1]; x += (a[0] + b[0]) * c; y += (a[1] + b[1]) * c; });
  return [x / (6 * A), y / (6 * A)]; };
const inRect = (p, r) => p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
const pip = (p, ring) => { let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
  return c; };

// Coastline -> land polygons. OSM coastlines keep land on the LEFT, so each clipped piece is
// closed by walking the clip-rectangle boundary counter-clockwise to the next entry point.
function landFromCoast(ways, r) {
  const W = r[2] - r[0], H = r[3] - r[1], P = 2 * (W + H);
  const s = ([x, y]) => { // position along the CCW perimeter, starting at the SW corner
    const d = [Math.abs(y - r[1]), Math.abs(x - r[2]), Math.abs(y - r[3]), Math.abs(x - r[0])], e = d.indexOf(Math.min(...d));
    return [x - r[0], W + y - r[1], W + H + r[2] - x, 2 * W + H + r[3] - y][e] % P;
  };
  const corners = [[r[0], r[1], 0], [r[2], r[1], W], [r[2], r[3], W + H], [r[0], r[3], 2 * W + H]];
  const rings = [], pieces = [];
  for (const c of join(ways, false)) {
    if (closed(c)) { const p = clipPoly(c.slice(0, -1), r); if (p.length) rings.push(p); continue; }
    for (const piece of clipLine(c, r)) {
      const onEdge = p => Math.min(Math.abs(p[0] - r[0]), Math.abs(p[0] - r[2]), Math.abs(p[1] - r[1]), Math.abs(p[1] - r[3])) < 0.5;
      if (onEdge(piece[0]) && onEdge(piece.at(-1))) pieces.push(piece);
      else console.warn('coastline piece ends inside the clip box (incomplete OSM data?) — skipped');
    }
  }
  const used = new Set();
  for (let i0 = 0; i0 < pieces.length; i0++) {
    if (used.has(i0)) continue;
    const ring = [];
    for (let i = i0, guard = 0; guard++ < pieces.length + 1;) {
      used.add(i); ring.push(...pieces[i]);
      const se = s(pieces[i].at(-1)); let best = -1, bd = Infinity;
      pieces.forEach((p, j) => { if (used.has(j) && j !== i0) return; const d = (s(p[0]) - se + P) % P; if (d < bd) bd = d, best = j; });
      corners.map(c => [c, (c[2] - se + P) % P]).filter(([, d]) => d > 0 && d < bd).sort((a, b) => a[1] - b[1]).forEach(([c]) => ring.push([c[0], c[1]]));
      if (best === i0 || best < 0) break;
      i = best;
    }
    rings.push(ring);
  }
  return rings;
}

// self-check: a coastline running south through a 10×10 box leaves the east half (area 50) as land
{ const r = landFromCoast([[[5, 12], [5, -2]]], [0, 0, 10, 10]); assert(r.length === 1 && Math.abs(Math.abs(area(r[0])) - 50) < 1e-6, 'landFromCoast'); }

// ---- classify OSM elements ----
const outerRings = e => e.type === 'way' ? [proj(e.geometry)]
  : join((e.members || []).filter(m => m.role === 'outer' && m.geometry).map(m => proj(m.geometry)), true); // shortcut: inner rings (courtyards) ignored
const polys = e => outerRings(e).filter(closed).map(r => r.slice(0, -1));
const num = v => { const n = parseFloat(String(v || '').replace(',', '.')); return isFinite(n) ? n : null; };
const ROAD = { motorway: [0, 14], trunk: [0, 12], motorway_link: [0, 7], primary: [1, 10], secondary: [1, 9], tertiary: [1, 8],
  tertiary_link: [1, 6], unclassified: [1, 6], residential: [1, 6], service: [1, 4], pedestrian: [2, 4], track: [2, 3],
  cycleway: [2, 2.5], footway: [2, 2], path: [2, 2] };
const r1 = v => Math.round(v * 2) / 2; // 0.5 m precision
const flat = pts => pts.flatMap(p => [r1(p[0]), r1(p[1])]);

const core = await overpass('core'), coast = await overpass('coast');
const landRings = landFromCoast(coast.elements.filter(e => e.geometry).map(e => proj(e.geometry)), R_WIDE);
const greenRaw = [];
const G = { green: [], sand: [], paved: [], water: [], pierAreas: [], pierLines: [], breakwaters: [], roads: [], buildings: [], marina: [], labels: [] };
const addPoly = (list, p, tol = 0.5, prefix = []) => { const c = clipPoly(simplify(p, tol), R_CORE); if (c.length > 2) list.push([...prefix, ...flat(c)]); };
const addLine = (list, l, prefix = []) => clipLine(simplify(l, 0.5), R_CORE).forEach(c => list.push([...prefix, ...flat(c)]));

for (const e of core.elements) {
  const t = e.tags || {};
  if (e.type === 'node') continue;
  if (t.building) {
    const h = num(t.height) ?? (num(t['building:levels']) ? num(t['building:levels']) * 3.2 + 1 : 6);
    for (const p of polys(e)) if (inRect(centroid(p), R_CORE)) G.buildings.push([r1(Math.min(h, 80)), ...flat(simplify(p, 0.3))]);
  } else if (t.highway && e.type === 'way' && ROAD[t.highway] && t.area !== 'yes' && !/^(parking_aisle|driveway|drive-through)$/.test(t.service || '')) {
    addLine(G.roads, proj(e.geometry), ROAD[t.highway]);
  } else if (/^(pier|breakwater|groyne)$/.test(t.man_made || '')) {
    const g = proj(e.geometry), floating = t.floating === 'yes' || (t.floating !== 'no' && /dock/i.test(t.name || '')) ? 1 : 0;
    if (t.man_made !== 'pier') addLine(G.breakwaters, g);
    else if (closed(g) && t.area !== 'no') addPoly(G.pierAreas, g.slice(0, -1), 0.3, [floating]);
    else addLine(G.pierLines, g, [floating, num(t.width) || 2.5]);
  } else if (t.leisure === 'marina') {
    for (const p of polys(e)) G.marina.push(flat(p));
  } else if (t.natural === 'water') {
    for (const p of polys(e)) addPoly(G.water, p, 1);
  } else if (t.natural === 'beach') {
    for (const p of polys(e)) addPoly(G.sand, p);
  } else if (t.leisure || t.landuse || t.natural) {
    greenRaw.push(...polys(e));
  } else if (t.amenity === 'parking' && e.type === 'way' && closed(proj(e.geometry))) {
    addPoly(G.paved, proj(e.geometry).slice(0, -1));
  }
  // Place labels: named parks / marina / pier big enough to read from the default view
  if (t.name && /^(park|marina|nature_reserve)$/.test(t.leisure || '') || /Pier$/.test(t.name || '')) {
    for (const p of polys(e)) { const c = centroid(p); if (Math.abs(area(p)) > 15000 && inRect(c, R_CORE)) G.labels.push([t.name, r1(c[0]), r1(c[1])]); }
  }
}
const fwy = core.elements.find(e => e.tags?.highway === 'motorway' && e.geometry?.length > 4);
if (fwy) { const g = proj(fwy.geometry), m = g[g.length >> 1]; if (inRect(m, R_CORE)) G.labels.push(['I-80 / Eastshore Fwy', r1(m[0]), r1(m[1])]); }

// Some park boundaries (e.g. McLaughlin Eastshore State Park) include open water; drawing them as
// lawn would hide real water, so drop park polygons that are more than 20% water (grid sampling).
const waterRings = G.water.map(f => { const r = []; for (let i = 0; i < f.length; i += 2) r.push([f[i], f[i + 1]]); return r; });
const onLand = p => landRings.some(r => pip(p, r)) && !waterRings.some(r => pip(p, r));
for (const p of greenRaw) {
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let n = 0, wet = 0;
  for (let i = 0.5; i < 15; i++) for (let j = 0.5; j < 15; j++) {
    const q = [x0 + (x1 - x0) * i / 15, y0 + (y1 - y0) * j / 15];
    if (pip(q, p)) { n++; if (!onLand(q)) wet++; }
  }
  if (!n || wet / n <= 0.2) addPoly(G.green, p);
}
G.land = landRings.map(p => flat(simplify(p, 1.5)));

const out = { source: '© OpenStreetMap contributors (ODbL 1.0), via Overpass API', baked: new Date().toISOString().slice(0, 10),
  origin: ORIGIN, core: R_CORE.map(r1), wide: R_WIDE.map(r1), ...G };
const json = JSON.stringify(out).replace(/</g, '\\u003c');
const html = fs.readFileSync(HTML, 'utf8');
const re = /(<script id="geo" type="application\/json">)[\s\S]*?(<\/script>)/;
if (!re.test(html)) throw new Error('index.html has no <script id="geo" type="application/json"> block');
fs.writeFileSync(HTML, html.replace(re, (_, a, b) => a + json + b));
console.log(`Baked ${(json.length / 1024).toFixed(0)} KB:`, Object.entries(G).map(([k, v]) => `${k}=${v.length}`).join(' '));
