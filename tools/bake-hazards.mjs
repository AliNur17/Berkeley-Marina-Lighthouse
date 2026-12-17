// One-time data prep: rocks, piles and obstructions in the water between Shorebird Park and Brickyard Cove,
// written into index.html (<script id="hazards">). Positions in local metres (east, north), same projection as bake-osm.
// Sources:
//   1. NOAA Electronic Navigational Charts via ENC Direct to GIS (harbour + approach bands; U.S. public domain)
//      https://encdirect.noaa.gov/arcgis/rest/services/encdirect/  (layers UWTROC, OBSTRN, WRECKS, PILPNT, HULKES)
//   2. USDA NAIP aerial imagery 2012, 2014, 2016, 2018, 2020, 2022, 2024 (0.6–1 m, public domain), via Microsoft
//      Planetary Computer. Each year's water luminance was compared with the local water mean (≥3 m from the shore);
//      features dark in ≥6 of 7 years were kept and checked by eye. Only the rock-armour toe around the Brickyard
//      peninsula tip passed: offshore water is too turbid to show submerged objects, and the Shorebird Park shore
//      signal is mixed with tree shadow. See README "Rocks and obstructions".
// Usage: node tools/bake-hazards.mjs        (Node 18+, no dependencies)
import fs from 'node:fs';

const ORIGIN = [37.866, -122.318], KX = 111320 * Math.cos(ORIGIN[0] * Math.PI / 180), KY = 110574;
const BBOX = { xmin: -122.3175, ymin: 37.8560, xmax: -122.3020, ymax: 37.8665 };   // Shorebird Park → Brickyard Cove
const HTML = new URL('../index.html', import.meta.url);
const ENC = 'https://encdirect.noaa.gov/arcgis/rest/services/encdirect/';
const LAYERS = [['harbour', 34, 'rock'], ['harbour', 33, 'obstruction'], ['harbour', 36, 'wreck'], ['harbour', 55, 'hulk'], ['harbour', 58, 'pile'],
  ['approach', 37, 'rock'], ['approach', 36, 'obstruction'], ['approach', 39, 'wreck'], ['approach', 62, 'pile']];
const WATLEV = { 1: 'partly submerged at high water', 2: 'always dry', 3: 'always under water', 4: 'covers and uncovers', 5: 'awash', 6: 'subject to inundation or flooding', 7: 'floating' };

// NAIP rock-toe clusters: [east, north, dark area m², years of 7]
const AERIAL = [[1119.5, -675, 34.9, 7], [1104.5, -702.5, 22, 7], [1047, -358.5, 13.3, 6], [1055.5, -706.5, 10.8, 6], [1125.5, -647.5, 7.9, 6],
  [1104, -548.5, 4.7, 7], [1073, -722, 2.9, 6], [1018, -549.5, 1.8, 6], [1098.5, -709, 1.8, 6], [1094.5, -713.5, 1.4, 6]];

const items = [];
for (const [band, id, kind] of LAYERS) {
  const q = new URLSearchParams({ geometry: JSON.stringify({ ...BBOX, spatialReference: { wkid: 4326 } }), geometryType: 'esriGeometryEnvelope', inSR: 4326,
    spatialRel: 'esriSpatialRelIntersects', outFields: '*', outSR: 4326, f: 'geojson' });
  const r = await fetch(`${ENC}enc_${band}/MapServer/${id}/query?${q}`);
  if (!r.ok) throw new Error(`ENC ${band}/${id}: HTTP ${r.status}`);
  const j = await r.json(); if (j.error) throw new Error(`ENC ${band}/${id}: ${JSON.stringify(j.error)}`);
  for (const f of j.features) {
    const [lon, lat] = f.geometry.coordinates, p = f.properties, e = +((lon - ORIGIN[1]) * KX).toFixed(1), n = +((lat - ORIGIN[0]) * KY).toFixed(1);
    if (items.some(o => o.src === 'enc' && o.kind === kind && Math.hypot(o.e - e, o.n - n) < 2)) continue;   // same object on two chart scales
    items.push({ src: 'enc', kind, e, n, note: [p.CATOBS, p.CATPLE, WATLEV[p.WATLEV], p.CONDTN === 2 ? 'ruined' : null, p.VALSOU != null ? `least depth ${p.VALSOU} m` : 'depth unknown'].filter(Boolean).join(', '),
      watlev: p.WATLEV ?? null, sord: p.SORDAT || null, sorind: p.SORIND || null });
  }
}
for (const [e, n, area, years] of AERIAL) items.push({ src: 'naip', kind: 'rock', e, n, area, note: `rock-armour toe, dark in ${years} of 7 NAIP years (2012–2024)` });
if (!items.some(o => o.src === 'enc')) throw new Error('no charted hazards returned; check the ENC service');

const out = { source: 'NOAA ENC (ENC Direct to GIS) + USDA NAIP 2012–2024 aerial imagery', baked: new Date().toISOString().slice(0, 10), items };
const html = fs.readFileSync(HTML, 'utf8'), re = /(<script id="hazards" type="application\/json">)[\s\S]*?(<\/script>)/;
if (!re.test(html)) throw new Error('index.html has no <script id="hazards" type="application/json"> block');
fs.writeFileSync(HTML, html.replace(re, (_, a, b) => a + JSON.stringify(out) + b));
console.log(`Baked ${items.length} hazards:`, items.map(o => `${o.src}:${o.kind}@${o.e},${o.n}`).join('  '));
