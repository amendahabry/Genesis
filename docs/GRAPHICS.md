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
