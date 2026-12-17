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

**60 fps.**
- 1920×1080: Low averages 59 to 60 fps in every view, with dynamic resolution at ×0.73 to 0.75. Its 1% low is
  54 to 58 except at the world view (29). High averages 51 to 60, but only at dynamic resolution's floor (×0.60).
  At full resolution, High averages 31 to 42.
- 2560×1440: only Low comes near 60 (53 to 60, at ×0.50 to 0.70).
- 3840×2160: no preset reaches 30 fps on average in every view. Low averages 23 to 39 at ×0.50; High 12 to 19;
  Cinematic 3.
- **60 fps at 4K is not achieved on this machine, and 60 fps at 1080p is achieved only by rendering at a lower
  resolution.**

**Population** (High, 1080p):
- With 500 and 2,500 people, the world runs at the 30 days a second asked for, at 31 to 59 fps.
- With 10,000 people, it runs at 9 to 14 days a second, at 23 to 26 fps (street view excepted, see below).
- With 25,000 people, it runs at 1 to 3 days a second, at 12 to 27 fps.
- The simulation alone, without drawing, does 548, 183, 46 and 18 days a second at those sizes.
- Paused, the 25,000-person world draws at 18 to 55 fps depending on the view.

**Loading.**
- The 25,000-person world (43 MB) is restored and its view built in 1.9 s. Its first frame follows 0.8 s later,
  and its landscape (every town and forest) is complete after 8.5 s.
- The first world loaded in a session pays for compiling the shaders: about 2 s at its first frame.

**Memory.**
- JavaScript heap: 44, 73, 196 and 444 MB for the four worlds.
- GPU: 67, 75, 118 and 206 MB. This is every buffer, texture and render target the page allocates through WebGL,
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

## Open issues (measured, not solved)

- **The street view after the world has run.**
  - The same paused street view of the 10,000-person world: 32.6 to 33.5 fps over 16 samples after a fresh load.
    After the world had run for a while: 21 fps steady in one session, 11 to 12 fps in the measuring runs, and
    under 2 fps in one session.
  - The scene is the same (1.36 to 1.43 million triangles). Hiding any one part of it, the terrain and the towns
    included, did not change the rate, so it is not the cost of what is drawn.
  - The 500-person world's paused street view measured 60, 16 and 60 fps in three runs.
  - The cause is not found. The street rows below carry that uncertainty.
- **Drawing large worlds costs CPU.** With 25,000 people at the maximum speed, drawing takes about 32 ms of CPU a
  frame and town work 9 ms.
- **Dynamic resolution stops at its floor.** On this GPU it sits at its floor in most views from Medium up. Lower
  floors would buy frame rate at the cost of sharpness.
- **Cinematic is for pictures, not play, on integrated graphics:** 3 to 14 fps.
- **The 1% lows while running are low:** 1 to 26 fps across the worlds. Most of the slowest frames coincide with
  town rebuilds and simulation batches landing in the same frame.

## Tables

Measured 2026-12-17 on ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11).

### Loading and memory (High preset, 1920×1080 window)

| People | Towns | Map (tiles) | Save | Restore and build | First frame | Landscape complete | JS heap | GPU memory |
|---|---|---|---|---|---|---|---|---|
| 502 | 6 | 176×110 | 2.2 MB | 1,170 ms | +2,052 ms | 3,598 ms | 44 MB | 67 MB |
| 2,499 | 14 | 176×110 | 4.9 MB | 375 ms | +279 ms | 1,046 ms | 73 MB | 75 MB |
| 9,986 | 55 | 259×162 | 17 MB | 801 ms | +422 ms | 3,064 ms | 196 MB | 118 MB |
| 24,959 | 124 | 410×256 | 43.2 MB | 1,881 ms | +832 ms | 8,482 ms | 444 MB | 206 MB |

### Population (High preset, 1920×1080 window, dynamic resolution as shipped)

Frames per second, average / 1% low, with the resolution scale dynamic resolution settled on where it is below 1; running is speed 3 ("fast").

| People | world paused | world running | kingdom paused | kingdom running | town paused | town running | street paused | street running | Days per second | Simulation per frame |
|---|---|---|---|---|---|---|---|---|---|---|
| 500 | 57 / 30 (×0.68) | 59 / 23 (×0.60) | 60 / 38 (×0.91) | 59 / 26 (×0.83) | 58 / 26 (×0.74) | 57 / 13 (×0.62) | 16 / 10 (×0.60) | 51 / 13 (×0.60) | 30–30.1 | 0.9–1.3 ms |
| 2,500 | 53 / 17 (×0.60) | 44 / 8 (×0.60) | 59 / 26 (×0.69) | 31 / 10 (×0.60) | 53 / 26 (×0.60) | 41 / 10 (×0.60) | 55 / 30 (×0.75) | 42 / 7 (×0.60) | 29.6–30.3 | 4.3–6.7 ms |
| 10,000 | 35 / 27 (×0.60) | 23 / 8 (×0.60) | 57 / 18 (×0.61) | 26 / 10 (×0.60) | 44 / 29 (×0.60) | 23 / 7 (×0.60) | 11 / 7 (×0.60) | 5 / 1 (×0.60) | 3.4–13.6 | 9.5–13.9 ms |
| 25,000 | 22 / 11 (×0.60) | 12 / 5 (×0.60) | 55 / 30 (×0.60) | 27 / 6 (×0.60) | 35 / 18 (×0.60) | 13 / 4 (×0.60) | 18 / 10 (×0.60) | 17 / 4 (×0.60) | 1.2–3.4 | 10.2–21.8 ms |

### 1920×1080 window (map 1344×828 pixels), world paused

| Preset | world | kingdom | town | street | Frame time p50 / p99 (worst view) |
|---|---|---|---|---|---|
| low | 59 / 29 (×0.73) | 60 / 58 (×0.75) | 60 / 54 (×0.75) | 60 / 55 (×0.75) | 16.7 / 33.4 ms |
| medium | 52 / 30 (×0.60) | 59 / 23 (×0.71) | 58 / 26 (×0.64) | 60 / 52 (×0.73) | 16.7 / 33.5 ms |
| high | 51 / 30 (×0.60) | 60 / 55 (×0.60) | 59 / 30 (×0.60) | 57 / 30 (×0.60) | 16.7 / 33.5 ms |
| ultra | 38 / 24 (×0.70) | 52 / 30 (×0.70) | 46 / 20 (×0.70) | 42 / 28 (×0.70) | 33.2 / 37.7 ms |
| cinematic | 11 / 7 | 14 / 8 | 13 / 12 | 12 / 10 | 83.5 / 136.1 ms |
| high (fixed res) | 31 / 20 | 42 / 20 | 38 / 19 | 36 / 22 | 33.3 / 49.9 ms |

### 2560×1440 window (map 1984×1188 pixels), world paused

| Preset | world | kingdom | town | street | Frame time p50 / p99 (worst view) |
|---|---|---|---|---|---|
| low | 53 / 28 (×0.50) | 58 / 26 (×0.52) | 60 / 50 (×0.53) | 58 / 26 (×0.70) | 16.7 / 33.5 ms |
| medium | 35 / 20 (×0.60) | 36 / 20 (×0.60) | 33 / 16 (×0.60) | 49 / 30 (×0.60) | 33.3 / 50.1 ms |
| high | 34 / 18 (×0.60) | 35 / 24 (×0.60) | 32 / 18 (×0.60) | 38 / 28 (×0.60) | 33.3 / 50.1 ms |
| ultra | 25 / 19 (×0.70) | 28 / 19 (×0.70) | 23 / 19 (×0.70) | 27 / 20 (×0.70) | 49.9 / 51.6 ms |
| cinematic | 6 / 6 | 7 / 6 | 6 / 6 | 6 / 6 | 166.5 / 183.2 ms |
| high (fixed res) | 19 / 14 | 22 / 20 | 19 / 14 | 21 / 13 | 50 / 69 ms |

### 3840×2160 window (map 3264×1908 pixels), world paused

| Preset | world | kingdom | town | street | Frame time p50 / p99 (worst view) |
|---|---|---|---|---|---|
| low | 23 / 12 (×0.50) | 30 / 15 (×0.50) | 35 / 16 (×0.50) | 39 / 26 (×0.50) | 49.9 / 83.3 ms |
| medium | 12 / 10 (×0.60) | 17 / 14 (×0.60) | 17 / 11 (×0.60) | 23 / 19 (×0.60) | 83.3 / 102.1 ms |
| high | 12 / 10 (×0.60) | 16 / 12 (×0.60) | 17 / 8 (×0.60) | 19 / 13 (×0.60) | 83.3 / 100 ms |
| ultra | 9 / 5 (×0.70) | 12 / 10 (×0.70) | 12 / 10 (×0.70) | 13 / 10 (×0.70) | 116.5 / 216.6 ms |
| cinematic | 3 / 1 | 3 / 3 | 3 / 1 | 3 / 3 | 449.4 / 866.4 ms |
| high (fixed res) | 7 / 6 | 9 / 8 | 9 / 9 | 10 / 8 | 149.8 / 159 ms |

### Simulation alone (headless Node, no rendering)

| People (start → end) | Towns | Map | ms per day (mean / p95) | Days per second | Save | Save / load | Heap |
|---|---|---|---|---|---|---|---|
| 502 → 486 | 11 | 176x110 | 1.824 / 3.54 | 548 | 2.68 MB | 30 / 20 ms | 43 MB |
| 2,499 → 2,148 | 37 | 176x110 | 5.459 / 9.68 | 183 | 6.77 MB | 92 / 72 ms | 56 MB |
| 9,986 → 4,775 | 90 | 259x162 | 21.746 / 34.54 | 46 | 18.76 MB | 266 / 133 ms | 273 MB |
| 24,959 → 13,635 | 172 | 410x256 | 57.072 / 84.41 | 18 | 50.29 MB | 784 / 530 ms | 363 MB |


## How to reproduce

```
npm run build
npx tsx tools/make-load-world.ts 500,2500,10000,25000 test-output
node tools/gfx-measure.mjs --out test-output/measure/results.json        # about 35 minutes
npm run bench -- 500,2500,10000,25000 --json test-output/measure/bench.json
node tools/measure-report.mjs test-output/measure/results.json test-output/measure/bench.json
```

Close other programs that use the GPU first: another browser playing video can take most of an integrated GPU.
