# Berkeley Marina 3D — live water conditions

A single-file, offline-first 3D map of Berkeley Marina (California) with an animated water surface driven by
public water-quality, wave and temperature data. Open `index.html` in a browser. No server, no build, no API keys.

## Run it

**Online:** https://alinur17.github.io/Berkeley-Marina-Lighthouse/ (GitHub Pages, served from `main` / root,
so every push to `main` updates the site within a minute or two).

**Locally:**

1. Double-click `index.html` (or drag it into Chrome, Edge, Firefox or Safari).
2. Internet is needed for Three.js (jsDelivr CDN) and the live data. The map itself is embedded in the file.

That's all. If your browser blocks something when opening from `file://`, serve the folder instead:
`python -m http.server 8000` then open http://localhost:8000.

## Controls

| Action | How |
|---|---|
| Orbit | left-drag |
| Pan | right-drag, Ctrl/Shift-drag, or arrow keys |
| Zoom | mouse wheel / pinch |
| Views | **Top-down** (north up), **Angled** (~37°, looking north), **Reset camera** |
| Quality | **Low / Medium / High** (saved, page reloads) |
| Demo mode | checkbox + sliders for wave height, direction, period, temperature, quality |

## Architecture

```
index.html
├─ <script id="geo">      OpenStreetMap geometry, pre-projected to local metres (≈230 KB JSON)
├─ importmap               three@0.170.0 + OrbitControls + BufferGeometryUtils from jsDelivr
└─ <script type="module">
   ├─ CONFIG / QUALITY     everything you may want to edit (top of the script)
   ├─ static scene         land (extruded coastline), parks, parking, roads, docks, breakwaters,
   │                       buildings: each layer merged into ONE mesh (≈10 draw calls total)
   ├─ water                one ShaderMaterial: Gerstner waves (vertex) + analytic normals,
   │                       ripples, foam, fog (fragment). No textures.
   ├─ data layer           fetch → item {value, status, source, time, measured|simulated}
   │                       → badge derived from the item, never set by hand
   └─ render loop          eases water uniforms toward new conditions over ~2 s

tools/bake-osm.mjs         one-time data prep (Node 18+, no dependencies): Overpass → index.html
```

Coordinates: origin at 37.866 N, 122.318 W; x = metres east, z = metres south (Three.js y is up).

## Data sources

| Panel item | Primary source (live) | Fallbacks, in order | Badge |
|---|---|---|---|
| **Water quality** | USGS Water Data OGC API `latest-continuous`, station 374938122251801 (SF Bay, NE shore Alcatraz, ~10 km): turbidity (FNU), dissolved O₂ (mg/L), chlorophyll-a (µg/L) | USGS 374811122235001 (Pier 17) → last good value → simulated | LIVE / DELAYED |
| **Wave height** | Open-Meteo Marine API (`wave_height`, `wave_direction`, `wave_period`), nearest model cell ~5 km W | Estimate from NOAA-measured wind (JONSWAP) → last good → simulated | ESTIMATED |
| **Water temperature** | NOAA CO-OPS 9414863 Richmond (~10 km), `water_temperature` | CO-OPS 9414750 Alameda → Open-Meteo model SST → last good → simulated | LIVE / ESTIMATED |
| Wind (ripples, whitecaps, wave fallback) | NOAA CO-OPS 9414863 Richmond `wind` | Alameda → none | shown in wave card |
| Map | OpenStreetMap via Overpass API, baked 2026-12-17 | — | — |

**Badges.** LIVE = measurement younger than `maxAgeMin` (90 min NOAA, 180 min USGS). DELAYED = measurement, but older.
ESTIMATED = model output or derived. SIMULATED = demo value. Anything older than 48 h is dropped. Simulated values
are never labelled live: the badge is computed from where the value came from.

All three APIs are free, keyless and send `Access-Control-Allow-Origin: *`, so they work straight from `file://`.
The legacy USGS endpoint (`waterservices.usgs.gov/nwis`) now returns 403. This app uses the new
`api.waterdata.usgs.gov` OGC API.

### Limitations (read these)

- **No measured wave height exists for Berkeley Marina.** There is no public wave buoy inside the central Bay. The
  nearest one (NDBC 46026) is outside the Golden Gate, ocean swell, and NDBC sends no CORS header. The wave height is
  therefore a **model estimate** (Open-Meteo, ~5 km grid) and is badged ESTIMATED. The model can carry ocean swell
  periods (~10 s) that the shallow Bay damps in reality.
- Stations are **nearby, not at the marina**: temperature ~10 km NW (Richmond), water quality ~10 km SW (Alcatraz).
  Distances are shown in each card.
- The water-quality index covers clarity, oxygen and algae. **It is not a swimming or bacteria rating.** For beach
  bacteria see the California BeachWatch program.
- Waves inside the breakwater and in lagoons are drawn at ~12% via rounded-box masks. That approximates the
  breakwater; it is not a wave-diffraction model. No tides, currents or shore breakers.
- Map simplifications: flat terrain (land at +3 m, so César Chávez Park's hill is flat), building heights from OSM
  `height` / `building:levels`, otherwise 6 m. Multipolygon inner rings (courtyards) are ignored. The coarse Bay
  coastline (SF, Marin, Angel Island, Treasure Island) is context only, and everything east of the baked area is treated as land.
- OSM park polygons that are more than 20% water (e.g. McLaughlin Eastshore State Park includes open water) are
  dropped by the bake script so they don't hide real water.

## How wave motion is derived

All of it is in `waveComponents()` and the water shaders in `index.html`.

1. **Height → amplitude.** The surface is a sum of N Gerstner waves (4/6/8 by quality). Significant wave height is
   Hs = 4σ, and for a sum of sinusoids σ² = Σaᵢ²/2. Weights wᵢ are scaled so that
   `aᵢ = wᵢ · Hs / (4·√(Σw²/2))`, which means the rendered sea has exactly the reported Hs (checked by a startup `console.assert`).
2. **Period → wavelength and speed.** Component periods are spread around the reported period (1.3T … 0.65T).
   The wavenumber k comes from the linear dispersion relation ω² = g·k·tanh(k·h) with h = `bayDepthM` (4 m)
   (Fenton–McKee explicit form). In the shallow Bay a 10 s wave is ~60 m long, not the 156 m of deep water.
3. **Direction → travel.** "From" directions (oceanographic convention) are turned 180°. Components spread ±30°
   around the mean so crests aren't perfectly straight.
4. **Gerstner steepness.** Horizontal displacement `min(Q/(k·N), a)` sharpens crests without loops (Q = 0.6).
5. **Wind → ripples and whitecaps.** Measured wind adds short (≈4 m) ripples to the normals only, rotated to the wind,
   with amplitude ∝ wind speed. Whitecap coverage rises with Hs above 0.3 m and with wind above 6 m/s (≈ Beaufort 4).
6. **Wind-only fallback.** If the wave model is down, Hs and Tp come from JONSWAP fetch-limited growth:
   g·Hs/U² = 0.0016·√(gF/U²), g·Tp/U = 0.286·(gF/U²)^⅓ with F = `fetchKm` (10 km), capped at 0.55·depth.
7. **Smoothness.** New conditions ease in over ~2 s. Each component is dropped where the grid is too coarse to carry it
   (vertex) or where it's shorter than ~4 pixels (fragment, `fwidth`), which prevents shimmer and moiré.

### Water appearance

| Input | Effect |
|---|---|
| Temperature | Body colour on a clear **blue (≤8 °C) → green (15 °C) → yellow (≥22 °C)** scale (legend bar uses the same stops) |
| Water quality (0–100) | Poorer water mixes the colour toward olive-brown, is less see-through (seabed fades out), and gets drifting foam/scum streaks |
| Wave height / wind | Amplitude, crest sharpness, whitecaps |

The quality index is the worst of three 0–1 scores (`ideal` → 1, `poor` → 0, see `CONFIG.wq`). The status label
(Good / Fair / Poor) uses the `good` and `poor` thresholds.

## Configuration / API setup

Edit the `CONFIG` block at the top of the module script in `index.html`:

- **Stations.** `coopsStations`, `usgsStations`: add, remove or reorder. They are tried in order. Find others at
  https://tidesandcurrents.noaa.gov/map/ and https://waterdata.usgs.gov/.
- **Model point.** `openMeteo.lat/lon`.
- **Keys.** None needed. Optional `usgsApiKey` (free from https://api.data.gov/signup/) raises the USGS rate limit
  if many people share one IP.
- **Freshness.** `refreshMinutes`, `maxAgeMin`, `discardAfterHours`, `timeoutMs`.
- **Physics.** `bayDepthM`, `fetchKm`. **Thresholds.** `wq`. **Demo defaults.** `demo`.

### Re-baking the map

```bash
node tools/bake-osm.mjs
```

This queries Overpass (with retry and backoff; the public server is often busy) and rewrites only the
`<script id="geo">` block. Raw responses are cached in `tools/.osm-cache/` (git-ignored); delete it to re-download.
Change `CORE` (detailed box), `WIDE` (coastline box) or `ORIGIN` at the top of the script.

## Performance tuning

Measured at Medium: **10 draw calls, ~222k triangles (166k of them water), no textures.** The 4 GB VRAM target is
not a constraint (GPU memory use is a few MB). The fill-rate cost is the water fragment shader.

| Preset | Water grid | Waves + ripples | Pixel-ratio cap | MSAA | FPS cap |
|---|---|---|---|---|---|
| Low | 160² | 4 + 3 | 1.0 | off | 30 |
| Medium (default) | 288² | 6 + 5 | 1.5 | on | — |
| High | 448² | 8 + 8 | 2.0 | on | — |

- Integrated GPU or battery: use **Low**. The FPS counter is in the toolbar.
- Still slow: lower `pixelRatio` in `QUALITY.low` to 0.75, or reduce `seg`.
- A 4K screen at High renders ~4× the pixels of 1080p. Medium's 1.5 cap is usually the sweet spot.
- Laptops with two GPUs: Windows Settings → Display → Graphics → set the browser to "High performance".
- The water mesh follows the camera target and is dense only near it. Far water is flat geometry with shaded waves.

## Troubleshooting

**"The 3D engine did not load".** The jsDelivr CDN is blocked (offline, proxy, firewall, ad-blocker). Allow
`cdn.jsdelivr.net`, or download `three.module.js` plus `examples/jsm/` for three@0.170.0 next to the file and point
the importmap at the local copies.

**"WebGL 2 is not available".** Turn on hardware acceleration (Chrome/Edge: Settings → System), update GPU drivers,
check `chrome://gpu` or `about:support`. On remote desktops or VMs, WebGL may be software-only (it works, slowly; use Low).

**"GPU context was lost".** Driver reset or too many GPU-heavy tabs. Reload and pick Low.

**CORS / "network/CORS error" in a card warning.**
- All three APIs allow cross-origin requests, so this usually means you're offline, a proxy or ad-blocker blocks the
  host, or the service is down. Open the URL from DevTools → Network in a tab to see the real response.
- If you add a source that doesn't send `Access-Control-Allow-Origin` (e.g. NDBC `realtime2` text files), the browser
  will refuse it from `file://` and from any page. You need a small proxy you control; that is outside this no-backend design.
- Some corporate browsers block all `fetch` from `file://`. Use `python -m http.server` as shown above.

**Missing or delayed data.**
- Yellow banner in the panel = something isn't live; each line says which source failed and why.
- DELAYED badge = the station stopped reporting recently (maintenance is common). The last value is still shown with its age.
- A source failure falls back down the chain in the table above. If everything fails, the card says SIMULATED and the
  banner says so. Data refreshes every 10 min and immediately when the browser comes back online.
- USGS stations occasionally drop a parameter (e.g. chlorophyll). The index then uses the remaining ones and lists what it used.

**Map looks wrong or empty.** If `index.html` shows "Map data missing", the `geo` block was overwritten. Re-run the bake script.

## Attribution and licences

- Map data © OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright
- Water data: NOAA CO-OPS and USGS (U.S. public domain). Marine model: Open-Meteo (CC BY 4.0).
- Three.js (MIT). No Google imagery, tiles or 3D assets are used.
- Code: see `LICENSE`.
