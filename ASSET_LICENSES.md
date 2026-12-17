# Asset and dependency licences

GENESIS draws most of what it shows itself: terrain colours, water, the sky, buildings' shapes, people and
heraldry are generated in code from deterministic noise and the simulation's data. Since the visual-quality
correction, the WebGL renderer also uses a small library of **scanned textures, models and an HDR sky, all CC0
(public domain dedication)**, from Poly Haven and ambientCG (below). No image, model, texture or sound from another
game is used, and nothing from a library with a licence that restricts commercial use, modification or
redistribution. Kenney's and Quaternius's CC0 packs were considered; nothing from them is used yet.

The sources are fetched by `tools/assets/fetch.mjs` (into `asset-src/`, not committed) from the list in
`tools/assets/manifest.json`, and turned into the shipped files in `public/assets/` by `tools/assets/build.mjs`
(resized, combined into channel-packed maps and atlases, meshes simplified into two levels of detail, compressed).
`public/assets/index.json` records each source, its author and licence, and is the machine-readable form of the
table below. The vegetation atlas (`public/assets/veg/atlas.png`) is composed by `tools/assets/textures.py`: leaf
clusters assembled from the individual leaves of the ambientCG leaf sets listed, and grass, wheat and meadow tufts
drawn procedurally (part of GENESIS).

CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ — no attribution is required; it is given here anyway.

| Shipped as | Source asset | Library | Author(s) | Licence | Link | Used for |
|---|---|---|---|---|---|---|
| `terrain/grass` | Grass004 | ambientCG | ambientCG (Lennart Demes) | CC0 1.0 | [ambientcg.com](https://ambientcg.com/view?id=Grass004) | meadow grass |
| `terrain/drygrass` | Grass003 | ambientCG | ambientCG (Lennart Demes) | CC0 1.0 | [ambientcg.com](https://ambientcg.com/view?id=Grass003) | dry and rough grass, hills |
| `terrain/dirt` | Ground067 | ambientCG | ambientCG (Lennart Demes) | CC0 1.0 | [ambientcg.com](https://ambientcg.com/view?id=Ground067) | roads, paths, yards, worn ground |
| `terrain/soil` | Farm Soil | Poly Haven | Amal Kumar | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/farm_soil) | tilled fields |
| `terrain/rock` | Rock Face 03 | Poly Haven | Dario Barresi, Rico Cilliers | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/rock_face_03) | cliffs and steep ground (triplanar) |
| `terrain/forest` | Forest Leaves 02 | Poly Haven | Rob Tuytel | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/forest_leaves_02) | forest floor |
| `terrain/sand` | Coast Sand Rocks 02 | Poly Haven | Rob Tuytel | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/coast_sand_rocks_02) | beaches, river banks, deserts |
| `terrain/snow` | Snow 02 | Poly Haven | Rob Tuytel | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/snow_02) | snow cover |
| `materials/thatch` | Thatch Roof Angled | Poly Haven | Rob Tuytel, Dimitrios Savva | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/thatch_roof_angled) | thatched roofs |
| `materials/daub` | Clay Plaster | Poly Haven | Amal Kumar | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/clay_plaster) | wattle-and-daub and clay-plastered walls |
| `materials/lime` | White Rough Plaster | Poly Haven | Rob Tuytel | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/white_rough_plaster) | limewashed walls |
| `materials/timber` | Rough Wood | Poly Haven | Rob Tuytel | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/rough_wood) | posts, beams, frames, fences |
| `materials/planks` | Weathered Planks | Poly Haven | Dario Barresi, Dimitrios Savva | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/weathered_planks) | doors, shutters, plank walls, sheds |
| `materials/stone` | Rustic Stone Wall | Poly Haven | Dimitrios Savva | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/rustic_stone_wall) | foundations, chimneys, wells, field walls |
| `materials/bark` | Bark Brown 02 | Poly Haven | Rob Tuytel | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/bark_brown_02) | broadleaf trunks and branches |
| `materials/pinebark` | Pine Bark | Poly Haven | Dimitrios Savva | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/pine_bark) | conifer trunks |
| `leaves/broad` | LeafSet024 | ambientCG | ambientCG (Lennart Demes) | CC0 1.0 | [ambientcg.com](https://ambientcg.com/view?id=LeafSet024) | broadleaf foliage cards (summer) |
| `leaves/broad2` | LeafSet004 | ambientCG | ambientCG (Lennart Demes) | CC0 1.0 | [ambientcg.com](https://ambientcg.com/view?id=LeafSet004) | darker broadleaf foliage cards |
| `leaves/beech` | LeafSet014 | ambientCG | ambientCG (Lennart Demes) | CC0 1.0 | [ambientcg.com](https://ambientcg.com/view?id=LeafSet014) | light broadleaf foliage cards (spring) |
| `leaves/autumn` | LeafSet015 | ambientCG | ambientCG (Lennart Demes) | CC0 1.0 | [ambientcg.com](https://ambientcg.com/view?id=LeafSet015) | autumn foliage cards |
| `leaves/conifer` | LeafSet019 | ambientCG | ambientCG (Lennart Demes) | CC0 1.0 | [ambientcg.com](https://ambientcg.com/view?id=LeafSet019) | conifer sprig cards |
| `models/barrel` | Barrel 03 | Poly Haven | Serhii Khromov | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/barrel_03) | barrels by doors and in yards |
| `models/cask` | Wine Barrel 01 | Poly Haven | James Ray Cock | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/wine_barrel_01) | casks at workshops and the market |
| `models/crate` | Wooden Crate 01 | Poly Haven | James Ray Cock | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/wooden_crate_01) | crates at stalls and stores |
| `models/bucket` | Wooden Bucket 01 | Poly Haven | James Ray Cock | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/wooden_bucket_01) | buckets by wells and doors |
| `models/basket` | Wicker Basket 01 | Poly Haven | Kuutti Siitonen | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/wicker_basket_01) | baskets at stalls and in gardens |
| `models/firepit` | Stone Fire Pit | Poly Haven | Sebastian Platen | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/stone_fire_pit) | hearth on the village green |
| `models/axe` | Wooden Axe 03 | Poly Haven | Ulan Cabanilla | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/wooden_axe_03) | axe in the chopping block |
| `models/stump` | Tree Stump 01 | Poly Haven | Rob Tuytel | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/tree_stump_01) | stumps at clearings and chopping blocks |
| `models/rock_a` | Rock 07 | Poly Haven | Jenelle van Heerden | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/rock_07) | field stones, outcrops and (scaled) boulders |
| `models/rock_b` | Rock 09 | Poly Haven | Jenelle van Heerden | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/rock_09) | field stones, outcrops and (scaled) boulders |
| `models/stone` | Stone 01 | Poly Haven | Dario Barresi, Rico Cilliers | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/stone_01) | small stones |
| `models/shrub_a` | Shrub 03 | Poly Haven | Rico Cilliers | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/shrub_03) | shrubs at field edges and woods |
| `models/shrub_b` | Shrub 04 | Poly Haven | Rico Cilliers | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/shrub_04) | shrubs at field edges and woods |
| `models/fern` | Fern 02 | Poly Haven | Rob Tuytel, Rico Cilliers | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/fern_02) | ferns on the forest floor |
| `models/branches` | Dry Branches Medium 01 | Poly Haven | Rico Cilliers | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/dry_branches_medium_01) | kindling and brush piles |
| `hdri/sky_day` | Kloofendal 48d Partly Cloudy (Pure Sky) | Poly Haven | Greg Zaal, Jarod Guest | CC0 1.0 | [polyhaven.com](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | image-based lighting by day |

| What | Where | Licence |
|---|---|---|
| three.js 0.187.0 (WebGL rendering library) | `node_modules/three`, bundled into the build | MIT, © 2010–2025 three.js authors |
| Cinzel and Inter fonts | @fontsource/cinzel 5.3.1 and @fontsource/inter 5.3.2, bundled into the build | SIL Open Font License 1.1 |
| Procedural detail texture, sky and environment light | generated at start-up by GENESIS's own code | part of GENESIS |
| Coats of arms and portraits | drawn as SVG by `src/render/heraldry.ts` and `src/ui/dom.ts` (`portrait`) from each realm's and person's data | part of GENESIS |
| Terrain, water and realm shaders | `src/render/gl/shaders.ts` (injected into three.js's standard materials) | part of GENESIS |
| Village architecture, trees' shapes, people, ground cover placement | `src/render/gl/village.ts`, `mesher.ts`, `treesNear.ts`, `flora.ts`, `life.ts` (geometry built in code; textured with the CC0 materials above) | part of GENESIS |

Development-only tools (not shipped): puppeteer-core (Apache-2.0), drives the installed Microsoft Edge for tests
and screenshots; Vite (MIT); tsx (MIT); TypeScript (Apache-2.0); for the asset pipeline, glTF-Transform
(@gltf-transform/core, functions, extensions: MIT), meshoptimizer (MIT), sharp (Apache-2.0, with libvips LGPL-3.0
as a separately installed binary used only at build time), Pillow (MIT-CMU, Python), and three.js's GLTFLoader,
HDRLoader and meshopt decoder (MIT, bundled with three).
