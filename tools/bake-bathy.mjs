// One-time data prep: samples NOAA BlueTopo bathymetry (4 m, NAVD88) for Berkeley Marina,
// Shorebird Park's South Cove and Brickyard Cove onto a 5 m local grid and writes it into
// index.html (<script id="bathy">). Elevations are converted to mean sea level (MSL).
// Source: NOAA Office of Coast Survey, National Bathymetric Source "BlueTopo" (public domain)
//   https://www.nauticalcharts.noaa.gov/data/bluetopo.html
// Usage: node tools/bake-bathy.mjs        (Node 18+, no dependencies; cached in tools/.osm-cache/)
import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert';

const TIFF_URL = 'https://noaa-ocs-nationalbathymetry-pds.s3.amazonaws.com/BlueTopo/BH44J5D6/BlueTopo_BH44J5D6_20261005.tiff';
const ORIGIN = [37.866, -122.318];                 // must match tools/bake-osm.mjs
const REGION = { x0: -300, y0: -900, x1: 1300, y1: 400, dx: 5 };   // local metres (east, north)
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

const tif = readTiff(await download());
const [sx, sy] = tif.scale, [, , , E0, N0] = tif.tie;
const sample = (E, N) => {   // bilinear on pixel centres; NaN if any corner is nodata
  const fx = (E - E0) / sx - 0.5, fy = (N0 - N) / sy - 0.5, x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y;
  if (x < 0 || y < 0 || x + 1 >= tif.W || y + 1 >= tif.H) return NaN;
  const g = (i, j) => { const z = tif.z[(y + j) * tif.W + x + i]; return z === tif.nodata || !isFinite(z) || Math.abs(z) > 1e4 ? NaN : z; };
  return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v;
};
const KX = 111320 * Math.cos(ORIGIN[0] * Math.PI / 180), KY = 110574;   // same local projection as bake-osm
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
const out = { source: 'NOAA National Bathymetric Source BlueTopo BH44J5D6 (4 m), NAVD88 → MSL (−0.997 m)', baked: new Date().toISOString().slice(0, 10),
  x0, y0, dx, nx, ny, z: Buffer.from(q.buffer).toString('base64') };
const html = fs.readFileSync(HTML, 'utf8'), re = /(<script id="bathy" type="application\/json">)[\s\S]*?(<\/script>)/;
if (!re.test(html)) throw new Error('index.html has no <script id="bathy" type="application/json"> block');
fs.writeFileSync(HTML, html.replace(re, (_, a, b) => a + JSON.stringify(out) + b));
console.log(`Baked bathymetry ${nx}×${ny} @ ${dx} m, ${(100 * valid / q.length).toFixed(0)}% surveyed, z ${min.toFixed(1)}…${max.toFixed(1)} m MSL, ${(out.z.length / 1024).toFixed(0)} KB`);
