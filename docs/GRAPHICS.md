# GENESIS graphics: audit, decision and plan

## 1. Audit of the renderer before the overhaul

**Architecture.** One `CanvasRenderingContext2D` draws everything, every frame (`src/render/renderer.ts`, 824 lines).
- *Terrain* (`terrain.ts`) is painted once, pixel by pixel, into an offscreen canvas at 8 pixels per tile (1,408 × 880 for the default 176 × 110 map). Tiles whose signature changes (forest, fields, roads, ruins, rivers) are repainted incrementally. Two half-size copies serve as mip levels. Each frame scales that image onto the screen with `drawImage`.
- *Atmosphere* (`atmosphere.ts`): a season tint at one pixel per tile, a wave pattern masked to water, a cloud layer from the simulation's rain field, and rain streaks.
- *Everything else* is immediate-mode drawing in screen space: territory overlays (an image at 8 px per tile), trade routes, citizens as rectangles batched by colour, houses as a triangle on a rectangle, armies, effects and labels (cached sprites).
- *Camera:* `{x, y, zoom}`, top-down only; zoom is screen pixels per tile, from about 6 to 48.
- *The town view* (`townview.ts`) is a separate Canvas 2D scene.

**What limits it.**
- *Resolution.* The terrain has 8 pixels of information per tile. Beyond zoom 8, every frame enlarges the same pixels: at zoom 48, a tile is six screen pixels per texel. A 4K screen shows no more than a 1080p one; it shows the same pixels larger. Coastlines, biome edges and borders are staircases of tile squares.
- *No elevation.* Height only shades the colour, so mountains are flat coloured areas. There is no camera tilt, perspective, shadow or occlusion.
- *Everything on the CPU.* Each house, person and wave crest is a Canvas call. It holds 60 fps today only because there is little to draw. The detail the brief asks for (individual trees, buildings and citizens at street level) does not fit that model.
- *No street level.* The maximum zoom shows about 40 tiles across a 1080p screen. A town is a cluster of 6-pixel icons.
- *No lighting.* No time of day, no sun direction beyond fixed relief shading, no fog, no post-processing.
- *Defects seen in the baseline gallery.*
  - Heavy rain over the mountains draws dense streaks that read as scratches on the snow.
  - A lake has a bright yellow-white halo (Tsoaabad).
  - A town on a small island draws houses and its wall ring over the sea: only the house centres are checked against water.
  - At low zoom the camera can show empty space beyond the map edge.

**What is sound and kept.**
- The renderer reads the simulation and never writes to it. The camera model and the small interface the UI uses: `cam`, `fit`, `flyTo`, `smoothZoomAt`, `clampCam`, `stopCamera`, `toWorld`, `pick`, `resize`, `draw`, `drawMinimap`, the layer flags, the selections and the brush.
- The map-mode overlay logic, the cached label sprites, the season and rain fields, and the town plan (`sim/townplan.ts`), which already lays out each town's lots and buildings.

## 2. Decision: Three.js, with custom terrain and water shaders

| | Fit for GENESIS |
|---|---|
| **Three.js** (MIT) | Real 3D: a height mesh for mountains, a tilted perspective camera, shadow maps, `InstancedMesh`, mipmaps, anisotropic filtering, multisampled render targets, LOD and frustum culling, and post-processing passes (bloom, SMAA, bokeh depth of field, ambient occlusion, tone mapping). About 170 KB gzipped. A future 3D view needs no new engine. |
| PixiJS (MIT) | A fast 2D sprite engine. Elevation, shadows and a tilted camera would all be faked, and a later 3D step would need a second engine. |
| Babylon.js (Apache-2.0) | Does everything Three.js does, but is several times larger and brings a full game engine (physics, GUI, audio) the project does not need. |
| Raw WebGL2 | No dependency, but shadows, post-processing and instancing would be written from scratch: much code and risk for no visual gain. |

**Chosen:** Three.js 0.187 as the GPU layer. The terrain, water, vegetation and building shaders are GENESIS's own, written for this world's data: the tile fields `height`, `biome`, `wood`, `cult`, `road` and `river`, the rain field and the seasons.
- *Independence.* The renderer reads `World` and never changes it. Determinism, saves and the simulation tests are untouched by construction.
- *The interface is kept.* The new renderer implements the same interface as the old one, so the app, Director Mode and every browser test drive it unchanged.
- *A fallback.* The Canvas renderer stays: it is used when WebGL2 is unavailable, can be chosen in the settings, and keeps drawing the minimap. The same build can therefore photograph both renderers for before-and-after comparisons.

**The camera, 2.5D.** The logical camera stays `{x, y, zoom}`, a ground point and a scale. The 3D camera looks at that point from a distance that gives the same scale. It tilts with zoom: straight down over the whole world (a readable map), increasingly tilted as it comes down to a kingdom, a town and a street. Picking and `toWorld` intersect the view ray with the terrain.

## 3. Plan (milestones, each verified and committed)
1. **Foundation.** The WebGL renderer behind the existing interface:
   - a chunked terrain mesh with real elevation and LOD, textured in the shader from biome, moisture and height with procedural detail, and smooth transitions between biomes;
   - sun lighting with shadows, water with depth colour, waves, foam and reflections, and map-mode overlays draped on the terrain;
   - labels and markers, picking, a classic-renderer fallback, and the gallery compared before and after.
2. **Landscape detail.** Instanced trees by species and season, with wind; rivers as smooth flowing ribbons with waterfalls; beaches; fields and roads at close zoom.
3. **Architecture and life.** Procedural buildings by type, era, culture, wealth and climate, laid out from the town plan; walls, towers and landmarks; citizens, soldiers, caravans and ships drawn from their simulated positions; smoke and construction.
4. **Atmosphere.**
   - Light: a day and night cycle (visual only, since one simulation step is a day), moonlight and night lights.
   - Weather: clouds and cloud shadows from the rain field, fog and mist, rain and snow, storms on the water, freezing.
   - Post-processing: bloom, tone mapping and colour grading.
5. **Settings and photography.** Presets (Low to Cinematic) and individual settings, a hardware benchmark, dynamic resolution, high-resolution and HUD-free screenshots, depth of field, camera paths, and scene export for Remotion and HyperFrames.
6. **Interface.** Typography, panels, banners and emblems, portraits, a cinematic main menu and loading screen, fullscreen, minimal-HUD and screenshot modes.
7. **Measurement.** Frame rates (average and 1% low), frame times, simulation throughput, memory and loading, at 1080p, 1440p and 4K, for every preset, several zoom levels, paused and running, with 500 to 25,000 citizens.

## 4. The gallery: fixed scenes for before-and-after comparisons
- `tools/make-gallery.ts` writes three worlds and 20 camera positions into `test-output/gallery`. The worlds and positions are deterministic, so the gallery can be rebuilt at any time.
  - *summer:* an organic history, seed 9001 after 150 years, mid-summer.
  - *winter:* the same world 60 days later.
  - *staged:* a labelled test fixture, not a history. Realms are set to eras 0 to 5, and their capitals are filled with people and buildings, to show dense cities and every era's architecture.
  - The camera positions come from the worlds' own data: the largest town, the most mountainous area, a coast, the densest forest, a river valley, the heaviest rain, the densest city, and each era's capital.
- `tools/gfx-gallery.mjs` photographs each scene with the world paused, at chosen resolutions and pixel ratios, with or without the interface. It times 90 frames per shot.

**Baseline (Canvas 2D renderer)**, 1920×1080, interface hidden, Intel UHD Graphics 630 (ANGLE, Direct3D 11) in headless Edge:
- every scene averaged 60 fps paused;
- the 1% lows were 30 to 59 fps (the worst was the winter kingdom, at 29.8);
- the default world holds 614 people.

## 5. Milestone 1: the WebGL foundation
`src/render/gl/` holds the new renderer. `GlRenderer` extends the Canvas `Renderer` and replaces only the ground. The 2D canvas stays on top for labels, markers, people and armies until milestone 3. `?renderer=classic` (or the `engine` setting) selects the old renderer. If WebGL2 is missing or fails, the app falls back to it.

**What is drawn**
- *Elevation* (`elevation.ts`), from the simulation's heights:
  - a cubic B-spline through the tile centres, which never overshoots, so no land sinks below the sea between land tiles;
  - ridged noise in the mountains and rolling noise in the hills;
  - an irregular coastline;
  - river channels that meander slightly within their own tiles. The simulation's rivers are straight, and the picture never moves them off their tiles.
  - The sea floor deepens with the simulation's depth.
- *Terrain mesh* (`terrainMesh.ts`): chunks of 32×32 tiles at 1, 2, 4 or 8 vertices per tile, chosen for about 7 px per vertex and built within a time budget each frame. Skirts hide the cracks between levels, and the vertices carry ambient occlusion.
- *Terrain shader* (`shaders.ts`), on a Lambert material:
  - biomes blend along noise-warped lines;
  - desert dunes;
  - fields: parcels turned their own way, in strips sown according to the season, with furrows and hedgerows;
  - forest canopy in crowns, autumn colour and bare winter trees;
  - swamp pools, rock with strata on steep ground, beaches by the real distance to the sea, roads as packed earth;
  - snow by height, temperature, glacier and winter, sliding off steep rock;
  - realms and towns as smooth regions with constant-width borders; the other map modes are draped over the terrain.
  - All colours are written in sRGB and converted to linear.
- *Water*:
  - colour by depth, with transparent shallows and an opaque deep sea;
  - scrolling waves, rougher in the simulation's storms;
  - foam on the shore and whitecaps in storms;
  - sea ice where the simulation's temperature freezes it in winter, with a ragged front;
  - the sea continues past the map's edge.
- *Light*: a sun at about 32° with shadows fitted to the view, sky fill light, distance haze when the camera tilts, and ACES tone mapping.
- *Camera*: straight down over the whole world, tilting up to 52° as you zoom in. Zoom now reaches street level (220 px per tile; the Canvas renderer stops at 48).

**Performance work, measured on the Intel UHD 630 at 1920×1080**
- Measured with a probe script: GPU time per frame, from timed renders read back with `readPixels`.
- The physically based terrain material cost about 31 ms per frame; the Lambert material with the same layers costs about 22 ms. The difference is mostly specular and image-based lighting. The physically based material is kept for Ultra and Cinematic (`pbrTerrain`).
- The terrain layers (realm borders, fields, canopy, warp, bump, rock) together cost about 7 ms.
- Anisotropic filtering costs under 1 ms.
- Triangle counts are small: 88 thousand at the world view, 1.3 million at street level, shadow pass included.
- The water's `discard` had disabled early depth rejection, so it was shaded under the whole land. It was removed.
- **Result with dynamic resolution off (the gallery's setting, full detail):** about 28 to 32 fps average and 15 to 20 fps 1% lows in most scenes. This GPU cannot run the full-detail shader at 60 fps at 1080p.
- *Dynamic resolution* (`dynamicRes`, on in every preset except Cinematic) therefore lowers the render scale, by steps, while frames miss the target (60 fps by default, down to `minScale`). It raises the scale again after a calm spell, and retries a failed scale only after a longer wait. Measured with `tools/gfx-dynres.mjs` (300 frames per view, paused, after 10 s to settle):

| View | Dynamic off: avg / 1% low | Dynamic on: avg / 1% low | Scale reached |
|---|---|---|---|
| World | 29.3 / 17.9 fps | 58.3 / 20.0 fps | 0.60 |
| Kingdom | 30.0 / 19.9 fps | 57.9 / 19.8 fps | 0.60 |
| Town | 31.5 / 22.4 fps | 60.0 / 58.7 fps | 0.66 |
| Street | 26.4 / 19.7 fps | 48.8 / 28.9 fps | 0.60 (the floor) |

  The 1% lows stay near 20 fps because the scale tries to climb back up from time to time and drops a few frames. Street level hits the 0.6 floor and stays under 60 fps. The machine's GTX 1050 was not used: headless Edge picks the integrated GPU. Milestone 7 measures the other resolutions, presets and world sizes.
- Screenshots are always taken at full scale.

**Graphics settings** (`quality.ts`)
- Presets Low, Medium, High (the default), Ultra and Cinematic.
- Settings: render scale, maximum pixel ratio, shadows and shadow size, terrain detail, anisotropy, antialiasing, physically based terrain, dynamic resolution, minimum scale and target fps.
- `window.genesis.gfx.get()` and `.apply(settings, save)` change them while the game runs. Antialiasing waits for the next world. The settings screen is milestone 5.

**Defects found in the screenshots and fixed**
- lowlands drawn as sand;
- canopy that was pixel noise;
- flat, blown-out snow;
- shallows too clear;
- river ends that became sea inlets with surf;
- blocky borders;
- land dipping under the sea between tiles (the old spline overshot);
- a shader that drowned low plains;
- the field pattern rippling in rings;
- grey towns, from a blue realm tint over dark roads;
- a seam where the sea met the map's edge;
- ice bands with straight edges.

**Known, for later milestones**
- The simulation's rivers run in straight lines. They are drawn faithfully; smooth ribbons and waterfalls come in milestone 2.
- In the staged fixture, Shoost's ring and label stand in the sea. That is the fixture's settlement position, the same in the Canvas baseline.
- Buildings, people and armies are still the 2D sprites (milestone 3). There are no clouds or rain in the 3D view yet (milestone 4). The minimap still uses the Canvas terrain.
