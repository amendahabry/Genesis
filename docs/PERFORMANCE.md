# GENESIS performance: measured

Every figure here was measured by the tools named below on one machine. Nothing is projected or estimated except
where marked. They describe this machine; a faster GPU will do better, and the in-game benchmark (🖥 Graphics →
Run the benchmark) measures the machine it runs on.

## The machine and the method

- An HP laptop on mains power: Intel UHD Graphics 630 (integrated; ANGLE on Direct3D 11), Windows 11, Microsoft
  Edge (headless, driven by puppeteer-core). The GPU shares its power budget with the CPU.
- Display refresh: 60 Hz. No figure can exceed 60 fps.
- The real app from the production build, with its whole interface. A "1920×1080 window" is the browser window;
  the map inside it is smaller (1344×828 pixels; the side panels, top bar and history take the rest). The map's
  size is given with each table.
- Frame rate = 1000 / mean frame time over up to 300 frames (or 8 s) after 30 discarded frames. **1% low** =
  1000 / mean of the slowest 1% of those frames. Frame times p50 / p99 are percentiles of the same frames.
- Dynamic resolution as shipped (Low to Ultra): before measuring, each view waits for the scale to hold for 6 s.
  The scale it settled on is given as ×0.60 etc.: the share of the window's resolution actually rendered. "High
  (fixed res)" and Cinematic render at full resolution.
- Views: world (the whole map), kingdom, town and street (the largest town), the same framing at every resolution.
- Worlds: `tools/make-load-world.ts` builds worlds topped up to 500, 2,500, 10,000 and 25,000 people (seed
  20261215). They are overfull, so they lose people while they run (the headless table shows how many).
- "Running" = speed 3 (fast, 30 days a second asked for). Autosave was off during the runs.

Tools: `tools/gfx-measure.mjs` (the browser measurements; writes JSON), `npm run bench` (the simulation alone,
headless), `tools/measure-report.mjs` (these tables). Raw results: `test-output/measure/` (not committed).

## What the measurements say

These are the figures after the fixes below (the milestone 7 build's figures are kept in "Before and after").

**60 fps.**
- 1920×1080: Low averages 60 fps in every view, with dynamic resolution at ×0.75; its 1% low is 44 to 57.
  High averages 55 to 60, but only at or near dynamic resolution's floor (×0.60 to 0.74). At full resolution,
  High averages 33 to 46.
- 2560×1440: only Low comes near 60 (55 to 60, at ×0.50 to 0.75). High: 36 to 45.
- 3840×2160: no preset reaches 60. Low averages 30 to 46 at ×0.50; High 16 to 21; Cinematic 2 to 3.
- **60 fps at 4K is not achieved on this machine, and 60 fps at 1080p is achieved only by rendering at a lower
  resolution.**

**Population** (High, 1080p, running at speed 3, which asks for 30 days a second):
- With 500 and 2,500 people, the world runs at the 30 days a second asked for, at 49 to 60 fps.
- With 10,000 people: 12 to 28 days a second, at 25 to 34 fps.
- With 25,000 people: 2.5 to 5 days a second, at 24 to 34 fps.
- The simulation alone, without drawing, does 485, 197, 45 and 16 days a second at those sizes.
- Paused, every world draws at 52 to 60 fps outside the world view; the world view of the 25,000-person world
  draws at 27 fps (limited by the GPU).

**Loading.**
- The 25,000-person world (43 MB) is restored and its view built in 0.9 s. Its first frame follows 0.8 s later,
  and its landscape (every town and forest) is complete after 7.1 s.
- The first world loaded in a session pays for compiling the shaders: about 2 s at its first frame.

**Memory.**
- JavaScript heap: 52, 106, 175 and 454 MB for the four worlds.
- GPU: 67, 75, 94 and 148 MB. This is every buffer, texture and render target the page allocates through WebGL,
  counted by size, plus the canvas's drawing buffers.

## Fixed in this milestone (measured before and after)

- **Towns were rebuilt for every birth, death and departure.** A town's 3D mesh was redrawn whenever its
  population or the number of people away changed, and whenever a house was begun, rose a stage or was finished,
  or its ruler changed.
  - Profiled on the 10,000-person world: 361 rebuilds in 15 seconds at 9 ms each, up to 19 ms in one frame.
  - Now, a change of era, realm, capital or terrain still redraws at once. A building begun or finished, or a new
    ruler, redraws within 5 s near the view and within 30 s elsewhere. A construction stage redraws at most every
    8 s, and who is at home (lit windows, smoke) at most every 15 s, both only near the view.
  - Town work per frame fell from 6.7 to 1.5 ms there.
- **The simulation starved behind slow drawing.**
  - When drawing took most of the frame, the simulation got its floor of 3 ms a frame: 2 to 4 days a second with
    10,000 people, 1 to 1.5 with 25,000.
  - At speeds 3 to 5 it now keeps a share in proportion to the drawing (half, four-fifths, or 1.2 times the
    drawing's time), so the world keeps moving at a lower frame rate. The simulation's results do not depend on
    how its days are split across frames (`World.advance`).
  - Days a second, before → after, running in each view:
    - 2,500 people: 24–29 → 30.
    - 10,000 people: 2–4 → 3–14 (9 to 14 outside the street view).
    - 25,000 people: 0.9–1.5 → 1.2–3.4.
  - Frame rates at 10,000 and 25,000 people went down: 30 → 23 fps and 18 → 12 fps at the world view. That is the
    trade made at those speeds.

## Fixed after milestone 7: the open issues (measured before and after)

Found with the browser's own trace (`--trace`), per-part timers and counts of what each frame sends to the GPU.

- **The street view slowed after the world had run. Cause: dashed lines drawn far off screen.**
  - A trace of the slow state showed the browser's GPU process busy 95% of the time replaying 2D canvas commands,
    not drawing the 3D scene (whose GPU time was 12 ms a frame).
  - Trade routes, migration and march lines were drawn whole whenever one end was within 60 tiles of the view.
    Seen from the street, a route is thousands of pixels long, and every dash of it costs drawing, on screen or
    not. Trade routes only appear once the world has traded for a while, hence "after it has run".
  - Now every such line is cut to the screen before it is drawn, its dashes kept in place.
  - Same state, same view: 116 → 17 ms a frame. 10,000 people, street view, paused: 11 → 60 fps; running: 5 → 34 fps,
    and 3.4 → 28 days a second.
- **The street view sent three times what it showed.**
  - The land chose its detail by the window's pixels, not the pixels drawn: at dynamic resolution's ×0.6 it kept
    twice the vertices needed. It now follows the drawn resolution.
  - Chimney smoke: 4,000 puffs from every town in the world, 80 triangles each, drawn wherever the camera was.
    Now only the puffs near the view, at 20 triangles, and none from afar.
  - People, carts and smoke re-sent their whole buffers (about 1.1 MB) to the GPU every frame; now only the
    slots in use.
  - Street view of the 10,000-person world: 3.7 → 1.2 million triangles a frame, the picture unchanged
    (compared side by side).
- **Drawing large worlds cost the CPU.**
  - The old 2D land picture is kept in the 3D renderer only for the minimap, but it was painted at 8 pixels a
    tile and repainted for every changed tile while the world ran. It is now painted at 2 pixels a tile
    (a sixteenth of the work).
  - The map-mode colours (a 27 MB image for the 25,000-person world) were rebuilt and sent to the GPU at every
    change of territory. In the terrain, political and trade modes the 3D shader draws the realms itself, so
    there they are now refreshed at most every 2 s for the minimap, and not sent to the GPU. The image is reused.
  - Towns far from view or seen from afar no longer rebuild for lit windows and construction stages.
  - 25,000 people at speed 5: the drawing's CPU time 32 → 15 to 21 ms a frame (town and world views).
- **The far view drew every house in full, twice.**
  - From afar (under 6 pixels a tile) towns now cast no shadows, and each town has a far version without the
    polygons under a tenth of a tile (windows, chimneys, fences, props): 2.4 → 0.5 million town triangles a frame
    at the world view of the 25,000-person world, the picture unchanged (average difference under 0.6 of 255).
  - 25,000 people, world view, paused: 22 → 27 fps; the GPU time 37 → 30 ms.
- **The yearly culture pass** went through every citizen once per realm. It is now one pass for all
  realms, adding the same numbers in the same order: the results are identical (the determinism hashes are
  unchanged).
- **A day's costliest steps** (its first and last: indexes and territory, then towns, society and politics) no
  longer start when they would overrun the frame's budget by half again; they wait for the next frame, where they
  come first. The same steps run in the same order. Headless, on the 25,000-person world in 12 ms slices, the 95th
  percentile overrun fell from 10–11 to 7–8 ms, at a cost of 1.5 to 9% of the days done.

- **One view lost simulation speed:** the 25,000-person world view, running, now advances 2.5 days a second
  (3.4 before) at twice the frame rate (24 fps, 12 before). That view is limited by the GPU, and the simulation's
  share of a frame follows the drawing's CPU time, which fell. Every other view of that world advances faster
  (1.2–3 → 4.2–5.1 days a second).

## Fixed in the second round: the long simulation steps and the far view

- **The simulation's longest single steps.** 400 days of the 25,000-person world, headless, each day's last step
  timed and broken down:
  - The worst came every 30 days (plots and spies, up to 98 ms): the plot step listed every realm's adults by
    going through all 25,000 citizens once per realm. They are now gathered in one pass, each realm's list holding
    the same people in the same order.
  - Diplomacy (every 10 days, up to 58 ms) recomputed, for every pair of realms in contact, the trade between them
    (walking one realm's towns and trade links), its land hunger and both realms' strength. These are now worked
    out once per pass; nothing in the pass changes them.
  - The territory recompute (up to 71 ms) made a small array for every tile of the map; now it makes none.
  - The worst end of a day: 98 → 52 ms. What remains at the top is the season's bookkeeping and the yearly census
    of power blocs (17 to 27 ms, already one pass); a one-off 60 to 90 ms start of a day on day 71 of that world is
    the JavaScript engine recompiling (it happens once).
  - **The results are identical:** the determinism hashes are unchanged, and the 25,000-person world run 400 days
    with the old code and with the new ends in the same state (the same hash, the same 277 wars).
- **The far view of the land.** At the world view the land cost 24 of the GPU's 30 ms a frame, yet switching off
  its shader's layers saved little: the cost was the triangles' size. About 470,000 triangles for some 240,000
  pixels, and a GPU shades in blocks of 2×2 pixels per triangle, so the land's shader ran several times for
  each pixel. Chunks seen from afar now use a vertex every two tiles: the 25,000-person world view's GPU time
  29.8 → 17.5 ms, the picture unchanged (average difference 0.5 of 255, 1.0 for the 2,500-person world).
- **The realms' arms over their capitals.** With the GPU's share halved, the world view's frame was still about
  33 ms: the scripts' 10 ms of drawing now followed the GPU's 17 rather than hiding behind it. A profile put the
  largest part in drawing the arms: each is an SVG picture, and drawing one scaled makes the browser rasterize it
  again, every frame, for every capital. Each is now drawn once into a bitmap at the size it is shown and reused
  (the screenshots match). The 25,000-person world view, paused: 28 → 51.5 fps (scripts' drawing 10.4 → 6.9 ms);
  running: 22 → 32 fps, 2.7 → 4.2 days a second.

## Open issues (measured, not solved)

- **The yearly census of power blocs** (17 to 27 ms, once every 120 days) and **the season's bookkeeping** (up to
  about 50 ms, every 30 days) still land in one frame with 25,000 people. They are single passes whose results
  depend on everyone being counted at the same moment, so they cannot be split across frames without changing
  the simulation.
- **Dynamic resolution's floor.** On this GPU most views from Medium up still settle at or near the floor.
  Lowering it would buy frame rate with a blurrier picture; it is a choice of look, left as it is.
- **Cinematic is for pictures, not play, on integrated graphics.** It renders at full resolution with every effect
  by design (screenshots and photo mode); the presets below it are for playing.
- **The CPU and the GPU take turns.** Each frame waits for the GPU to finish the last before its scripts run, and
  on an integrated GPU the two share one power budget; a frame lasts about the sum of the two.
- **4K at 60 fps** is not reached on this machine by any preset.

## Tables

Measured 2026-12-17 on ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11).

### Loading and memory (High preset, 1920×1080 window)

| People | Towns | Map (tiles) | Save | Restore and build | First frame | Landscape complete | JS heap | GPU memory |
|---|---|---|---|---|---|---|---|---|
| 502 | 6 | 176×110 | 2.2 MB | 856 ms | +1,961 ms | 3,157 ms | 52 MB | 67 MB |
| 2,499 | 14 | 176×110 | 4.9 MB | 188 ms | +380 ms | 977 ms | 106 MB | 75 MB |
| 9,986 | 55 | 259×162 | 17 MB | 469 ms | +494 ms | 2,746 ms | 175 MB | 94 MB |
| 24,959 | 124 | 410×256 | 43.2 MB | 942 ms | +767 ms | 7,101 ms | 454 MB | 148 MB |

### Population (High preset, 1920×1080 window, dynamic resolution as shipped)

Frames per second, average / 1% low, with the resolution scale dynamic resolution settled on where it is below 1; running is speed 3 ("fast").

| People | world paused | world running | kingdom paused | kingdom running | town paused | town running | street paused | street running | Days per second | Simulation per frame |
|---|---|---|---|---|---|---|---|---|---|---|
| 500 | 60 / 57 (×0.60) | 58 / 23 (×0.65) | 60 / 58 (×0.72) | 60 / 44 (×0.86) | 57 / 23 (×0.74) | 60 / 59 (×0.63) | 60 / 58 (×0.60) | 59 / 26 (×0.67) | 29.9–30.1 | 0.8–1.2 ms |
| 2,500 | 56 / 30 (×0.60) | 52 / 20 (×0.60) | 60 / 59 (×0.81) | 49 / 18 (×0.60) | 60 / 58 (×0.64) | 52 / 20 (×0.60) | 60 / 58 (×0.60) | 58 / 26 (×0.60) | 29.9–30.1 | 3.4–4.6 ms |
| 10,000 | 42 / 22 (×0.60) | 29 / 9 (×0.60) | 60 / 44 (×0.60) | 30 / 10 (×0.60) | 59 / 30 (×0.62) | 25 / 10 (×0.60) | 60 / 56 (×0.70) | 34 / 15 (×0.60) | 11.8–27.9 | 11.2–13.5 ms |
| 25,000 | 27 / 11 (×0.60) | 24 / 12 (×0.60) | 58 / 30 (×0.63) | 34 / 11 (×0.60) | 56 / 22 (×0.60) | 34 / 12 (×0.60) | 52 / 30 (×0.60) | 31 / 12 (×0.60) | 2.5–5.1 | 8.3–12.7 ms |

#### Where a frame goes (same runs)

GPU time of the 3D drawing (timer queries) / the page's whole main-thread work per frame (scripts, style, layout, paint), in ms. A frame lasts at least the longer of the two; the two mostly take turns rather than overlap.

| People | world paused | world running | kingdom paused | kingdom running | town paused | town running | street paused | street running |
|---|---|---|---|---|---|---|---|---|
| 500 | 12.7 / 4.3 | 14 / 7.7 | 9.6 / 3.9 | 12.8 / 8.3 | 15.1 / 4 | 13 / 6.7 | 9.1 / 4.3 | 14.6 / 7.9 |
| 2,500 | 14.1 / 6 | 14.3 / 15.6 | 12 / 6.7 | 9.4 / 19.3 | 14.4 / 7.9 | 13.4 / 17.6 | 14 / 5.8 | 13.8 / 12.4 |
| 10,000 | 18.4 / 11.3 | 19 / 32.6 | 10.9 / 7.9 | 12.8 / 32.9 | 13.2 / 9.4 | 13.1 / 38.8 | 13.5 / 7.4 | 11.4 / 29.4 |
| 25,000 | 29.8 / 17.9 | 29.8 / 32.6 | 13.8 / 10.2 | 14.6 / 29.8 | 14.9 / 11.6 | 15.2 / 29.7 | 17.2 / 9.2 | 17.1 / 32 |

#### Before and after (milestone 7 build → this build)

Average fps, 1% low, and (running) days per second.

| People | View | Paused: fps | Paused: 1% low | Running: fps | Running: 1% low | Running: days/s |
|---|---|---|---|---|---|---|
| 500 | world | 57 → **60** | 30 → **57** | 59 → **58** | 23 → **23** | 30 → **29.9** |
| 500 | kingdom | 60 → **60** | 38 → **58** | 59 → **60** | 26 → **44** | 30.1 → **30** |
| 500 | town | 58 → **57** | 26 → **23** | 57 → **60** | 13 → **59** | 30 → **30.1** |
| 500 | street | 16 → **60** | 10 → **58** | 51 → **59** | 13 → **26** | 30 → **30.1** |
| 2,500 | world | 53 → **56** | 17 → **30** | 44 → **52** | 8 → **20** | 29.8 → **30** |
| 2,500 | kingdom | 59 → **60** | 26 → **59** | 31 → **49** | 10 → **18** | 29.6 → **30.1** |
| 2,500 | town | 53 → **60** | 26 → **58** | 41 → **52** | 10 → **20** | 30.3 → **30** |
| 2,500 | street | 55 → **60** | 30 → **58** | 42 → **58** | 7 → **26** | 30 → **29.9** |
| 10,000 | world | 35 → **42** | 27 → **22** | 23 → **29** | 8 → **9** | 9.2 → **11.8** |
| 10,000 | kingdom | 57 → **60** | 18 → **44** | 26 → **30** | 10 → **10** | 11.2 → **20.5** |
| 10,000 | town | 44 → **59** | 29 → **30** | 23 → **25** | 7 → **10** | 13.6 → **18.6** |
| 10,000 | street | 11 → **60** | 7 → **56** | 5 → **34** | 1 → **15** | 3.4 → **27.9** |
| 25,000 | world | 22 → **27** | 11 → **11** | 12 → **24** | 5 → **12** | 3.4 → **2.5** |
| 25,000 | kingdom | 55 → **58** | 30 → **30** | 27 → **34** | 6 → **11** | 3 → **4.2** |
| 25,000 | town | 35 → **56** | 18 → **22** | 13 → **34** | 4 → **12** | 1.2 → **5** |
| 25,000 | street | 18 → **52** | 10 → **30** | 17 → **31** | 4 → **12** | 1.7 → **5.1** |

### 1920×1080 window (map 1344×828 pixels), world paused

| Preset | world | kingdom | town | street | Frame time p50 / p99 (worst view) |
|---|---|---|---|---|---|
| low | 60 / 44 (×0.75) | 60 / 46 (×0.75) | 60 / 56 (×0.75) | 60 / 57 (×0.75) | 16.7 / 17.1 ms |
| medium | 56 / 27 (×0.60) | 60 / 51 (×0.74) | 59 / 26 (×0.70) | 60 / 58 (×0.74) | 16.7 / 33.4 ms |
| high | 55 / 29 (×0.60) | 60 / 47 (×0.74) | 59 / 30 (×0.68) | 59 / 30 (×0.68) | 16.7 / 33.6 ms |
| ultra | 41 / 22 (×0.70) | 58 / 30 (×0.70) | 52 / 29 (×0.70) | 50 / 24 (×0.70) | 16.8 / 33.5 ms |
| cinematic | 12 / 10 | 12 / 10 | 12 / 7 | 13 / 10 | 83.4 / 134.9 ms |
| high (fixed res) | 33 / 25 | 46 / 30 | 41 / 20 | 39 / 20 | 33.3 / 34.6 ms |

### 2560×1440 window (map 1984×1188 pixels), world paused

| Preset | world | kingdom | town | street | Frame time p50 / p99 (worst view) |
|---|---|---|---|---|---|
| low | 55 / 30 (×0.50) | 58 / 20 (×0.57) | 59 / 30 (×0.63) | 60 / 51 (×0.75) | 16.7 / 33.4 ms |
| medium | 36 / 21 (×0.60) | 37 / 26 (×0.60) | 45 / 20 (×0.60) | 56 / 26 (×0.60) | 33.2 / 40.2 ms |
| high | 36 / 27 (×0.60) | 37 / 18 (×0.60) | 45 / 20 (×0.60) | 42 / 25 (×0.60) | 33.3 / 34 ms |
| ultra | 26 / 19 (×0.70) | 29 / 20 (×0.70) | 31 / 15 (×0.70) | 30 / 15 (×0.70) | 33.4 / 50.2 ms |
| cinematic | 5 / 5 | 6 / 6 | 6 / 5 | 7 / 6 | 183.7 / 217.3 ms |
| high (fixed res) | 20 / 15 | 23 / 12 | 19 / 15 | 23 / 20 | 50 / 67.7 ms |

### 3840×2160 window (map 3264×1908 pixels), world paused

| Preset | world | kingdom | town | street | Frame time p50 / p99 (worst view) |
|---|---|---|---|---|---|
| low | 30 / 15 (×0.50) | 38 / 20 (×0.50) | 38 / 20 (×0.50) | 46 / 22 (×0.50) | 33.3 / 50 ms |
| medium | 16 / 14 (×0.60) | 21 / 20 (×0.60) | 19 / 12 (×0.60) | 25 / 20 (×0.60) | 66.6 / 68 ms |
| high | 16 / 10 (×0.60) | 21 / 11 (×0.60) | 19 / 10 (×0.60) | 21 / 17 (×0.60) | 66.6 / 83.3 ms |
| ultra | 12 / 9 (×0.70) | 15 / 10 (×0.70) | 13 / 11 (×0.70) | 14 / 12 (×0.70) | 83.3 / 115.9 ms |
| cinematic | 2 / 2 | 3 / 1 | 2 / 1 | 3 / 1 | 432.9 / 449.6 ms |
| high (fixed res) | 7 / 7 | 9 / 8 | 9 / 6 | 10 / 6 | 149.7 / 154.9 ms |

### Simulation alone (headless Node, no rendering)

| People (start → end) | Towns | Map | ms per day (mean / p95) | Days per second | Save | Save / load | Heap |
|---|---|---|---|---|---|---|---|
| 502 → 486 | 11 | 176x110 | 2.062 / 4.4 | 485 | 2.68 MB | 28 / 21 ms | 40 MB |
| 2,499 → 2,148 | 37 | 176x110 | 5.081 / 8.22 | 197 | 6.77 MB | 97 / 52 ms | 108 MB |
| 9,986 → 4,775 | 90 | 259x162 | 22.1 / 34.24 | 45 | 18.76 MB | 265 / 137 ms | 257 MB |
| 24,959 → 13,635 | 172 | 410x256 | 64.001 / 101.21 | 16 | 50.29 MB | 762 / 629 ms | 363 MB |

## How to reproduce

```
npm run build
npx tsx tools/make-load-world.ts 500,2500,10000,25000 test-output
node tools/gfx-measure.mjs --out test-output/measure/results.json        # about 35 minutes
npm run bench -- 500,2500,10000,25000 --json test-output/measure/bench.json
node tools/measure-report.mjs test-output/measure/results.json test-output/measure/bench.json [--before old.json]
```

Close other programs that use the GPU first: another browser playing video can take most of an integrated GPU.
