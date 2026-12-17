# Asset and dependency licences

GENESIS draws everything it shows itself: terrain, water, textures, colours and the sky are generated in code
(`src/render/gl/textures.ts`, `src/render/gl/shaders.ts`) from deterministic noise and the simulation's data.
No image, model, texture or sound from another game or a stock library is used.

| What | Where | Licence |
|---|---|---|
| three.js 0.187.0 (WebGL rendering library) | `node_modules/three`, bundled into the build | MIT, © 2010–2025 three.js authors |
| Cinzel and Inter fonts | @fontsource/cinzel 5.3.1 and @fontsource/inter 5.3.2, bundled into the build | SIL Open Font License 1.1 |
| Procedural detail texture, sky and environment light | generated at start-up by GENESIS's own code | part of GENESIS |
| Coats of arms and portraits | drawn as SVG by `src/render/heraldry.ts` and `src/ui/dom.ts` (`portrait`) from each realm's and person's data | part of GENESIS |
| Terrain, water and realm shaders | `src/render/gl/shaders.ts` (injected into three.js's standard materials) | part of GENESIS |

Development-only tools (not shipped): puppeteer-core (Apache-2.0), drives the installed Microsoft Edge for tests
and screenshots; Vite (MIT); tsx (MIT); TypeScript (Apache-2.0).
