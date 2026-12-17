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
| Time slider (bottom centre) | drag from 2 days ago to 3 days ahead, hourly. **Now** returns to live. The 3D water and the panel follow the selected hour |
| Colour the water by | checkboxes in the conditions panel: **Temperature**, **Depth** (modelled coves), **Movement** (surface water speed). Ticked layers are averaged; none = natural colour |
| Demo mode | checkbox + sliders for wave height, direction, period, temperature, quality (time slider paused) |

## Architecture

```
index.html
├─ <script id="geo">      OpenStreetMap geometry, pre-projected to local metres (≈230 KB JSON)
├─ <script id="bathy">    NOAA BlueTopo seabed, 5 m grid, int8 decimetres vs MSL, base64 (≈110 KB)
├─ importmap               three@0.170.0 + OrbitControls + BufferGeometryUtils + GPUComputationRenderer from jsDelivr
└─ <script type="module">
   ├─ CONFIG / QUALITY     everything you may want to edit (top of the script)
   ├─ static scene         land (extruded coastline), parks, parking, roads, docks, breakwaters,
   │                       buildings: each layer merged into ONE mesh (≈10 draw calls total)
   ├─ seabed               surveyed bathymetry mesh for the coves; flat 3.5 m floor elsewhere
   ├─ wave model           GPU mild-slope solver over the bathymetry (Brickyard Cove, South Cove, marina)
   ├─ water                one shader, two meshes: model-driven surface inside the coves, Gerstner waves
   │                       outside, blended over a 150 m edge. Analytic normals, ripples, foam, fog.
   ├─ data layer           fetch → item {value, status, source, time, measured|simulated}
   │                       → badge derived from the item, never set by hand
   └─ render loop          eases water uniforms toward new conditions over ~2 s

tools/bake-osm.mjs         one-time data prep (Node 18+, no dependencies): Overpass → index.html
tools/bake-bathy.mjs       one-time data prep: NOAA BlueTopo GeoTIFF → 5 m grid → index.html
```

Coordinates: origin at 37.866 N, 122.318 W; x = metres east, z = metres south (Three.js y is up).

## Data sources

| Panel item | Primary source (live) | Fallbacks, in order | Badge |
|---|---|---|---|
| **Water quality** | USGS Water Data OGC API `continuous` (last 48 h), station 374938122251801 (SF Bay, NE shore Alcatraz, ~10 km): turbidity (FNU), dissolved O₂ (mg/L), chlorophyll-a (µg/L) | USGS 374811122235001 (Pier 17) → last good value → simulated | LIVE / DELAYED |
| **Wave height** | Open-Meteo Marine API (`wave_height`, `wave_direction`, `wave_period`), nearest model cell ~5 km W | Estimate from NOAA-measured wind (JONSWAP) → last good → simulated | ESTIMATED |
| **Water temperature** | NOAA CO-OPS 9414863 Richmond (~10 km), `water_temperature` | CO-OPS 9414750 Alameda → Open-Meteo model SST → last good → simulated | LIVE / ESTIMATED |
| Wind (ripples, whitecaps, wave fallback) | NOAA CO-OPS 9414863 Richmond `wind` | Alameda → none | shown in wave card |
| **Tide** (water depth in the wave model, floating docks) | NOAA CO-OPS 9414863 Richmond `water_level`, datum MSL | Richmond astronomical `predictions` → Alameda → last good → simulated (0 m) | LIVE / ESTIMATED |
| Map | OpenStreetMap via Overpass API, baked 2026-12-17 | — | — |
| Seabed | NOAA Office of Coast Survey, National Bathymetric Source **BlueTopo** tile BH44J5D6 (4 m, NAVD88), baked 2026-12-17 | — | — |

**Badges.** LIVE = measurement younger than `maxAgeMin` (90 min NOAA, 180 min USGS). DELAYED = measurement, but older.
RECORDED = a past measurement picked with the time slider.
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
- **The wave model covers only Brickyard Cove, Shorebird Park's South Cove and the marina** (local box x −300…1300 m,
  y −900…400 m). Elsewhere waves are the uniform Gerstner sea, and other lagoons (e.g. Aquatic Park) use a ~12% shelter mask.
- The model runs one representative wave (period and direction), not a full spectrum. It needs ≥7 grid cells per
  wavelength, so it is run at no shorter than ~5.7 s (Medium), 3.5 s (High) or 7 s (Low). The wave card says when the
  period was raised. Currents, wind growth inside the coves and wave set-up are not modelled.
- Seabed: 93% of the box is surveyed. Unsurveyed water is assumed 1 m below MSL. BlueTopo blends surveys of different
  ages, and marina basins are dredged periodically, so local depths can be off by tens of centimetres.
- If the GPU can't render to float textures (rare; some old mobiles), the model switches off and the wave card says so.
- Map simplifications: flat terrain (land at +3 m, so César Chávez Park's hill is flat), building heights from OSM
  `height` / `building:levels`, otherwise 6 m. Multipolygon inner rings (courtyards) are ignored. The coarse Bay
  coastline (SF, Marin, Angel Island, Treasure Island) is context only, and everything east of the baked area is treated as land.
- OSM park polygons that are more than 20% water (e.g. McLaughlin Eastshore State Park includes open water) are
  dropped by the bake script so they don't hide real water.

## History and forecast slider

Every refresh also loads the hourly series behind the slider (same sources, no extra keys):

| | Past (−48 h … now) | Future (now … +72 h) |
|---|---|---|
| Waves | Open-Meteo Marine hindcast (ESTIMATED) | Open-Meteo Marine forecast (ESTIMATED) |
| Temperature | NOAA CO-OPS 6-min record (RECORDED), else model | Open-Meteo sea-surface temperature forecast (ESTIMATED) |
| Water quality | USGS 15-min record (RECORDED) | **No forecast exists.** Shows the latest USGS reading, labelled ESTIMATED with "assumes the latest reading persists" |
| Wind | NOAA CO-OPS record | Open-Meteo weather forecast (`api.open-meteo.com/v1/forecast`) |

A value is used only if it lies within 60–90 min of the selected hour; otherwise that card falls back to SIMULATED and the
banner says "no data for the selected time". The sparkline is the model wave height: solid = past, dashed = forecast.

## Seabed and wave model (Brickyard Cove, South Cove, marina)

**Bathymetry.** `tools/bake-bathy.mjs` downloads NOAA BlueTopo tile BH44J5D6 (public-domain 4 m GeoTIFF on
`noaa-ocs-nationalbathymetry-pds`, AWS Open Data), reprojects UTM 10N to the app's local metres, samples it bilinearly
on a 5 m grid and converts NAVD88 to mean sea level (MSL is 0.997 m above NAVD88 at NOAA 9414863 Richmond). Depths run
from 0.4 m on the mudflats to 9.4 m in the dredged marina basin. The seabed is drawn as a mesh, mud-coloured when
shallow and darker when deep. Land and breakwaters come from the same OSM outlines as the map.

**Wave physics.** A GPU solver (Three.js `GPUComputationRenderer`, one 400×325 float texture at Medium) integrates the
time-dependent **mild-slope equation** at the representative frequency ω:

    η_tt = ∇·(c·c_g ∇η) − (ω² − k²·c·c_g)·η − μ·η_t

k, c and c_g come from the full linear dispersion relation at the local depth h = tide − seabed, so the model reproduces:

| Effect | How |
|---|---|
| Shoaling and refraction | c·c_g changes with depth; crests slow and bend over shoals and grow in the shallows |
| Diffraction | waves spread into the breakwater's shadow through the marina entrance |
| Reflection | no-flux walls; rubble shores absorb part of each reflection (μ term at wall cells) |
| Breaking | depth-limited: extra damping where wave height exceeds 0.78·h, drawn as white surf |
| Bottom friction | quadratic-style damping ∝ A·ω/h |
| Tide | live NOAA water level changes h everywhere; flats shallower than 5 cm dry out and the seabed shows; floating docks ride the tide |

Open edges use 150 m sponge layers: up-wave edges relax toward the incoming wave (amplitude Hs/(2√2), the same energy as
Hs), down-wave edges absorb. Stepping is explicit (symplectic Euler) below the stability limit. When the wave period or
direction changes, the model fast-forwards about 7 simulated minutes so the coves fill with the new waves. The time slider
drives the model with that hour's waves and tide.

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
| Temperature layer | **blue (≤8 °C) → green (15 °C) → yellow (≥22 °C)** |
| Depth layer | water depth at the current tide, **pale cyan (0 m) → teal → blue → navy (≥6 m)**; modelled coves only |
| Movement layer | surface orbital water speed a·ω/tanh(kh), **dark violet (still) → magenta → coral → yellow (≥0.6 m/s)**; from the model in the coves, from the offshore sea elsewhere |
| Colour checkboxes | ticked layers are averaged; none ticked = natural grey-green. The shader ramps and the legend bars come from the same `RAMPS` stops |
| Depth + clarity | see-through falls off as 1 − e^(−h·att), with att 0.7–2 per metre from water quality (the Bay is turbid), so the seabed shows only in shallow water |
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

### Re-baking the map and seabed

```bash
node tools/bake-osm.mjs
```

This queries Overpass (with retry and backoff; the public server is often busy) and rewrites only the
`<script id="geo">` block. Raw responses are cached in `tools/.osm-cache/` (git-ignored); delete it to re-download.
Change `CORE` (detailed box), `WIDE` (coastline box) or `ORIGIN` at the top of the script.

`node tools/bake-bathy.mjs` rewrites only `<script id="bathy">`. To move or grow the modelled area, change `REGION`
(local metres) and, if it leaves tile BH44J5D6, `TIFF_URL` (find tiles in the BlueTopo tile-scheme GeoPackage in
the same bucket). A larger area means a larger GPU grid.

## Performance tuning

Measured at Medium: **14 draw calls, ~650k triangles** (166k Gerstner water, 260k model-area water, 166k surveyed seabed), 4 small data textures. The 4 GB VRAM target is
not a constraint (GPU memory use is a few MB). The fill-rate cost is the water fragment shader.

| Preset | Water grid | Waves + ripples | Wave-model grid | Pixel-ratio cap | MSAA | FPS cap |
|---|---|---|---|---|---|---|
| Low (default on touch devices) | 160² | 4 + 3 | 320×260 @ 5 m | 1.0 | off | 30 |
| Medium (default) | 288² | 6 + 5 | 400×325 @ 4 m | 1.5 | on | — |
| High | 448² | 8 + 8 | 640×520 @ 2.5 m | 2.0 | on | — |

The wave model costs one small full-texture pass per step (about one step per frame, up to 40 per frame for a few
seconds while it warms up). Its GPU memory is a few MB.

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
- Water data: NOAA CO-OPS and USGS (U.S. public domain). Bathymetry: NOAA National Bathymetric Source BlueTopo (U.S. public domain). Marine model: Open-Meteo (CC BY 4.0).
- Three.js (MIT). No Google imagery, tiles or 3D assets are used.
- Code: see `LICENSE`.
