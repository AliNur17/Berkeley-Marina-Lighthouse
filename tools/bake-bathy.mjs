// One-time data prep: samples NOAA BlueTopo bathymetry (4 m, NAVD88) for Berkeley Marina,
// Shorebird Park's South Cove and Brickyard Cove onto a 5 m local grid and writes it into
// index.html (<script id="bathy">). Elevations are converted to mean sea level (MSL).
// Also bakes a 1 m topobathy patch over Shorebird Park: USGS 3DEP lidar on land, BlueTopo in the water.
// Sources: NOAA Office of Coast Survey, National Bathymetric Source "BlueTopo" (public domain)
//   https://www.nauticalcharts.noaa.gov/data/bluetopo.html
// USGS 3D Elevation Program (3DEP) 1 m DEM, NAVD88, public domain
//   https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer
// Usage: node tools/bake-bathy.mjs        (Node 18+, no dependencies; cached in tools/.osm-cache/)
import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert';

const TIFF_URL = 'https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com/BlueTopo/BH44J5D6/BlueTopo_BH44J5D6_20261005.tiff';
const ORIGIN = [37.866, -122.318];                 // must match tools/bake-osm.mjs
const REGION = { x0: -300, y0: -900, x1: 1300, y1: 400, dx: 5 };   // local metres (east, north)
// Shorebird Park patch; edges on the 5 m seabed mesh's vertex lines (x ≡ y ≡ 2.5 mod 5) so the two meshes meet exactly
const PATCH = { x0: -27.5, y0: -562.5, x1: 332.5, y1: -152.5, dx: 1, feather: 15 };
const DEP_URL = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
const MSL_ABOVE_NAVD88 = 0.997;                    // NOAA CO-OPS 9414863 Richmond datums: MSL 14.84 ft, NAVD88 11.57 ft
const HTML = new URL('../index.html', import.meta.url);
const CACHE = new URL('./.osm-cache/', import.meta.url);

// UTM forward projection (GRS80; NAD83 ≈ WGS84 to <1 m here)
function utm(lat, lon, zone = 10) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const p = lat * Math.PI / 180, l = lon * Math.PI / 180, l0 = (zone * 6 - 183) * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep2 * Math.cos(p) ** 2, A = Math.cos(p) * (l - l0);
  const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
  return [500000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120),
    k0 * (M + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))];
}
// self-check: equator on the central meridian; at 37°N on it, northing = k0 × meridian arc (numeric integral)
{ const [e, n] = utm(0, -123); assert(Math.abs(e - 500000) < 1e-6 && Math.abs(n) < 1e-6, 'utm origin'); }
{ const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), p = 37 * Math.PI / 180; let M = 0;
  for (let i = 0; i < 20000; i++) { const t = (i + 0.5) / 20000 * p; M += a * (1 - e2) / (1 - e2 * Math.sin(t) ** 2) ** 1.5 * p / 20000; }
  const [e, n] = utm(37, -123); assert(Math.abs(e - 500000) < 0.01 && Math.abs(n - 0.9996 * M) < 0.05, 'utm 37N'); }

async function download3dep() {   // 1 m DEM over the patch in UTM 10N (NAD83), cached
  const file = new URL('3dep-shorebird.tif', CACHE);
  if (!fs.existsSync(file)) {
    const c = [[PATCH.x0, PATCH.y0], [PATCH.x1, PATCH.y0], [PATCH.x1, PATCH.y1], [PATCH.x0, PATCH.y1]].map(([x, y]) => utm(ORIGIN[0] + y / KY, ORIGIN[1] + x / KX));
    const E0 = Math.floor(Math.min(...c.map(p => p[0]))) - 4, N0 = Math.floor(Math.min(...c.map(p => p[1]))) - 4;
    const E1 = Math.ceil(Math.max(...c.map(p => p[0]))) + 4, N1 = Math.ceil(Math.max(...c.map(p => p[1]))) + 4;
    const q = new URLSearchParams({ bbox: [E0, N0, E1, N1].join(), bboxSR: 26910, imageSR: 26910, size: [E1 - E0, N1 - N0].join(), format: 'tiff',
      pixelType: 'F32', noData: -9999, interpolation: 'RSP_BilinearInterpolation', compression: 'None', f: 'image' });
    const r = await fetch(DEP_URL + '?' + q);
    if (!r.ok) throw new Error(`3DEP download failed: HTTP ${r.status}`);
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return fs.readFileSync(file);
}

async function download() {
  const file = new URL('bluetopo.tiff', CACHE);
  if (!fs.existsSync(file)) {
    const r = await fetch(TIFF_URL);
    if (!r.ok) throw new Error(`BlueTopo download failed: HTTP ${r.status}`);
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return fs.readFileSync(file);
}

// Minimal GeoTIFF reader: little-endian, tiled, deflate or none, chunky float32 samples. Returns band 0.
function readTiff(b) {
  assert(b.toString('latin1', 0, 2) === 'II' && b.readUInt16LE(2) === 42, 'expected little-endian classic TIFF');
  const ifd = b.readUInt32LE(4), n = b.readUInt16LE(ifd), tags = {};
  const size = { 1: 1, 2: 1, 3: 2, 4: 4, 11: 4, 12: 8, 16: 8 };
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12, tag = b.readUInt16LE(e), type = b.readUInt16LE(e + 2), count = b.readUInt32LE(e + 4);
    const at = size[type] * count <= 4 ? e + 8 : b.readUInt32LE(e + 8);
    const read = k => type === 3 ? b.readUInt16LE(at + 2 * k) : type === 4 ? b.readUInt32LE(at + 4 * k) : type === 12 ? b.readDoubleLE(at + 8 * k) : b[at + k];
    tags[tag] = type === 2 ? b.toString('latin1', at, at + count - 1) : Array.from({ length: count }, (_, k) => read(k));
  }
  const W = tags[256][0], H = tags[257][0], spp = tags[277][0], comp = tags[259][0], tw = tags[322][0], th = tags[323][0];
  assert(tags[258].every(v => v === 32) && tags[339].every(v => v === 3) && (tags[284] || [1])[0] === 1 && (tags[317] || [1])[0] === 1, 'expected chunky float32, no predictor');
  assert(comp === 8 || comp === 32946 || comp === 1, 'unsupported compression ' + comp);
  const out = new Float32Array(W * H), across = Math.ceil(W / tw);
  tags[324].forEach((off, t) => {
    const raw = b.subarray(off, off + tags[325][t]), px = comp === 1 ? raw : zlib.inflateSync(raw);
    const f = new Float32Array(px.buffer.slice(px.byteOffset, px.byteOffset + px.byteLength));
    const tx = (t % across) * tw, ty = Math.floor(t / across) * th;
    for (let y = 0; y < th && ty + y < H; y++) for (let x = 0; x < tw && tx + x < W; x++) out[(ty + y) * W + tx + x] = f[(y * tw + x) * spp];
  });
  return { W, H, z: out, scale: tags[33550], tie: tags[33922], nodata: parseFloat(tags[42113]) };
}

const KX = 111320 * Math.cos(ORIGIN[0] * Math.PI / 180), KY = 110574;   // same local projection as bake-osm
const sampler = tif => {   // bilinear on pixel centres; NaN if any corner is nodata
  const [sx, sy] = tif.scale, [, , , E0, N0] = tif.tie;
  return (E, N) => { const fx = (E - E0) / sx - 0.5, fy = (N0 - N) / sy - 0.5, x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y;
    if (x < 0 || y < 0 || x + 1 >= tif.W || y + 1 >= tif.H) return NaN;
    const g = (i, j) => { const z = tif.z[(y + j) * tif.W + x + i]; return z === tif.nodata || !isFinite(z) || Math.abs(z) > 1e4 ? NaN : z; };
    return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v; };
};
const sample = sampler(readTiff(await download())), sampleDem = sampler(readTiff(await download3dep()));
const { x0, y0, x1, y1, dx } = REGION, nx = Math.round((x1 - x0) / dx), ny = Math.round((y1 - y0) / dx);
const q = new Int8Array(nx * ny);   // decimetres relative to MSL; 127 = no survey data (land, or unsurveyed)
let valid = 0, min = 99, max = -99;
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
  const x = x0 + (i + 0.5) * dx, y = y0 + (j + 0.5) * dx;
  const z = sample(...utm(ORIGIN[0] + y / KY, ORIGIN[1] + x / KX)) - MSL_ABOVE_NAVD88;
  if (isNaN(z)) { q[j * nx + i] = 127; continue; }
  q[j * nx + i] = Math.max(-127, Math.min(126, Math.round(z * 10)));
  valid++; min = Math.min(min, z); max = Math.max(max, z);
}
// ---- Shorebird Park patch: heights at vertices x0 + i·dx (row 0 = south), decimetres vs MSL ----
const html0 = fs.readFileSync(HTML, 'utf8'), GEO = JSON.parse(html0.match(/<script id="geo" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const pip = (x, y, a) => { let c = false; for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2)
  if ((a[i + 1] > y) !== (a[j + 1] > y) && x < (a[j] - a[i]) * (y - a[i + 1]) / (a[j + 1] - a[i + 1]) + a[i]) c = !c; return c; };
const osmLand = (x, y) => GEO.land.some(a => pip(x, y, a)) && !GEO.water.some(a => pip(x, y, a));
const coarse = (x, y) => {   // the app's 5 m seabed mesh surface (capped at +1 m, unsurveyed = −1 m), so the patch edge meets it exactly
  const zq = (i, j) => { const v = q[Math.max(0, Math.min(ny - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))]; return Math.min(v === 127 ? -1 : v / 10, 1); };
  const fx = (x - x0) / dx - 0.5, fy = (y - y0) / dx - 0.5, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
  return (zq(i, j) * (1 - u) + zq(i + 1, j) * u) * (1 - v) + (zq(i, j + 1) * (1 - u) + zq(i + 1, j + 1) * u) * v; };
const P = PATCH, pnx = Math.round((P.x1 - P.x0) / P.dx), pny = Math.round((P.y1 - P.y0) / P.dx), pq = new Int8Array((pnx + 1) * (pny + 1));
let lidar = 0, pmin = 99, pmax = -99;
for (let j = 0; j <= pny; j++) for (let i = 0; i <= pnx; i++) {
  const x = P.x0 + i * P.dx, y = P.y0 + j * P.dx, [E, N] = utm(ORIGIN[0] + y / KY, ORIGIN[1] + x / KX), d = sampleDem(E, N);
  // 3DEP is hydro-flattened (water ≈ NAVD88 0): real lidar only above that; BlueTopo below
  let z = d > 0.05 ? (lidar++, d - MSL_ABOVE_NAVD88) : sample(E, N) - MSL_ABOVE_NAVD88;
  if (isNaN(z)) z = -1;
  const e = Math.min(i, j, pnx - i, pny - j) * P.dx;   // feather into the surroundings: OSM land at 3 m, else the 5 m seabed
  if (e < P.feather) { const t = e / P.feather, w = t * t * (3 - 2 * t); z = (osmLand(x, y) ? 3 : coarse(x, y)) * (1 - w) + z * w; }
  pq[j * (pnx + 1) + i] = Math.max(-127, Math.min(126, Math.round(z * 10)));
  pmin = Math.min(pmin, z); pmax = Math.max(pmax, z);
}
// self-check: the patch edge equals the seabed mesh wherever OSM says water
for (let i = 0; i <= pnx; i += 7) { const x = P.x0 + i * P.dx; if (!osmLand(x, P.y1)) assert(Math.abs(pq[pny * (pnx + 1) + i] / 10 - coarse(x, P.y1)) <= 0.051, 'patch edge seam at x ' + x); }
const u8 = new Uint8Array(pq.buffer), delta = u8.map((v, k) => k ? (v - u8[k - 1]) & 255 : v);   // row-major deltas compress well
const patch = { source: 'USGS 3DEP 1 m DEM (lidar, NAVD88) on land + BlueTopo in water, → MSL', x0: P.x0, y0: P.y0, dx: P.dx, nx: pnx, ny: pny,
  z: zlib.deflateRawSync(delta, { level: 9 }).toString('base64') };
const out = { patch, source: 'NOAA National Bathymetric Source BlueTopo BH44J5D6 (4 m), NAVD88 → MSL (−0.997 m)', baked: new Date().toISOString().slice(0, 10),
  x0, y0, dx, nx, ny, z: Buffer.from(q.buffer).toString('base64') };
const html = html0, re = /(<script id="bathy" type="application\/json">)[\s\S]*?(<\/script>)/;
if (!re.test(html)) throw new Error('index.html has no <script id="bathy" type="application/json"> block');
fs.writeFileSync(HTML, html.replace(re, (_, a, b) => a + JSON.stringify(out) + b));
console.log(`Shorebird patch ${pnx}×${pny} @ ${P.dx} m, ${(100 * lidar / pq.length).toFixed(0)}% lidar, z ${pmin.toFixed(1)}…${pmax.toFixed(1)} m MSL, ${(patch.z.length / 1024).toFixed(0)} KB`);
console.log(`Baked bathymetry ${nx}×${ny} @ ${dx} m, ${(100 * valid / q.length).toFixed(0)}% surveyed, z ${min.toFixed(1)}…${max.toFixed(1)} m MSL, ${(out.z.length / 1024).toFixed(0)} KB`);
