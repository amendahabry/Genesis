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

## 6. Milestone 2: landscape detail

**Rivers** (`rivers.ts`)
- The simulation's river tiles are traced into lines: each tile flows to its lowest river neighbour, sources are taken longest first, and a tributary ends where it meets a river already traced. Flow is accumulated down each line, so rivers widen as they gather water.
- Each line is a smooth curve: the tile centres meander within their tiles (a noise field, never more than 0.42 tile off centre) and are rounded by Chaikin smoothing. The river ends 0.95 tile out into the sea or lake it runs into.
- *Water level.* The level never rises downstream. It follows the ground, eases down to the sea or lake past the last land, and meets a tributary's junction at the same height. Where the level drops sharply the river has rapids (foam in streaks along the flow) and, past a drop of 0.7 per tile, a waterfall (white water in streaks).
- A spring high in the mountains starts past the last fall in its first third, so a river shows from where it has come down into its valley. Falls further along are drawn as waterfalls.
- *Terrain.* A grid of 4 cells per tile holds each point's distance to the nearest river bank and that river's level. The ground is cut down into a bed under the water, with banks that rise ever steeper away from it. The cut fades out before the grid's reach ends, so the land never steps up in a wall, and never goes below the sea, so a mouth never opens an inlet the sea floods.
- *The ribbon.* A mesh along each line, a little wider than the bed, with its own material: water that flows downstream (faster on steep stretches), foam on rapids, streaks down falls, ice in a cold winter. It fades in at the spring and out at the mouth.

**Highland lakes**
- The simulation's lake tiles that do not touch the sea and lie among land higher than the lowlands are highland lakes. Each holds its water just below the lowest land around it, in a basin carved for it. Lakes by the coast stay at the sea's level, as before.
- A lake's surface covers only the cells of its own basin, so its water never floods a neighbouring valley or another lake's basin at a different level.
- The water shader tells dry land from water by the surface's own height, not the sea's.

**Trees** (`trees.ts`)
- Four kinds, each one instanced mesh: broadleaf, conifer, palm and acacia, chosen by biome (conifers in the taiga and mountains, acacias on the savanna, palms on warm beaches, deserts and in rainforests).
- The number of trees on a tile follows the simulation's wood, thinned where fields and roads have cleared the land, so felling and regrowth show as they happen. Chunks of 16 by 16 tiles are rebuilt when their wood changes (checked every 2 s), nearest first, within 8 ms a frame.
- They grow in as the camera comes close, replacing the canopy painted on the terrain at far zoom.
- *Seasons.* Broadleaves turn in autumn, tree by tree, and stand bare in a cold winter: a light haze of grey-brown twigs dusted with snow. Conifers carry snow on the faces turned up. A cold beach or desert has no trees.
- *Wind.* The trees sway gently, more in the simulation's storms (by its rain field). The sway is decoration; the storm that drives it is real.
- Each preset caps how many trees are drawn: Low 6,000, Medium 15,000, High 30,000, Ultra 50,000, Cinematic 80,000. Trees cast and receive shadows when shadows are on.

**Roads and fields up close**
- Each road tile links to its two best neighbours, diagonals included, and the terrain shader draws the links as worn paths, wider where traffic is heavier, with ruts close up. They replaced the old stripes along tile rows, which formed a lattice.
- Worn ground around busy roads is tinted. Beaches have surf and foam (milestone 1). Fields are parcels with crop rows at a fixed angle per parcel (milestone 1).

**Defects found in the screenshots and fixed**
- a waterfall at a spring drawn as a white pillar;
- a white triangle where a river met the sea, and mouths that opened inlets;
- roads drawn as a lattice of stripes;
- highland lakes drawn as dark hollows: the water shader discarded every fragment above sea level;
- a lake's surface drawn as a rectangle over the neighbouring lake's basin, and over a little river's channel beside it;
- a lake level compared as a double against a Float32Array, which hid every lake;
- bare winter trees as dark blobs on the snow;
- broadleaves standing on cold beaches (the palm's fallback).

**Performance** (Intel UHD 630 at 1920×1080, headless Edge, paused; `tools/gfx-dynres.mjs`, 300 frames per view after 10 s to settle; the High preset, 30,000 trees)

| View | Dynamic off: avg / 1% low | Dynamic on: avg / 1% low | Scale reached | M1, dynamic on |
|---|---|---|---|---|
| World | 26.0 / 19.2 fps | 52.5 / 28.8 fps | 0.60 | 58.3 fps |
| Kingdom | 27.1 / 17.6 fps | 53.3 / 29.6 fps | 0.60 | 57.9 fps |
| Town | 25.6 / 18.1 fps | 45.4 / 29.5 fps | 0.60 | 60.0 fps |
| Street | 22.9 / 17.3 fps | 41.6 / 21.3 fps | 0.60 (the floor) | 48.8 fps |

- The landscape detail costs about 10 to 25% of the frame rate. With it, no view reaches 60 fps on this integrated GPU at 1080p, even at the 0.6 scale floor. The 1% lows improved (fewer climbs back up the scale).
- The Medium and Low presets (fewer trees, smaller shadows) and lower resolutions were not measured in this milestone; milestone 7 measures them, and the GTX 1050.

**Gallery tracing.** `GALLERY_TRACE=1 node tools/gfx-gallery.mjs …` prints each step with its time. Early in this milestone two gallery runs were extremely slow (one took about 10 minutes for 4 scenes, another produced no scene in 25 minutes). The cause was not identified: once rebuilt, every later run, traced, took about 7 s a scene, and a probe of the first frames found no stall (each camera move's detail was built within a few frames). If it recurs, the trace shows which step is slow.

## 7. Milestone 3: architecture and life

**Towns** (`towns.ts`)
- Each town is built from its plan (`src/sim/townplan.ts`, the same plan the town view uses), so every building stands for something the simulation holds:
  - each household's home: a hut, a house or a manor (a main house, a wing and a garden) by its estate;
  - the longhouse and the houses the town's shared housing is counted in, and tents for those with no room;
  - each public building in the town's list: granary, workshop, market, temple, library, barracks and aqueduct;
  - the construction site, its walls as high as the work done, in scaffolding, with stone and timber waiting;
  - the keep where the realm's ruler lives, flying the realm's colours;
  - the square with its well (a fire pit in the first era);
  - the walls, when the town has built them: a palisade or stone walls with towers, higher and with roofed towers when built twice, with a gateway wherever a road leaves, and none across water.
- *Lanes* run along the plan's streets wherever they pass a building. The plan's paths out to the fields are left to the terrain's own roads and tracks.
- *Style* follows the town:
  - era: wattle and thatch and round huts, then timber and plaster under thatch, then plaster under tile or shingle, then stone and tile, then taller stone towns;
  - climate: flat roofs with parapets, and mud or whitewashed walls, where it is hot and dry; steep roofs where it is cold, which carry snow in winter (as the trees do);
  - culture: the realm's colour on doors, flags and the shrine's roof, and a touch of it in tiled roofs;
  - wealth: the household's estate.
- Temples change most with the era: a ring of standing stones, a timber shrine on a platform, a columned temple, then a great hall with a spire, or a dome where it is hot.
- Buildings stand on a plinth where the ground slopes, with their door towards their street.
- One merged mesh per town. A town is rebuilt only when what it shows changes (its buildings, construction progress, residents, era, ruler or the land), nearest the camera first, within 6 ms a frame. From far away buildings grow about their own centre, up to 1.7 times, so towns stay legible at the kingdom view.
- *Ruins* of fallen towns are broken stone walls.
- Trees no longer grow on a building, square or lane; the forest is refreshed where a town changes.

**Life** (`life.ts`)
- *People:* every citizen on screen stands at their simulated position (smoothed between steps, as the 2D layer did), in their trade's colour, green when sick, smaller as a child. A citizen standing in the water is a fisher at work, drawn in a boat. Figures turn to face the way they last moved.
- *Carts:* every merchant on a trade journey is an ox cart facing where it is bound, loaded with the colour of its goods, or empty on the way home.
- *Soldiers:* each army's soldiers (up to 60 shown) stand in ranks around its position, in the realm's colour, with spears and shields, facing their target. The march line, banner and count stay on the 2D layer.
- *Smoke* rises only from a workshop's forge or from a home, hall or keep that someone is in now. Hearths smoke more in the cold months.
- Nothing walks, bobs or sways on its own. Motion is only the simulation's, and the smoke drifts on the wind.
- From far away, figures grow (up to 4 times) so crowds, caravans and armies stay visible. People are drawn in 3D from 12 pixels per tile; farther out the 2D layer keeps drawing the crowd as dots.
- The 2D layer no longer draws houses, walls, landmarks, carts or soldier ranks in the WebGL renderer. It keeps the settlement markers at far zoom, labels, banners, selection, and the signs of plague, unrest and famine. The Canvas renderer is unchanged.

**Defects found in the screenshots and fixed**
- streets drawn as full cells: wide pale boulevards, and straight paths cutting across the fields;
- lanes running through empty country at the edge of stone-age towns;
- soldiers drawn white: the realm colour's CSS form is not one Three.js reads;
- thatch roofs greyed by the realm's colour mixed into them, and roofs too close to the walls' colour;
- a realm-blue shrine roof too saturated;
- people too small to read at street level (now 1.3 times life size against the buildings).

**Performance** (Intel UHD 630 at 1920×1080, headless Edge, paused, the GPU otherwise idle; `tools/gfx-dynres.mjs`, High preset)

| View | Dynamic off: avg / 1% low | Dynamic on: avg / 1% low | M2, dynamic on |
|---|---|---|---|
| World | 25.4 / 16.5 fps | 50.3 / 28.1 fps | 52.5 fps |
| Kingdom | 26.3 / 14.8 fps | 50.9 / 29.9 fps | 53.3 fps |
| Town | 24.8 / 18.0 fps | 44.3 / 18.9 fps | 45.4 fps |
| Street | 21.9 / 17.2 fps | 39.8 / 29.8 fps | 41.6 fps |

- Towns and life cost 2 to 5%. At street level the towns take 1 to 2 ms a frame (28.3 ms against 26.4 ms with them hidden). The summer world's 35 towns hold about 33,000 triangles.
- During this milestone the user's own browser was at times using 86% of the same GPU; measurements taken then (4 to 9 fps) were discarded, and these were taken with it idle.

**Known**
- The staged fixture's two straight river rows one tile apart, drawn faithfully as two ribbons.
- The gallery's worlds have no army; soldiers were checked with an army added in a test page only.
- A town's people stand where the simulation's coordinates put them, which can be inside a building's footprint; the town view places them by the plan.

## 8. Milestone 4: atmosphere

**The time of day** (`src/render/gl/sky.ts`, `Sky.setHour`)
- One step of the simulation is a whole day, so the hour belongs to the picture alone. It runs only while the simulation runs (paused, the clock stops), a day in `dayLength` seconds (12 minutes in every preset; 0 holds it). `genesis.r.setHour(h)` sets it; the gallery's scenes give theirs (noon unless stated).
- The sun rises in the east at 6, passes through the north (so the land is lit from the top of the map, as before), and sets in the west at 20. Its colour warms near the horizon; dawn and dusk warm the sky's light and, with post-processing, the grade.
- At night a cool moonlight from the north-east, a darker blue sky light and haze, and dimmed reflections of the sky (each water material's own reflection strength follows the daylight). The sun's shadows switch off with the sun.
- *Lit windows* glow at dusk and at night on the walls of homes where at least one of the household sleeps that night: not away with an army, with settlers or on a trade journey. Temples, workshops and empty homes stay dark. Which windows of a lit home glow is a fixed hash of the window's place.
- Morning mist thickens the haze from about 4:30 to 9:30.

**Weather from the simulation's rain field** (the field the farms grow under; Canvas renderer unchanged)
- *Clouds*: a layer above the land where the rain field is high, read through a soft noise warp (the field is coarse, a cell every 2 to 3 tiles) and shaped by a fixed tileable noise; darker where it storms. Seen from the world and kingdom views; it fades as the camera comes down through it.
- *Cloud shadows* on everything lit (terrain, water, trees, towns, people): each lit material takes a patch that dims the sunlight by the cover of the cloud between it and the sun, along the sun's direction. They fade with the sun.
- *Rain*, or *snow* where it is cold (the tile's temperature, or in winter cool land, the same rule as the season's snow), around the camera from the town view in, in proportion to the rain field there: none in fair weather, heavy in a storm. Streaks and flakes keep their screen size at every zoom, drift with the wind, and stay put on the map as the camera moves.
- *Storms*: a darker sky, gale-blown trees (already from milestone 2), rougher water with whitecaps, and lightning flashes every few seconds, only where the rain field reaches a storm and never in snow. The flashes' timing is decoration; the storm is the simulation's.
- Haze thickens in the rain.

**Post-processing** (`post`: off in Low and Medium, at dusk and night in High and Ultra, always in Cinematic)
- Bloom (Three.js `UnrealBloomPass`), with a threshold above the water's glints, so only lit windows and the brightest light bloom; a colour grade (night desaturation towards moonlit blue for all but bright lights, mist, the low sun's warmth, a soft vignette); then ACES tone mapping as before.
- Without post-processing the windows still glow; they only lack the halo.

**Defects found in the screenshots and fixed**
- The sea's storm effects never appeared: the water shader compared the rain texture (which holds rain ÷ 2) with storm thresholds of 1.2 to 1.5. It now reads rain, so storms roughen the sea and raise whitecaps where the simulation has them.
- Bloom turned the moon's glints on the sea into a field of stars. Highlights from direct light are now bounded while the sun is low or down, and the bloom threshold is above them.
- Rivers and lakes glowed bright blue at night: they reflect the sky from their own reflection map, which the scene's night dimming did not reach.
- Clouds were speckled (the detail texture's fine grain) and square (the rain field's cells): they now use their own soft noise and a warped read of the field.
- Post-processing cost a third of the frame (24 to 16 fps at street level at night): multisampling a half-float target is slow on integrated GPUs. It is now kept for Cinematic only; the others render the target without it, at no visible cost to the edges at 1080p.

**Performance** (Intel UHD 630 at 1920×1080, headless Edge, paused, High preset, the GPU otherwise idle; `tools/gfx-dynres.mjs`, and `--hour 22` for the night)

| View | Day (13:00), dynamic off / on | Night (22:00, bloom and grade), dynamic off / on | M3, dynamic on |
|---|---|---|---|
| World | 23.9 / 47.3 fps | 27.5 / 58.3 fps | 50.3 fps |
| Kingdom | 24.5 / 47.0 fps | 28.3 / 56.8 fps | 50.9 fps |
| Town | 24.1 / 43.1 fps | 29.5 / 58.1 fps | 44.3 fps |
| Street | 21.6 / 39.2 fps | 27.2 / 55.6 fps | 39.8 fps |

- By day the atmosphere costs 1 to 7%, most at the world and kingdom views, where the cloud layer is drawn. At night it is faster than milestone 3's day: the sun's shadow pass stops, which saves more than post-processing costs. 1% lows with dynamic resolution on are 20 to 29 fps; 60 fps is not reached.

**Not yet**
- There is no on-screen clock or time-of-day control yet, and the new settings (`dayLength`, `post`, `precip`) have no panel: both come with milestone 5's settings.
- Freezing is unchanged from milestones 1 and 2: cold seas, lakes and rivers ice over in winter.

## 9. Milestone 5: settings and photography

**The graphics panel** (menu → 🖥 Graphics; `src/ui/graphics.ts`)
- The renderer (Automatic, WebGL, or the original Canvas), the five presets, and every setting: render scale, high-DPI, dynamic resolution and its target, antialiasing, texture filtering, terrain detail, shadows and their detail, wet ground, trees, the picture's day length, bloom and grade, rain and snow. Each applies as it changes and is kept in this browser; the panel says which settings differ from the preset and offers to go back to it. Changing the renderer or antialiasing rebuilds the view in place (the camera and layers stay).

**The benchmark** (in the panel)
- Pauses the world, holds the picture's clock at 13:00, and measures each preset (dynamic resolution off, the current antialiasing throughout) at four views of the current world (whole world, kingdom, town, street of its largest town): each preset settles first, then 180 frames a view are timed from the browser's frame callbacks. Shows the average and the slowest 1% for every cell, the map's size and the GPU, and suggests the highest preset that averages 50 fps with its slowest 1% at 25 fps or better everywhere (else the highest at 28 fps, with dynamic resolution). Everything is put back afterwards; Esc stops it. `tools/gfx-bench.mjs` runs it headless.
- Measured on the UHD 630, the map 1024×648 (a 1600×900 window; frames per second, average / slowest 1%; 120 seconds in all):

| Preset | World | Kingdom | Town | Street |
|---|---|---|---|---|
| Low | 60 / 54 | 60 / 59 | 60 / 50 | 60 / 58 |
| Medium | 52 / 30 | 60 / 58 | 60 / 54 | 60 / 54 |
| High | 51 / 24 | 60 / 59 | 60 / 58 | 60 / 48 |
| Ultra | 42 / 28 | 53 / 30 | 53 / 30 | 56 / 30 |
| Cinematic | 19 / 14 | 21 / 16 | 22 / 18 | 22 / 15 |

  It suggests Medium: High misses only at the world view, by its slowest frames. At this smaller map the presets up to High reach the 60 fps refresh, where at 1080p (sections 7 and 8) they do not. A 180-frame sample's slowest 1% is two frames, so that column varies from run to run (High's world view gave 29 in an earlier run, Cinematic's averages 27 to 34).

**The clock** on the map (top right, WebGL): the picture's hour with the sun or moon; ⏸ when held. A click opens photo mode.

**Photo mode** (O, or the menu)
- The map fills the window; the interface goes. Optionally without names, markers and borders.
- The picture's hour (held while set; the simulation is not touched), and depth of field: sharp at the view's centre, softer nearer and farther (Three.js `BokehPass`, its strength scaled with the camera's distance).
- *Pictures*: the view as framed, rendered again at the screen's size, twice it, 4K or 8K wide (as far as the GPU allows), saved as PNG. The renderer draws one frame at the higher pixel ratio (labels and lines scale with it) and composes the GPU picture with the 2D layer if wanted.
- *Camera paths*: keys (the view and its hour) added where the camera is, played back on a smooth curve (Catmull-Rom through the keys, the zoom eased in its logarithm, the hour the short way round the clock), at 1 to 12 seconds between keys; saved and opened as JSON (`genesis-camera-path`, version 1, with the world's name, seed, year and day).
- *Frames for video tools*: `node tools/render-path.mjs <world.json> <path.json> <outdir> [--fps 30] [--width 1920] [--view 1920x1080] [--overlay]` renders the path over a saved world, paused, as `frame-00001.png`… with a `manifest.json` (fps, size, frame count, the path and the world). Remotion takes the sequence as images (`staticFile` and `<Img>` per frame, or ffmpeg into a video); HyperFrames as an image-sequence clip. Checked with a 2-key dusk-to-night path: 21 frames at 5 fps in 15 seconds.

**Defects found in the screenshots and fixed**
- Depth of field blurred the whole view: the aperture reached full blur half a tile from the focus. It now reaches it at 25 to 80% of the camera's distance.
- The benchmark's first view of each preset caught that preset's start-up work (trees and towns rebuilt), and one slow frame ruled out Medium and High; each preset now settles before it is measured.
- Dusk barely differed from day: the sky's fill light outshone the low sun. The golden hour now dims the fill and warms the sun and the grade.
- The WebGL view drew its weather with the Weather layer off.

**Not yet**
- Depth of field ignores the trees' and buildings' growth when far away (the depth pass draws them at their true size); in close views, where it matters, they are at their true size anyway.
- A recorded video in the browser itself (the frames are rendered by the tool).

## 10. Milestone 6: the interface

*Audit first* (`tools/ui-shots.mjs` captures every screen below; the "before" set is the browser test's screenshots). Defects found and fixed:
- The top bar overflowed: at 1720 px the last six buttons (People to ☰ Menu) were off screen, at 1920 px 300 px of it. It now fits from 1280 to 2560 px (measured: the bar's scroll width equals its width): labels give way first, then the less used buttons, which are in the ☰ menu or have keys.
- The tool panel's labels were cut off ("Bless Lan…", "Raise Lan…") and its groups drawn with dashed frames: the family tree's `.tgroup` class shared the panel's name. Renamed to `.tfam`.
- A town's granary reading ("1506 / 1410 · 33 days") wrapped to five lines: long bar readings now take their width.
- Clouds covered the information maps (political, faith, mood…): the WebGL view draws clouds and rain on the terrain map only.
- Glaciers ended in the tile grid's steps, visible from afar: their edge is now the tiles' blend thresholded through noise.
- Photo mode's O (milestone 5) had taken Ruler mode's War key: Ruler mode keeps O.

*New:*
- **Heraldry** (`src/render/heraldry.ts`): a coat of arms for every realm. The field takes the realm's colour; the metal, division and charge (twelve: sun, star, moon, tree, tower, mountain, waves, wheat, key, eye, boar, bird) come from its id, so the arms are stable. A realm that broke away bears its parent's charge on a different division. The shape follows the era (round hide shield, kite, heater); the crest follows the government and rank as they are now (feather, coronet, crown, imperial crown, laurel for a republic, radiant star for a theocracy); a fallen realm's arms are grey. Shown in the realm and town panels, the relations table, the realms history, the Ruler panel and realm chooser, and over each capital on the map (in place of the 👑).
- **Portraits** from what the simulation knows: the family (skin and hair follow the surname), age, the work (helmet and mail by era, priest's hood, scholar's cap, straw hat, apron…), wealth (gold collar or patched cloth), a ruler's crown and ermine; a nose, brows, ears and shading.
- **The title**: a moving picture behind the menu. With no world loaded it is a backdrop world of its own (seed 777), generated and simulated for its first 30 years while the title is up, a few days a frame; the camera visits its largest towns at the golden hour and the caption names the town under it, with its real people count and year. Back on the title from a game, the same camera goes over the game's own (paused) world and gives the camera back on Continue. The menu sits on the left, over a shade. The light's hour is the picture's alone; reduced motion holds the camera still; `?backdrop=off` turns it off and `?backdrop=<seed>` tries another world.
- **Loading screen** for a new or loaded world: the steps it runs (shaping the world, reading and restoring a save, building the landscape, preparing the picture), each label being the work under way, with a bar. The world stays paused behind it; a later load overtakes an earlier one.
- **Minimal interface** (Z, or ▣ in the top bar): the map and the top bar alone. **Full screen** (Shift+F, or ⛶). **Quick picture** (Shift+S): the map as it is, names included, without the interface, at the screen's size.

*Checks:* `npm test` 110/110; determinism hashes unchanged (the simulation was not touched); all ten browser tests pass. The browser test first failed: a loaded world ran two days behind the new loading screen (the save/load round trip changed the tick); the world now waits paused until the screen lifts.

## 11. Milestone 7: measurement

The full method, the tables and the conclusions are in `docs/PERFORMANCE.md`. In short, measured on the UHD 630:
- 60 fps at 1080p only with dynamic resolution lowering the rendered resolution (Low at ×0.75, High at its ×0.60 floor). High at full resolution: 31 to 42 fps.
- No preset reaches 30 fps in every view at 4K. 60 fps at 4K is not achieved on this machine.
- 500 and 2,500 people run at the 30 days a second asked for. 10,000 people now run at 9 to 14 days a second (2 to 4 before). 25,000 people run at 1 to 3.

Two defects found by measuring were fixed: towns rebuilt for every change of population, and the simulation starved behind slow drawing.
One remains open: the street view slows after the world has run, by a cause not found.

## 12. After milestone 7: the open performance issues

Details, figures and method in `docs/PERFORMANCE.md` ("Fixed after milestone 7").
- **The street view slowed after the world had run.** A browser trace found the cause: trade routes, migration and
  march lines were drawn whole, dashes and all, thousands of pixels off screen. They are now cut to the screen
  first. 10,000 people, street view: 11 → 60 fps paused, 5 → 34 fps running.
- **Less sent to the GPU.**
  - The land's detail follows the resolution actually drawn.
  - Smoke only near the view.
  - Only the instance slots in use are uploaded.
  - From afar, towns cast no shadows and use a far version without sub-pixel parts.
- **Less CPU per frame.**
  - The 2D land picture, kept only for the minimap, is painted at 2 pixels a tile.
  - Map-mode colours are not re-uploaded in the modes whose shader draws the realms.
  - Distant towns don't rebuild for invisible details.
- **The simulation** (results unchanged, determinism hashes identical):
  - one pass for the yearly culture sums;
  - a day's costliest steps wait for a fresh frame rather than overrun one by half again.
- **Still open:**
  - single simulation steps of 90 to 140 ms in the largest worlds;
  - the GPU-bound world view at 25,000 people (27 fps);
  - dynamic resolution's floor;
  - Cinematic on integrated graphics.

## 13. Visual quality correction (V1): the asset pipeline and the reference village

The brief: the 3D view still read as a low-poly prototype. Before widening anything, build one early-era settlement
(woodland, fields, hills and a river) to a convincing standard, from real textures and models, and show it in
before-and-after pictures. This section covers that slice. Later eras still use the milestone 3 buildings.

### 13.1 Audit of the assets before V1

| Part | Before V1 |
|---|---|
| Terrain | Procedural colour per biome, painted in the shader from noise and a 256 px detail texture. No real albedo, normal or roughness, and visible tile-scale bands. |
| Buildings | Extruded boxes with flat-coloured pitched roofs (`towns.ts`). No doors, windows, timber frames, eaves or foundations, at any distance. |
| Roads and lanes | Straight strips along the town plan's grid. Inside towns, everything sat on a rectangular grid. |
| Trees | Cones and icosahedra (two shapes), instanced. Close up they read as toys. |
| Ground cover | None. Grass, crops and stones were colour alone. |
| People | Capsule figures 2.8 m tall, gliding without a gait. |
| Water | Correct shapes, but the ripples were bump-mapped from screen-space derivatives, so close up they broke into 2×2-pixel blocks. |
| Rain and snow | 1-pixel lines and square flakes sized in screen pixels. Snow showed as white squares. |
| Smoke | Icosahedra. |
| Sky light | Hemisphere and sun only. No image-based light. |
| File formats | No external assets at all: nothing to load, cache or compress. |

### 13.2 The asset pipeline (`tools/assets/`)

- **Sources.** Poly Haven and ambientCG, all CC0. Every file is listed in `tools/assets/manifest.json`, with its
  URL, author and use. Kenney and Quaternius were considered, but their CC0 packs are low-poly and stylised, which
  is the look being replaced. The licences are in `ASSET_LICENSES.md` and, machine-readable, in
  `public/assets/index.json`.
- **Steps.**
  1. `fetch.mjs` downloads the sources into `asset-src/`. This folder is not committed; downloads are checked and
     skipped when present.
  2. `textures.py` builds the textures.
     - Terrain layers: albedo plus a packed normal-and-roughness map, flattened so a repeat shows no banding.
     - Building materials: albedo, normal, and ARM (AO, roughness, metalness).
     - The vegetation atlas (2048×1024, 8 cells): leaf clusters assembled from scanned leaves, plus procedural
       grass, wheat and meadow tufts.
  3. `models.mjs` simplifies each scanned model (meshoptimizer) into two levels of detail, with textures at
     512 px.
  4. `build.mjs` compresses everything:
     - meshopt geometry (`EXT_meshopt_compression`) and WebP textures;
     - 512 and 1024 px texture sets (the `assets` setting);
     - `index.json`, which records sizes, triangle counts and sources.
- **The result.** 114 files, 24 MB, in `public/assets/`.

### 13.3 At run time (`src/render/gl/assets.ts`)

- **Loading.** One library for the session, loaded when a preset with `assets` > 0 is chosen.
  - It is fetched once and cached by the browser; repeat visits load from cache.
  - Materials are shared by every world and are never patched per world: the village clones them.
- **Terrain textures.** Two `DataArrayTexture`s (albedo, and normal-roughness), 8 layers each, with mipmaps and
  anisotropic filtering.
  - The shader picks layers by the masks that colour the land (grass, dry grass, dirt, soil, rock, forest floor,
    sand, snow) and blends them along the textures' heights, so edges are ragged rather than smooth fades.
  - Each layer is tinted by the land's own colour, keeping 55% of its detail's chroma.
  - **Distance-dependent detail:** a 2 m scale close up fades into a 9 m scale farther off, and the textures fade
    out where a texel is under a few pixels.
  - **Against repetition:** at the coarse scale, a second sample is turned and shifted, and the two are blended
    through large-scale noise.
  - Rock is triplanar on steep ground.
  - **Wetness and snow:** rain darkens the ground, and puddles gather in hollows on bare earth only. Falling snow
    settles on level ground first.
- **Image-based light.** The HDR sky (Poly Haven, CC0) is prefiltered (PMREM) and lights every physically based
  material. It gives way to the sun at the golden hour.
- **Instancing and LOD.**
  - Props are instanced. Each one uses its 1,000–2,500-triangle scan only where it would be drawn over 70 px tall,
    and its 300-triangle version everywhere else.
  - Ground cover is instanced, within a radius that follows the camera.
  - Near trees are instanced from five generated shapes.
  - Far broadleaves and conifers are impostors of the near shapes (§13.9). Palms, acacias, and all trees with the
    asset library off, keep the milestone 2 shapes.
  - Villages are built for era ≤ 1 towns near the view, nearest first, a few per frame, and dropped as the view
    leaves.

### 13.4 The reference village (`village.ts`, `mesher.ts`)

Era 0 and 1 settlements within the view are rebuilt as architecture in metres (1 tile ≈ 36 m), from the
simulation's own town plan, buildings and people.
- **Buildings.**
  - Stone footings; limewashed timber frames with sills, posts and braces.
  - Thick thatched roofs with eaves, verges and ridges.
  - Plank doors; shuttered windows, lit at night when someone is home.
  - Chimneys that smoke in the cold months.
  - Round houses in era 0, longhouses, the chieftain's hall with a watchtower, a granary on staddle stones, a
    smithy, market stalls, a shrine or stone circle, and building sites with scaffolding.
- **Organic layout.**
  - Each lot is nudged and turned toward its street door.
  - Lanes curve from the green out through the gates, with a path from every door to the nearest lane.
  - The palisade follows the town's real outline, with gates where the roads leave and gaps where a river runs
    through.
  - Yards, wattle-fenced gardens, woodpiles, stumps, barrels, buckets and baskets; a well or a firepit on the green.
  - The ground decal (lanes, worn yards, gardens) is painted per town and draped on the land. It takes rain
    (puddles) and snow (trodden slush), and never crosses water.
- **Trees close up** (`treesNear.ts`). Broadleaves have bark limbs and lobed crowns of leaf-cluster cards. Conifers
  have whorls of drooping branch cards. Both have baked crown shading, seasons, a gentle sway and cut-out shadows.
- **Ground cover** (`flora.ts`). Everything is deterministic per place and kept off lanes, yards, buildings and
  water.
  - Crossed-card grass and meadow tufts, tinted by biome and season. They are shown only close up: from higher, a
    tuft reads as a star.
  - Crops on cultivated land, coloured and grown by the same parcels, strips and seasons the terrain shader paints
    under them.
  - Bushes, fallen branches, stumps, stones and boulders.
- **People** (`life.ts`). True scale (1.72 m; children 0.68 of that) with a walk cycle (legs, arms, a bob).
  - The gait is driven by the distance each citizen actually moved this frame. A citizen standing still stands.
  - Soldiers carry spear, shield and helmet.

### 13.5 Atmosphere and image quality

- **Water.** Ripple normals now come from heights sampled at the neighbouring pixels (`bumpNormalD`), not
  screen-space derivatives. Close up, the 2×2-pixel blocks are gone.
- **Rain and snow.**
  - Rain is soft streaks of true length (about 0.7 m, faint at the ends) and is never thinner than a pixel. When it
    falls far away it is fainter rather than thinner.
  - Snow is round, soft flakes.
- **Smoke.** Soft, lumpy, camera-facing puffs that grow from 0.6 m to 3 m and drift downwind.
- **Shadows.**
  - The shadow box is bounded near the camera, so close-up shadows are sharp at any tilt.
  - The normal bias scales with the shadow texel.
  - Soft shadows (a wider PCF kernel) are a setting.
- **Resolution.**
  - The `resolution` setting (1080, 1440, 2160) draws exactly that many rows, whatever the window, render scale or
    dynamic resolution, so 2160 is a native 3840×2160 picture, not an upscale.
  - The graphics panel shows the drawing buffer's size, measured every half second.
  - Screenshots render at their own width (`capture`), independent of the render scale.
  - Cinematic draws at the screen's full native resolution (render scale 1, device pixel ratio up to 4, no dynamic
    resolution).
- **Default preset by GPU.** A first start on an integrated or mobile chip (Intel UHD/Iris, Mali, Adreno, software
  renderers) begins on Medium; other chips begin on High. This is only the starting point: every preset, Cinematic
  included, can be chosen on any chip.

### 13.6 The before-and-after gallery

`tools/slice-scenes.json` holds ten fixed cameras on the gallery's own worlds.

| Scene | What it shows |
|---|---|
| v01 | Town overview |
| v02 | Street level |
| v03 | A lane |
| v04 | Sunset (19:18) |
| v05 | Night (22:30) |
| v06 | Rain |
| v07 | Snow (the winter world) |
| v08 | Conifer forest |
| v09 | River |
| v10 | Fields |

The rain and snow scenes name their weather (`weatherShown`, which affects the picture only).
- **"Before"** was built from commit a302a64, the commit before V1, in a separate worktree. Two lines were added
  for photography only: the same `weatherShown` hook, and the camera's zoom limit raised so it can reach the same
  street-level cameras.
- **Captures.** Both sides used the High preset on the same GPU (Intel UHD 630):
  - native 1920×1080 (`test-output/slice-before`, `test-output/slice-after`);
  - after only, native 3840×2160 drawn through the new resolution setting (`test-output/slice-after-4k`).
- **Side by side:** `test-output/slice-compare/`.
- **Command:**

  ```
  node tools/gfx-gallery.mjs <outdir> --scenes tools/slice-scenes.json --set preset=high[,resolution=2160]
  ```

### 13.7 Cost, measured (Intel UHD 630, Edge, 1920×1080, the simulation paused; `tools/gfx-parts.mjs`)

| Preset, street-level camera | Before V1 | After V1 |
|---|---|---|
| High, dynamic resolution off | 33 ms | 83–100 ms |
| Medium, dynamic resolution off | — | 67 ms |
| Medium, dynamic resolution on (the integrated default) | — | 33 ms |
| Low (no assets) | — | 17 ms |

- **Where High's time goes**, by removing one part at a time; frame times are rounded to 60 Hz intervals:
  - textured terrain, about 33 ms;
  - the village (including its shadow pass), about 33 ms;
  - image-based light, about 17 ms;
  - soft shadows, about 17 ms.
- **Fixed along the way:**
  - props used their full scans everywhere: now per-instance LOD, 290k fewer triangles at street level;
  - ground cover used full-detail stones: it now uses the light level;
  - the coarse terrain scale no longer fetches normals where the fine scale is also drawn.
- **Still open.** On this integrated chip, High at native 1080p is a 10–12 fps preset. It is meant for discrete
  GPUs. The integrated default is Medium with dynamic resolution, which runs at the old High frame rate.

### 13.8 Not done yet, and what the pictures still show

- **Ambient occlusion.** Only baked AO exists: the scans' AO maps, tree crowns and ground-cover shading. Screen-space
  AO (the `ao` setting in the Ultra and Cinematic presets) is not implemented yet, and the setting does nothing.
- **GPU texture compression.** WebP compresses the download only, so textures sit uncompressed in GPU memory (about
  100 MB at 1024 px). KTX2/Basis would cut that by about 4×.
- ~~Far trees~~: done in §13.9. Palms and acacias still use the simple shapes; they have no detailed shape yet.
- **Conifers close up** are recognisable but stylised. Since §13.9 they stand straight (no more twist), but their
  whorls are still regular.
- **Later eras** (2 and above) still use the milestone 3 buildings. The village builder covers eras 0 and 1 only, as
  the brief's first step asked.
- **People** have the right scale and gait, but they are simple figures without faces or cloth.
- **Rain** at overview height is subtle: correct in scale, but easy to miss.
- **Trade-route dashes** from the map's 2D layer still appear in photographs.

### 13.9 Distant trees: impostors of the near trees (`treeImpostors.ts`)

Before, every tree beyond the few hundred detailed ones was a low-poly cone or pair of spheres in one flat colour.
In wide shots that was most of the picture. Now far broadleaves and conifers are impostors: one camera-facing quad
per tree, showing a picture of the same detailed tree, taken from the direction it is seen from.

- **The pictures.**
  - When the asset library loads, each of the five detailed shapes is rendered from 64 directions over the upper
    hemisphere (a hemi-octahedral 8×8 grid), at 96 px a view (64 px with 512 px assets).
  - The three broadleaves are rendered a second time without leaves, for winter.
  - Each view keeps colour, with the crowns' baked shade, and a normal with a leaf-or-bark mark. All of them go into
    one atlas with two attachments and mipmaps: 3072×1536, about 50 MB at 96 px.
  - The bake runs once per detail change. The overview's first build grew from 7.9 to 8.7 s in the gallery (not
    timed on its own).
- **At run time.**
  - The view direction is turned into the tree's own frame (each tree has its own yaw) and picks the cell.
  - The quad is laid out the way that cell's camera was.
  - It is lit through the stored normals with the near leaves' physically based material, so near and far trees
    match.
  - Grow-in, the biome's canopy tint, per-tree autumn colour, bare broadleaves in a cold winter, and snow on faces
    turned upward all work as on the near trees.
  - In the shadow pass the quad faces the sun.
- **Alpha.** A plain alpha test, not alpha to coverage. To stop far crowns thinning as the mipmaps blur their edges,
  alpha is raised with the mip level.
- **Measured on the UHD 630 at 1080p** (GPU time from timer queries; `tools/gfx-parts.mjs`, which now enables them):

  | Camera | High (old shapes → impostors) | Medium |
  |---|---|---|
  | Overview (zoom 140) | 81.6 → 89.5 ms | 63.7 → 64.2 ms |
  | Wide (zoom 60) | 87.7 → 92.5 ms | 78.9 → 80.4 ms |
  | Forest (zoom 400) | no change | |

  - With alpha to coverage, the impostors cost a further frame interval at High, so it is off.
  - A Lambert material instead of the physically based one saved nothing: the cost is fill, not lighting.
  - Shadows from the impostors cost under 1 ms.
- **Conifers.** Their branch cards drew the atlas's one-sided spray with every tip pointing the same way round the
  trunk, so each conifer twisted to one side. The far pictures made that obvious. Every other card is now mirrored
  and tilted the other way, and cut to the spray's band (more cards per whorl make up the width). The flag-like
  leader card is gone.
- **Gallery:** `test-output/slice-imp/` (the ten slice cameras), and sheets against V2 in `test-output/imp-compare/`.

