# Berkeley Marina 3D — live water conditions

A single-file, offline-first 3D map of Berkeley Marina (California) for people planning a swim on a given day. The
water surface, currents and an underwater view are driven by public water-quality, wave, tide, current and temperature
data, and a swim planner scores each daylight hour. Open `index.html` in a browser. No server, no build, no API keys.

**Not safety advice.** Harbour basins, fairways and boat channels are often closed to swimming: check local rules first.
The water-quality index is not a bacteria test (see California BeachWatch).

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
| Views | **Top-down** (north up), **Angled** (~37°, looking north), **Underwater** (~1.5 m below the surface, looking level; orbit up to see the surface from below), **Reset camera** |
| Probe | tap or click the water: position, depth (at MSL and at the current tide), current, local model wave height |
| Bubbles | every panel floats over the full-screen 3D view; tap its header to minimise it to a pill or expand it again (remembered) |
| Quality | **Low / Medium / High** (saved, page reloads) |
| Day strip + time slider (bottom) | day chips from 2 days ago to 3 days ahead with a swim-verdict dot; tapping one jumps to that day's best window. The slider moves hourly; **Now** returns to live. The 3D water, currents and tiles follow the selected hour |
| Colour the water by | Layers bubble: **Temperature**, **Depth** (modelled coves), **Movement** (surface water speed). Ticked layers are averaged; none = natural colour. **Currents** shows streaks carried by the computed flow (sped up ×20–300 with zoom; the label shows the factor) |
| Demo mode | Layers bubble: checkbox + sliders for wave height, direction, period, temperature, quality (time slider paused) |

## Architecture

```
index.html
├─ <script id="geo">      OpenStreetMap geometry, pre-projected to local metres (≈230 KB JSON)
├─ <script id="bathy">    NOAA BlueTopo seabed, 5 m grid, int8 decimetres vs MSL, base64 (≈110 KB),
│                          plus a 1 m Shorebird Park topobathy patch (3DEP lidar + BlueTopo, deflated, ≈37 KB)
├─ <script id="hazards">  rocks, a post and a snag: NOAA chart + NAIP aerial photos (tools/bake-hazards.mjs)
├─ importmap               three@0.170.0 + OrbitControls + BufferGeometryUtils + GPUComputationRenderer from jsDelivr
└─ <script type="module">
   ├─ CONFIG / QUALITY     everything you may want to edit (top of the script)
   ├─ static scene         land (extruded coastline), parks, parking, roads, docks, breakwaters,
   │                       buildings: each layer merged into ONE mesh (≈10 draw calls total)
   ├─ static scene         plain white map: land, roads, buildings and docks are near-white so only water and
   │                       seabed carry colour
   ├─ seabed               surveyed bathymetry mesh for the coves; flat 3.5 m floor elsewhere
   ├─ currents (FLOW)      friction-dominated potential flow on a 10 m grid, solved once in a Web Worker
   ├─ wave model           GPU mild-slope solver with currents over the bathymetry (Brickyard Cove, South Cove, marina)
   ├─ water                one shader, two meshes: model-driven surface inside the coves, Gerstner waves
   │                       outside, blended over a 150 m edge. Analytic normals, ripples, foam, fog; seen from
   │                       below when the camera is underwater
   ├─ data layer           fetch → item {value, status, source, time, measured|simulated}
   │                       → badge derived from the item, never set by hand
   ├─ swim planner (SWIM)  side-effect-free scoring of an hour / a day from the same items and series
   ├─ UI                   translucent bubbles over the full-screen canvas: hero, day strip, tiles, layers, controls, probe
   └─ render loop          eases water uniforms toward new conditions over ~2 s

tools/bake-osm.mjs         one-time data prep (Node 18+, no dependencies): Overpass → index.html
tools/bake-bathy.mjs       one-time data prep: NOAA BlueTopo GeoTIFF → 5 m grid, + USGS 3DEP 1 m patch → index.html
tools/bake-hazards.mjs     one-time data prep: NOAA ENC hazards + NAIP-derived rock toe → index.html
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
| **Current** (bay flow, drives the cove currents and the waves) | NOAA CO-OPS **SFB1218 Emeryville Marina** `currents_predictions` (harmonic prediction, bin 1, hourly, ~3 km S) | none → simulated (still water) | ESTIMATED |
| Map | OpenStreetMap via Overpass API, baked 2026-12-17 | — | — |
| Seabed | NOAA Office of Coast Survey, National Bathymetric Source **BlueTopo** tile BH44J5D6 (4 m, NAVD88), baked 2026-12-17 | — | — |
| Shorebird Park terrain | **USGS 3DEP** 1 m DEM (lidar, NAVD88) via the 3DEPElevation ImageServer, merged with BlueTopo below the lidar waterline, baked 2026-12-16 | — | — |
| Rocks & obstructions | **NOAA ENC** (ENC Direct to GIS: rocks, obstructions, wrecks, piles; chart source GC-11227, 2013) + **USDA NAIP** aerial photos 2012–2024 via Microsoft Planetary Computer | — | RECORDED |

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
  period was raised. Wind growth inside the coves and wave set-up are not modelled.
- **No measured current exists at the marina.** The bay current is a NOAA *harmonic prediction* for Emeryville Marina
  (SFB1218, ~3 km S): astronomical tide only, no wind drift, river outflow or storm surge. It is badged ESTIMATED.
  Currents inside the coves are computed from it (see below) and are an approximation, not a measurement.
- Seabed: 93% of the box is surveyed. Unsurveyed water is assumed 1 m below MSL. BlueTopo blends surveys of different
  ages, and marina basins are dredged periodically, so local depths can be off by tens of centimetres.
- If the GPU can't render to float textures (rare; some old mobiles), the model switches off and the wave card says so.
- Shorebird Park (local x −27.5…332.5, y −562.5…−152.5 m) uses real 1 m lidar terrain. 3DEP is hydro-flattened, so the
  slope below the lidar waterline is BlueTopo's, which can leave a short drop at the rock toe; the outer 15 m of the patch
  blends into the flat +3 m land and 5 m seabed around it.
- Map simplifications: flat terrain outside Shorebird Park (land at +3 m, so César Chávez Park's hill is flat), building heights from OSM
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
| Tide | NOAA CO-OPS 6-min record (RECORDED), else prediction | NOAA astronomical prediction (ESTIMATED) |
| Current | NOAA SFB1218 harmonic prediction (ESTIMATED) | same (ESTIMATED) |

A value is used only if it lies within 60–90 min of the selected hour; otherwise that tile falls back to SIMULATED and the
warnings pill says "no data for the selected time". The sparkline is coloured by the swim score, with the best windows highlighted.

## Swim planner

`SWIM` in `index.html` turns the same items and series into a verdict. It has no side effects and fetches nothing.

- `SWIM.at(T)`: score 0–100, verdict **Good / Fair / Poor / Not advised**, colour, reasons (weakest first), wetsuit
  advice and a badge. Near "now" it uses the live items, otherwise the hour's values from the slider series.
- `SWIM.day(dayStart)`: evaluates every daylight hour of that (Pacific-time) day and returns the mean water temperature,
  the highest waves and current, the **best window** (neighbouring hours with the same verdict within 5 points of the best
  score) and the day's verdict. Day chips use it.
- `SWIM.sun(t)`: sunrise and sunset at the marina from the NOAA solar-calculator equations (±1 min; checked at startup
  against the 2026 June solstice, 05:48 / 20:34 PDT).
- `SWIM.vis(wq)`: underwater visibility, below.

Each factor scores 100 at its "good" value and 0 at its limit, linearly (`CONFIG.swim`):

| Factor | Good | Limit (→ Not advised) | Notes |
|---|---|---|---|
| Water temperature | ≥ 18 °C | < 10 °C | Bay water is ~10–18 °C all year; wetsuit advice by temperature (4/3 mm + hood below 13 °C, 3/2–4/3 mm below 16 °C, …) |
| Waves (offshore Hs) | ≤ 0.3 m | ≥ 1.0 m | Open-Meteo value outside the breakwater; the coves are calmer |
| Bay current | ≤ 0.2 m/s | ≥ 0.6 m/s | a recreational swimmer manages ~0.8 m/s |
| Wind | ≤ 5 m/s | ≥ 12 m/s (Beaufort 6) | |
| Water-quality index | 100 | — (never vetoes) | clarity, oxygen, algae; **not a bacteria test** |
| Daylight | sunrise … sunset | night | 60 within 30 min of sunrise/sunset (boats can't see swimmers) |
| Tide | | | +5 bonus near slack water (rise rate < 5 cm/h) |

Score = ½·(weakest factor) + ½·(mean of factors), plus the slack bonus. Any limit makes the hour **Not advised** (score ≤ 15).
Good ≥ 70, Fair ≥ 45, else Poor. A missing temperature or wave value counts as 40 and is listed as a reason. The verdict
carries the **weakest badge among its inputs**, so a verdict built on forecasts says ESTIMATED and one built on demo
values says SIMULATED.

**Underwater visibility** (Details tile only; the 3D underwater view is drawn as clear water) comes from USGS turbidity:
Secchi depth ≈ 1.7 / K_d (Poole–Atkins), K_d ≈ 0.4 + 0.07·FNU per metre (a rough fit for turbid estuaries), horizontal
visibility ≈ 1.2 × Secchi. 0 FNU → ~5 m, 10 FNU → ~1.9 m, 25 FNU → ~0.9 m. Without turbidity it inverts the quality index;
without any data it assumes 1.5 m. Real visibility also depends on algae, dissolved colour and light; treat it as ESTIMATED.

The planner is a rule of thumb from bay-scale values, **not safety advice**. `SWIM.disclaimer` (shown in the UI) says so,
reminds you that harbour basins and boat channels are often closed to swimming, and links California BeachWatch
(https://beachwatch.waterboards.ca.gov) for bacteria results.

## Seabed and wave model (Brickyard Cove, South Cove, marina)

**Bathymetry.** `tools/bake-bathy.mjs` downloads NOAA BlueTopo tile BH44J5D6 (public-domain 4 m GeoTIFF on
`noaa-ocs-nationalbathymetry-pds`, AWS Open Data), reprojects UTM 10N to the app's local metres, samples it bilinearly
on a 5 m grid and converts NAVD88 to mean sea level (MSL is 0.997 m above NAVD88 at NOAA 9414863 Richmond). Depths run
from 0.4 m on the mudflats to 9.4 m in the dredged marina basin. The seabed is drawn as a mesh, mud-coloured when
shallow and darker when deep. Land and breakwaters come from the same OSM outlines as the map.

**Shorebird Park at 1 m.** The same script fetches the USGS 3DEP 1 m DEM for the park and its shores (cached in
`tools/.osm-cache/3dep-shorebird.tif`). Each 1 m post takes lidar where it is above 3DEP's flattened water surface
(NAVD88 > 0.05 m) and BlueTopo below that, converted to MSL; the outer 15 m fades into OSM land at +3 m or the 5 m
seabed so the edges meet. The heights are row-delta encoded and deflated; the app inflates them with
`DecompressionStream`. In the app the patch replaces, inside its box: the flat land and its overlays (lawns, paths and
roads are painted onto the terrain instead), the 5 m seabed, and the wave model's land mask. Ground above +2.5 m MSL is
land; lower ground (rock toe, beach) floods and dries with the tide. Buildings stand on the lidar ground, and the probe
and underwater camera use the 1 m heights. Low quality draws every second post (2 m).

**Rocks and obstructions.** `tools/bake-hazards.mjs` lists what is charted between Shorebird Park and Brickyard Cove in
NOAA's electronic charts: three rocks that cover and uncover off Shorebird Park's east shore, a post (pile) at the end of
the sailing-basin dock, and a ruined snag that is always under water near the basin mouth. It adds a rock-armour toe
around the Brickyard peninsula tip found in USDA NAIP aerial photos. Seven years (2012–2024) were registered to the map;
the check against the OSM and lidar shorelines matched to within a pixel or two. For each year every water pixel at
least 3 m from shore was compared with the mean of the water around it (±15 m). Only features dark in at least 6 of 7
years were kept, and each was checked by eye. What the photos could not show: the Bay is too turbid for anything
submerged away from shore. The charted rocks off Shorebird Park are not visible in any year (the flight tides are
unknown), and dark spots along that shore are mixed with tree shadow, so none were added there. BlueTopo was also
searched for seabed highs, but in this basin it is built from sparse older soundings with about ±1 m uncertainty, so
its 1–2 m bumps cannot be told apart from interpolation and none were used.

In the app each item becomes low-poly boulders or a wooden post/trunk. A pink ring with a yellow warning triangle at the surface marks each one from
above (Layers: "Rocks & obstructions"). The probe names the nearest item within 150 m, with its source. Positions are
RECORDED (charts and photos, about ±5–10 m); heights are estimates, because the chart gives no depths here:
"covers and uncovers" rocks top out at −0.3 m MSL, the rock toe near the surface, and the snag below low water. The
rocks are smaller than a wave-model cell, so waves pass over them.

**Currents.** `FLOW` computes the depth-averaged current on a 10 m grid over the same box (`solveFlow`):

- The flow is treated as **friction-dominated potential flow**. With Manning-type bottom friction the discharge per unit
  width is q = −K·∇ψ with K = h^(5/3) (h = depth at MSL), and continuity gives ∇·(K∇ψ) = ∂η/∂t.
- Three unit cases are solved: 1 m/s east and 1 m/s north imposed on the open edges (scaled so that water at the NOAA
  station depth, 2.5 m, moves at exactly 1 m/s), and a tide rising at 1 m/s with the edges held level. The live field is
  their sum weighted by the SFB1218 current (east, north components) and the tide's rise rate (from the NOAA prediction,
  ±1 h). So the bay current runs faster over deep water and slower over the flats, and the coves fill on the flood and
  drain on the ebb, with inflow = cove area × rise rate.
- Each case is a Jacobi-preconditioned conjugate-gradient solve (relative residual 10⁻¹⁰). All three run once, about 1 s
  in total, in a **Web Worker** so the page stays responsive (on the main thread if workers are blocked). After that each
  hour is just a weighted sum, uploaded as a half-float texture for the shaders. Ponds not connected to the open edges
  get no flow.
- Limits: quasi-steady and depth at MSL; no inertia, so no eddies, jets or flow separation behind the breakwater tips.
  It ignores wind-driven drift (often the larger surface current on a windy afternoon) and density/river effects. The
  speed is clamped to 1.5 m/s. Use it to see where water goes and roughly how fast, not as a measured value (ESTIMATED).

**Wave physics.** A GPU solver (Three.js `GPUComputationRenderer`, one 400×325 float texture at Medium) integrates the
time-dependent **mild-slope equation with currents** (Kirby 1984 form) at the representative absolute frequency ω:

    D²η = ∇·(c·c_g ∇η) − (σ² − k²·c·c_g)·η − μ·Dη,   D = ∂/∂t + U·∇,   ω = σ(k) + k·U

U is the computed current. Two wave–current effects follow:

- **Doppler shift.** In each cell k solves ω = σ(k) + k·U (three Newton steps on the full dispersion relation, with the
  incoming wave direction). Against the current the waves shorten and steepen; with it they lengthen. σ, the frequency
  felt in the moving water, sets c, c_g and the breaking and friction terms. The ∇·U·Dη term is dropped (small here).
- **Advection.** η and Dη are carried by U (first-order upwind differences, stable because |U|·Δt/Δx ≪ 1), so the
  current carries the wave field and refracts it across current gradients, for example at the cove entrances on the ebb.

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

### Interface and views

- **Full-screen 3D, MSN-Weather layout.** The canvas fills the window. Everything else floats over it as iOS-style
  translucent bubbles (blurred, semi-transparent): a hero bubble with the swim verdict, water temperature and any
  warnings; the day strip and hourly slider at the bottom; a grid of detail tiles (water temperature, waves, current,
  tide, water quality, wind, underwater visibility, daylight); a layers bubble; and the view controls. Each bubble
  minimises to a pill showing one key value and expands again; the state is remembered. Every value keeps its units,
  status, time, source and badge (behind a tap when minimised).
- **White map.** Land, coastline, roads, buildings and docks are plain near-white with light shading, so only the water,
  seabed and currents carry colour.
- **Current streaks.** Fading white streaks drift with the computed current. Each trail is where the particle was over the
  last 8 s at the shown speed-up, which scales with zoom (×20 close in, ~×120 at the default view, up to ×300) so trails
  keep a readable length; the label shows the current factor. Longer trail = faster current.
- **Underwater view.** Tap the water in the normal view, then **Dive here** in the probe (or the Underwater button):
  the camera starts at that spot, about 1.5 m below the surface (mid-depth where shallower). Without a tap it starts in
  open water by the outer harbour. The water is drawn clear (no murk; only distant fade, `CONFIG.underwaterView.clearM`)
  so the seabed is visible. The real Bay is far murkier: see the Visibility tile. The surface is drawn from below (brighter
  inside Snell's window), and suspended particles drift with the current at real speed.
- **Probe.** Tap the water for latitude/longitude, depth at MSL and at the current tide, the local current and the
  model wave height there, each labelled ESTIMATED or MODEL.

## Configuration / API setup

Edit the `CONFIG` block at the top of the module script in `index.html`:

- **Stations.** `coopsStations`, `usgsStations`: add, remove or reorder. They are tried in order. Find others at
  https://tidesandcurrents.noaa.gov/map/ and https://waterdata.usgs.gov/.
- **Model point.** `openMeteo.lat/lon`.
- **Keys.** None needed. Optional `usgsApiKey` (free from https://api.data.gov/signup/) raises the USGS rate limit
  if many people share one IP.
- **Freshness.** `refreshMinutes`, `maxAgeMin`, `discardAfterHours`, `timeoutMs`.
- **Current station.** `currentStation` (NOAA CO-OPS current-prediction station id and depth bin).
- **Physics.** `bayDepthM`, `fetchKm`. **Thresholds.** `wq`, and `swim` for the swim planner. **Demo defaults.** `demo`.

### Re-baking the map and seabed

```bash
node tools/bake-osm.mjs
```

This queries Overpass (with retry and backoff; the public server is often busy) and rewrites only the
`<script id="geo">` block. Raw responses are cached in `tools/.osm-cache/` (git-ignored); delete it to re-download.
Change `CORE` (detailed box), `WIDE` (coastline box) or `ORIGIN` at the top of the script.

`node tools/bake-bathy.mjs` rewrites only `<script id="bathy">`. `PATCH` sets the 1 m box; keep its edges on x ≡ y ≡ 2.5 (mod 5) so it meets the seabed mesh. To move or grow the modelled area, change `REGION`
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
seconds while it warms up). Its GPU memory is a few MB. The current solve runs once at startup (~1 s, in a Web Worker,
so the page doesn't freeze); until it finishes the coves show still water.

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
- Warnings pill in the hero bubble = something isn't live; expand it to see which source failed and why.
- DELAYED badge = the station stopped reporting recently (maintenance is common). The last value is still shown with its age.
- A source failure falls back down the chain in the table above. If everything fails, the tile says SIMULATED and the
  warnings pill says so. Data refreshes every 10 min and immediately when the browser comes back online.
- USGS stations occasionally drop a parameter (e.g. chlorophyll). The index then uses the remaining ones and lists what it used.

**Map looks wrong or empty.** If `index.html` shows "Map data missing", the `geo` block was overwritten. Re-run the bake script.

## Attribution and licences

- Map data © OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright
- Water data: NOAA CO-OPS and USGS (U.S. public domain). Bathymetry: NOAA National Bathymetric Source BlueTopo (U.S. public domain). Shorebird Park terrain: USGS 3DEP (U.S. public domain). Rocks: NOAA ENC and USDA NAIP (U.S. public domain). Marine model: Open-Meteo (CC BY 4.0).
- Three.js (MIT). No Google imagery, tiles or 3D assets are used.
- Code: see `LICENSE`.
