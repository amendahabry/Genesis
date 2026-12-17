// ─── The terrain and water shaders ──────────────────────────────────────────
// Both build on three.js's physically based standard material (lights, shadows, fog, image-based
// lighting and tone mapping come from it). GENESIS's own code is injected at the points where that
// material reads its colour, roughness and normal:
// - the terrain computes the ground from the simulation's tiles;
// - the water computes its colour, clarity, waves, foam and ice from the depth below and the weather.

import * as THREE from 'three';

/** Shared GLSL: the detail texture and three.js's derivative-based bump mapping. */
const COMMON = /* glsl */`
uniform sampler2D uDetail;
uniform vec2 uMapSize;
uniform float uTime;
uniform vec4 uSeason;   // spring, summer, autumn, winter: each 0..1
uniform float uWarm;    // the world's climate offset (warmer is higher)
varying vec3 vWPos;
varying vec3 vWNormal;

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec4 det(vec2 p) { return texture(uDetail, p); }
// colours below are written as sRGB (as a painter picks them) and converted to the linear light the lighting uses
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }

// bump mapping from a height in world units, by screen-space derivatives (three.js's perturbNormalArb)
vec3 bumpNormal(vec3 n, float h, float faceDir) {
  vec2 dH = vec2(dFdx(h), dFdy(h));
  // the surface's screen-space tangents, in view space (from the world position: every material has it)
  vec3 sx = mat3(viewMatrix) * dFdx(vWPos), sy = mat3(viewMatrix) * dFdy(vWPos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float d = dot(sx, r1) * faceDir;
  vec3 g = sign(d) * (dH.x * r1 + dH.y * r2);
  return normalize(abs(d) * n - g);
}
`;

const VERT_PARS = /* glsl */`
varying vec3 vWPos;
varying vec3 vWNormal;
`;
const VERT_TERRAIN_PARS = VERT_PARS + /* glsl */`
attribute float ao;
varying float vAO;
`;

// ─── terrain ────────────────────────────────────────────────────────────────
const TERRAIN_FRAG_PARS = COMMON + /* glsl */`
uniform sampler2D uTile;     // R biome, G forest, B fields, A roads
uniform sampler2D uClim;     // R moisture, G temperature, B fertility, A the road links (a bitmask, see textures.ts)
uniform sampler2D uRiverDist; // the signed distance to the nearest river's bank (rivers.ts), 4 cells per tile
uniform vec3 uCamPos;
uniform float uPxK;          // pixels per tile at distance 1
uniform vec2 uGrow;          // the 3D trees grow in between these many pixels per tile
uniform float uTrees;        // 1 when 3D trees are drawn
uniform sampler2D uOverlay;  // the map mode's colours (religions, moods, fertility, resources)
uniform float uOverlayMix;
uniform sampler2D uRealm;    // R realm, G+B town, A distance to the sea (exact texels)
uniform sampler2D uPalette;  // realm colours
uniform float uRealmAlpha;   // how strongly realms tint their land (by map mode)
uniform float uBorders;      // 1 to draw realm borders
uniform float uTownLines;    // 1 to draw the lines between towns' lands
uniform float uSelRealm;     // the selected realm's index (others are dimmed), or -1
uniform float uLineW;        // border width in screen pixels
uniform float uDarken;
uniform vec3 uPalA[15];
uniform vec3 uPalB[15];
uniform vec3 uCanopy[15];
varying float vAO;

vec3 gAlbedo; float gRough; float gBump; float gWet;
float gCoast;

ivec4 realmTexel(ivec2 c) { c = clamp(c, ivec2(0), ivec2(uMapSize) - 1); return ivec4(texelFetch(uRealm, c, 0) * 255.0 + 0.5); }

// Realms and towns as smooth regions: at each point the owner with the most (smoothed bilinear) weight among
// the four nearest tiles holds it; its border is where that weight falls to one half. The distance to the
// border in screen pixels (from the weight's screen-space derivative) keeps lines a constant width.
// Also reads the distance to the sea, smoothly, into gCoast.
vec4 realmLayer(vec2 P, vec4 dMid) {
  vec2 g = P + (dMid.rg - 0.5) * 0.16 - 0.5;
  ivec2 i0 = ivec2(floor(g));
  vec2 f = smoothstep(0.0, 1.0, fract(g));
  ivec4 t00 = realmTexel(i0), t10 = realmTexel(i0 + ivec2(1, 0)), t01 = realmTexel(i0 + ivec2(0, 1)), t11 = realmTexel(i0 + ivec2(1, 1));
  float w00 = (1.0 - f.x) * (1.0 - f.y), w10 = f.x * (1.0 - f.y), w01 = (1.0 - f.x) * f.y, w11 = f.x * f.y;
  gCoast = (float(t00.a) * w00 + float(t10.a) * w10 + float(t01.a) * w01 + float(t11.a) * w11) / 8.0;
  int r00 = t00.r, r10 = t10.r, r01 = t01.r, r11 = t11.r;
  float s00 = w00 + (r10 == r00 ? w10 : 0.0) + (r01 == r00 ? w01 : 0.0) + (r11 == r00 ? w11 : 0.0);
  float s10 = w10 + (r00 == r10 ? w00 : 0.0) + (r01 == r10 ? w01 : 0.0) + (r11 == r10 ? w11 : 0.0);
  float s01 = w01 + (r00 == r01 ? w00 : 0.0) + (r10 == r01 ? w10 : 0.0) + (r11 == r01 ? w11 : 0.0);
  float s11 = w11 + (r00 == r11 ? w00 : 0.0) + (r10 == r11 ? w10 : 0.0) + (r01 == r11 ? w01 : 0.0);
  int own = r00; float wo = s00;
  if (s10 > wo) { own = r10; wo = s10; }
  if (s01 > wo) { own = r01; wo = s01; }
  if (s11 > wo) { own = r11; wo = s11; }
  int k00 = t00.g + t00.b * 256, k10 = t10.g + t10.b * 256, k01 = t01.g + t01.b * 256, k11 = t11.g + t11.b * 256;
  float q00 = w00 + (k10 == k00 ? w10 : 0.0) + (k01 == k00 ? w01 : 0.0) + (k11 == k00 ? w11 : 0.0);
  float q10 = w10 + (k00 == k10 ? w00 : 0.0) + (k01 == k10 ? w01 : 0.0) + (k11 == k10 ? w11 : 0.0);
  float q01 = w01 + (k00 == k01 ? w00 : 0.0) + (k10 == k01 ? w10 : 0.0) + (k11 == k01 ? w11 : 0.0);
  float q11 = w11 + (k00 == k11 ? w00 : 0.0) + (k10 == k11 ? w10 : 0.0) + (k01 == k11 ? w01 : 0.0);
  float wt = max(max(q00, q10), max(q01, q11));
  if (own == 0) return vec4(0.0);
  vec3 col = texelFetch(uPalette, ivec2(own, 0), 0).rgb;
  float dim = (uSelRealm >= 0.0 && float(own) != uSelRealm) ? 0.4 : 1.0;
  float px = (wo - 0.5) / max(fwidth(wo), 1e-4);
  float line = (1.0 - smoothstep(uLineW * 0.5, uLineW * 0.5 + 1.0, px)) * uBorders;
  float glow = (1.0 - smoothstep(0.0, uLineW * 6.0, px)) * 0.22 * uBorders;
  float tpx = (wt - 0.5) / max(fwidth(wt), 1e-4);
  float town = (1.0 - smoothstep(0.4, 1.3, tpx)) * uTownLines * (1.0 - line);
  vec3 lineCol = mix(col, vec3(1.0), 0.35);
  float a = uRealmAlpha + glow;
  vec3 c = col;
  c = mix(c, lineCol, line);
  a = max(a, line * 0.95);
  c = mix(c, col * 0.55, town);
  a = max(a, town * 0.45);
  return vec4(c, a * dim);
}

float roadAt(ivec2 c) { c = clamp(c, ivec2(0), ivec2(uMapSize) - 1); return texelFetch(uTile, c, 0).a; }
float segDist(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }

int linksAt(ivec2 c) { c = clamp(c, ivec2(0), ivec2(uMapSize) - 1); return int(texelFetch(uClim, c, 0).a * 255.0 + 0.5); }

// Roads as paths: a road runs between the centres of linked road tiles (each tile links to its busiest road
// neighbours). A point lies in the square of four tile centres around it, and only that square's edges and
// diagonals can pass through it: so four lookups find every road nearby.
// Returns the distance outside the road's edge (negative on it), its traffic, and its half width (tiles).
vec3 roadNet(vec2 P) {
  vec2 g = P - 0.5;
  ivec2 i0 = ivec2(floor(g));
  float r00 = roadAt(i0), r10 = roadAt(i0 + ivec2(1, 0)), r01 = roadAt(i0 + ivec2(0, 1)), r11 = roadAt(i0 + ivec2(1, 1));
  vec2 c00 = vec2(i0) + 0.5, c10 = c00 + vec2(1.0, 0.0), c01 = c00 + vec2(0.0, 1.0), c11 = c00 + vec2(1.0, 1.0);
  int m00 = linksAt(i0), m10 = linksAt(i0 + ivec2(1, 0)), m01 = linksAt(i0 + ivec2(0, 1));
  vec3 best = vec3(9.0, 0.0, 0.05);
  float t, hw, s;
#define ROADSEG(on, A, B, ra, rb) if (on) { t = min(ra, rb); hw = 0.03 + 0.05 * t; s = segDist(P, A, B) - hw; if (s < best.x) best = vec3(s, t, hw); }
  ROADSEG((m00 & 1) != 0, c00, c10, r00, r10)    // east of the top-left tile
  ROADSEG((m01 & 1) != 0, c01, c11, r01, r11)    // east of the bottom-left
  ROADSEG((m00 & 4) != 0, c00, c01, r00, r01)    // south of the top-left
  ROADSEG((m10 & 4) != 0, c10, c11, r10, r11)    // south of the top-right
  ROADSEG((m00 & 16) != 0, c00, c11, r00, r11)   // south-east of the top-left
  ROADSEG((m10 & 32) != 0, c10, c01, r10, r01)   // south-west of the top-right
  return best;
}

int biomeAt(ivec2 c) { c = clamp(c, ivec2(0), ivec2(uMapSize) - 1); return int(texelFetch(uTile, c, 0).r * 255.0 + 0.5); }

// fields: parcels about two tiles across, each turned its own way, split into strips and sown with what the season shows
vec3 fieldColour(vec2 P, float cult, vec4 dBig, out float furrowBump) {
  vec2 Pw = P + (dBig.rg - 0.5) * 1.2;           // parcel edges wander a little
  vec2 cell = floor(Pw * 0.5);
  vec2 inP = fract(Pw * 0.5);                      // where in the parcel (0..1)
  float h0 = hash12(cell + 17.0);
  float a = floor(h0 * 4.0) * 0.785 + (hash12(cell + 5.0) - 0.5) * 0.5;
  mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 q = R * (inP - 0.5) * 2.0;                  // parcel space, turned
  float strips = 2.0 + floor(hash12(cell + 9.0) * 3.0);
  float sid = floor((q.y + 1.5) * strips * 0.5);
  float h = hash12(cell * 3.1 + sid + 1.0);
  vec3 soil = srgb(vec3(0.42, 0.31, 0.20)), green = srgb(vec3(0.36, 0.52, 0.18)), gold = srgb(vec3(0.80, 0.66, 0.30)), stubble = srgb(vec3(0.66, 0.56, 0.34)), pale = srgb(vec3(0.58, 0.64, 0.28));
  vec3 sown = h < 0.33 ? gold : h < 0.66 ? pale : green;
  vec3 c = soil * uSeason.w;
  c += mix(soil, green, 0.55 + 0.3 * h) * uSeason.x;
  c += sown * uSeason.y;
  c += mix(stubble, soil, step(0.55, h)) * uSeason.z;
  c /= max(0.001, uSeason.x + uSeason.y + uSeason.z + uSeason.w);
  if (h > 0.88) c = mix(c, srgb(vec3(0.50, 0.58, 0.30)), 0.7); // fallow, grassed over
  // furrows along each strip, fading out before they would shimmer
  float fq = q.x * (14.0 + h * 8.0);
  float aa = 1.0 - smoothstep(0.12, 0.35, fwidth(fq));
  float furrow = (0.5 + 0.5 * sin(fq * 6.2831)) * aa;
  furrowBump = furrow * 0.01;
  c *= 1.0 - 0.12 * furrow;
  // hedgerows on some parcel edges
  float e = min(min(inP.x, 1.0 - inP.x), min(inP.y, 1.0 - inP.y));
  float fw = fwidth(Pw.x * 0.5);
  float hedge = (1.0 - smoothstep(0.015, 0.03 + fw * 1.5, e)) * step(0.4, hash12(cell + 3.0));
  c = mix(c, srgb(vec3(0.20, 0.30, 0.12)), hedge * 0.85 * (1.0 - smoothstep(0.1, 0.3, fw)));
  furrowBump += hedge * 0.03;
  return c;
}

void terrainMaterial(float faceDir) {
  vec2 P = vWPos.xz;
  float elev = vWPos.y;
  vec4 dBig = det(P * 0.045);
  vec4 dMid = det(P * 0.23);
  vec4 dFine = det(P * 1.1);
  vec4 dMicro = det(P * 4.7);
  // biomes meet along irregular, natural lines: the lookup is warped by noise
#ifdef NO_WARP
  vec2 warp = vec2(0.0);
#else
  vec2 warp = (vec2(dBig.r, det(P * 0.045 + 0.37).r) - 0.5) * 1.3 + (dMid.rg - 0.5) * 0.35;
#endif
  vec2 Q = P + warp;
  vec2 g = Q - 0.5;
  ivec2 i0 = ivec2(floor(g));
  vec2 f = fract(g);
  f = smoothstep(0.0, 1.0, f);
  int b00 = biomeAt(i0), b10 = biomeAt(i0 + ivec2(1, 0)), b01 = biomeAt(i0 + ivec2(0, 1)), b11 = biomeAt(i0 + ivec2(1, 1));
  float w00 = (1.0 - f.x) * (1.0 - f.y), w10 = f.x * (1.0 - f.y), w01 = (1.0 - f.x) * f.y, w11 = f.x * f.y;
  float v = clamp(dMid.r * 0.75 + dFine.b * 0.35 - 0.05, 0.0, 1.0);
  vec3 ground = (mix(uPalB[b00], uPalA[b00], v) * w00 + mix(uPalB[b10], uPalA[b10], v) * w10 + mix(uPalB[b01], uPalA[b01], v) * w01 + mix(uPalB[b11], uPalA[b11], v) * w11);
  vec3 canopyC = uCanopy[b00] * w00 + uCanopy[b10] * w10 + uCanopy[b01] * w01 + uCanopy[b11] * w11;
  float wGlacier = float(b00 == 11) * w00 + float(b10 == 11) * w10 + float(b01 == 11) * w01 + float(b11 == 11) * w11;
  float wDesert = float(b00 == 4) * w00 + float(b10 == 4) * w10 + float(b01 == 4) * w01 + float(b11 == 4) * w11;
  float wSwamp = float(b00 == 14) * w00 + float(b10 == 14) * w10 + float(b01 == 14) * w01 + float(b11 == 14) * w11;
  float wTaiga = float(b00 == 9) * w00 + float(b10 == 9) * w10 + float(b01 == 9) * w01 + float(b11 == 9) * w11;
  float wBeach = float(b00 == 3) * w00 + float(b10 == 3) * w10 + float(b01 == 3) * w01 + float(b11 == 3) * w11;
  // large, soft patches of light and shade across the land
  ground *= 0.9 + 0.2 * dBig.b;
  ground *= 0.94 + 0.12 * dMicro.b;

  vec2 uv = Q / uMapSize;
  vec4 td = texture(uTile, uv);
  vec4 cd = texture(uClim, (P + warp * 0.25) / uMapSize);
  float temp = cd.g - uWarm * 0.35;
  float slope = 1.0 - clamp(vWNormal.y, 0.0, 1.0);
  float bump = (dFine.r - 0.5) * 0.03 + (dMicro.r - 0.5) * 0.008;
  float rough = 0.92;
  float wet = 0.0;

  // desert: dunes in long crests
  if (wDesert > 0.01) {
    float dune = sin(dot(P, vec2(0.62, 0.78)) * 2.4 + dBig.r * 9.0 + dMid.a * 3.0);
    ground = mix(ground, ground * (0.9 + 0.12 * dune), wDesert);
    bump += wDesert * dune * 0.12;
    float ripple = sin(dot(P, vec2(0.8, 0.6)) * 26.0 + dMid.r * 12.0) * (1.0 - smoothstep(0.2, 0.5, fwidth(P.x * 26.0)));
    bump += wDesert * ripple * 0.006;
  }
  // fields
  float cult = td.b;
#ifdef NO_FIELDS
  float fieldW = 0.0;
#else
  float fieldW = smoothstep(0.2, 0.38, cult) * smoothstep(0.08, 0.2, elev);
#endif
  if (fieldW > 0.01) {
    float fb;
    vec3 fc = fieldColour(P, cult, dBig, fb);
    ground = mix(ground, fc, fieldW);
    bump += fb * fieldW;
  }
  // forest canopy: crowns in clumps, denser where the forest is thicker
  float wood = td.g * (1.0 - fieldW * 0.85);
  float crowns = max(1.0 - det(P * 0.13).g, (1.0 - det(P * 0.29 + 0.5).g) * 0.85);  // crowns about half a tile and a quarter across
  float cover = smoothstep(0.06, 0.6, wood);
  float canopy = smoothstep(1.05 - cover, 1.2 - cover * 0.9, crowns + dMicro.b * 0.25) * step(0.02, cover);
#ifdef NO_CANOPY
  canopy = 0.0;
#endif
  // where the 3D trees stand, the painted crowns give way to the forest floor under them
  float g3 = uTrees * smoothstep(uGrow.x, uGrow.y, uPxK / max(0.01, length(uCamPos - vWPos)));
  ground = mix(ground, ground * srgb(vec3(0.62, 0.62, 0.5)), cover * g3 * 0.75);
  canopy *= 1.0 - g3;
  if (canopy > 0.001) {
    vec3 cc = canopyC * (0.72 + 0.45 * crowns) * (0.9 + 0.2 * dMid.b);
    // autumn turns the broadleaf crowns, tree by tree; winter leaves them bare
    float broadleaf = 1.0 - wTaiga;
    float turn = uSeason.z * broadleaf * smoothstep(0.25, 0.4, temp) * (1.0 - smoothstep(0.78, 0.9, temp));
    vec3 autumn = mix(srgb(vec3(0.62, 0.30, 0.08)), srgb(vec3(0.72, 0.52, 0.10)), hash12(floor(P * 3.0)));
    cc = mix(cc, autumn * (0.7 + 0.4 * crowns), turn * step(0.35, hash12(floor(P * 3.0) + 9.0)));
    float bare = uSeason.w * broadleaf * smoothstep(0.62, 0.45, temp);
    cc = mix(cc, srgb(vec3(0.28, 0.24, 0.20)) * (0.8 + 0.3 * crowns), bare * 0.75);
    ground = mix(ground, cc, canopy);
    bump += canopy * (crowns * 0.14 + dMicro.r * 0.03);
    rough = mix(rough, 0.85, canopy);
  }
  // swamp: dark pools among the reeds
  if (wSwamp > 0.01) {
    float pool = smoothstep(0.52, 0.6, dMid.r + dFine.r * 0.25) * wSwamp;
    ground = mix(ground, srgb(vec3(0.06, 0.09, 0.07)), pool);
    rough = mix(rough, 0.12, pool); wet = max(wet, pool);
  }
  // rock where the land is steep, with strata
  float rockW = smoothstep(0.32, 0.6, slope + (dMid.r - 0.5) * 0.25);
#ifdef NO_ROCK
  rockW = 0.0;
#endif
  if (rockW > 0.01) {
    float strata = det(vec2(P.x * 0.03 + P.y * 0.02, elev * 0.42)).a;
    vec3 rock = mix(srgb(vec3(0.27, 0.25, 0.23)), srgb(vec3(0.50, 0.47, 0.43)), strata * 0.7 + dFine.r * 0.3);
    ground = mix(ground, rock, rockW);
    bump += rockW * (strata * 0.12 + dFine.a * 0.08);
  }
#ifdef NO_REALM
  vec4 realm = vec4(0.0); gCoast = 9.0;
#else
  vec4 realm = realmLayer(P, dMid);
#endif
  // beaches along the sea (by the real distance to it), wet sand at the waterline
  float shore = (1.0 - smoothstep(0.55, 1.25 + wBeach * 1.3 + dMid.r * 0.6, gCoast)) * (1.0 - smoothstep(0.3, 0.9, elev));
  vec3 sand = mix(srgb(vec3(0.74, 0.64, 0.45)), srgb(vec3(0.85, 0.77, 0.58)), dFine.r);
  ground = mix(ground, sand, shore * (0.35 + 0.65 * max(wBeach, 1.0 - cover)) * (1.0 - fieldW));
  float waterline = 1.0 - smoothstep(0.0, 0.1, elev);
  ground = mix(ground, ground * 0.62, waterline); wet = max(wet, waterline);
  // under the water: the sea bed, from sand to darkness
  if (elev < 0.0) {
    float d = -elev;
    ground = mix(mix(sand * 0.7, uPalA[1], smoothstep(0.0, 0.35, d)), uPalA[0], smoothstep(0.5, 2.0, d));
    ground *= 0.92 + 0.16 * dMid.r;
    bump = (dMid.r - 0.5) * 0.05;
  }
  // ground worn bare where many people pass
  float worn = smoothstep(0.45, 0.9, td.a + (dFine.r - 0.5) * 0.3) * step(0.0, elev);
  vec3 roadC = mix(srgb(vec3(0.56, 0.47, 0.34)), srgb(vec3(0.66, 0.57, 0.42)), dMicro.b * 0.6 + dFine.g * 0.4);
  ground = mix(ground, mix(ground, roadC, 0.6), worn * 0.35);
  // roads: paths of packed earth between road tiles, wandering a little, with wheel ruts close up
  vec3 rn = roadNet(P + (dMid.gb - 0.5) * 0.14);
  float aaR = max(fwidth(rn.x), 1e-4);
  float road = (1.0 - smoothstep(-aaR, aaR, rn.x)) * step(0.0, elev);
  // a road thinner than a pixel fades rather than shimmering
  road *= smoothstep(0.3, 1.2, rn.z * 2.0 / aaR * 0.5);
  if (road > 0.001) {
    float dc = rn.x + rn.z;                       // distance from the road's centre line
    float near = 1.0 - smoothstep(0.02, 0.08, aaR); // ruts only where a road is many pixels wide
    float rut = (1.0 - smoothstep(0.0, rn.z * 0.16, abs(dc - rn.z * 0.5))) * near;
    vec3 rc = roadC * (1.0 - 0.22 * rut) * (0.92 + 0.12 * smoothstep(0.0, rn.z, dc));
    ground = mix(ground, rc, road);
    bump = mix(bump, (dMicro.r - 0.5) * 0.006 - rut * 0.01, road);
    rough = mix(rough, 0.95, road);
  }
  // river banks: damp, dark earth and lusher growth beside the water; the bed under it
  float rs = (texture(uRiverDist, P / uMapSize).r * 255.0 - 128.0) / 64.0;
  if (rs < 1.2) {
    float bed = 1.0 - smoothstep(-0.05, 0.08, rs);
    float damp = 1.0 - smoothstep(0.0, 0.35 + dFine.r * 0.2, rs);
    ground = mix(ground, ground * vec3(0.78, 0.84, 0.74), (1.0 - smoothstep(0.2, 1.2, rs)) * 0.35); // lusher, darker
    ground = mix(ground, ground * 0.62, damp * 0.8);
    ground = mix(ground, mix(srgb(vec3(0.30, 0.27, 0.22)), srgb(vec3(0.45, 0.42, 0.36)), dFine.g), bed); // pebbles
    wet = max(wet, damp);
    rough = mix(rough, 0.35, damp);
    bump = mix(bump, (dMicro.g - 0.5) * 0.02, bed);
  }
  // snow: on the peaks and glaciers all year, on cold lowlands in winter
  float peak = smoothstep(4.0, 5.3, elev + (0.45 - temp) * 3.2 + (dMid.r - 0.5) * 0.9);
  float winterSnow = uSeason.w * smoothstep(0.0, 0.18, 0.52 - temp + (dFine.r - 0.5) * 0.08);
  // the glacier's edge: the tiles' blend thresholded through noise, so the ice ends in a ragged natural line rather than the tile grid's steps
  float glacier = smoothstep(0.32, 0.68, wGlacier + (dMid.b - 0.5) * 0.75 + (dFine.g - 0.5) * 0.3) * smoothstep(0.0, 0.2, wGlacier);
  float snow = max(max(peak, glacier * 0.95), winterSnow * 0.92) * (1.0 - smoothstep(0.34, 0.62, slope + (dFine.r - 0.5) * 0.2) * 0.85) * step(0.0, elev);
  snow *= smoothstep(0.0, 0.3, snow + dMicro.b * 0.25 - 0.12);
  vec3 snowC = mix(srgb(vec3(0.70, 0.75, 0.82)), srgb(vec3(0.84, 0.87, 0.91)), dFine.r * 0.6 + dMid.b * 0.4);
  ground = mix(ground, snowC, snow);
  rough = mix(rough, 0.6, snow);
  bump = mix(bump, bump * 0.4, snow);
  // realms and the map mode's colours lie over the land (on land only: the sea has its own shader)
  float onLand = step(0.0, elev);
  ground = mix(ground, realm.rgb, realm.a * onLand);
  vec4 ov = texture(uOverlay, P / uMapSize);
  ground = mix(ground, ov.rgb, ov.a * uOverlayMix);
  ground *= 1.0 - uDarken;
  gAlbedo = ground;
  gRough = mix(rough, 0.25, wet * 0.6);
  gBump = bump;
  gWet = wet;
}
`;

/** Terrain layers that can be left out (lower quality presets, and profiling). */
export const TERRAIN_FLAGS = { noRealm: false, noFields: false, noCanopy: false, noWarp: false, noBump: false, noRock: false };

function patchTerrain(mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial, uniforms: Record<string, THREE.IUniform>) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const defs = Object.entries(TERRAIN_FLAGS).filter(([, v]) => v).map(([k]) => `#define ${k.replace(/[A-Z]/g, (c) => '_' + c).toUpperCase()}\n`).join('');
    sh.fragmentShader = defs + sh.fragmentShader;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_TERRAIN_PARS)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vWNormal = normalize(mat3(modelMatrix) * objectNormal);\n  vAO = ao;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_FRAG_PARS)
      .replace('#include <map_fragment>', 'terrainMaterial(gl_FrontFacing ? 1.0 : -1.0);\n  diffuseColor.rgb = gAlbedo;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', '#ifndef NO_BUMP\n normal = bumpNormal(normal, gBump, faceDirection);\n#endif')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vAO; reflectedLight.indirectSpecular *= vAO; reflectedLight.directDiffuse *= mix(1.0, vAO, 0.35);');
  };
  mat.customProgramCacheKey = () => 'genesis-terrain-4' + JSON.stringify(TERRAIN_FLAGS);
}

// ─── water ──────────────────────────────────────────────────────────────────
const WATER_FRAG_PARS = COMMON + /* glsl */`
uniform sampler2D uElev;   // the ground's elevation (tiles), to know how deep the water is
uniform sampler2D uClim;   // temperature, for ice
uniform sampler2D uRain;   // the simulation's rain field, for storms
uniform vec2 uRainSize;

vec3 gWater; float gAlpha; float gWRough; float gWBump;

float dFineW(vec2 P) { return det(P * 0.21).g; }

void waterMaterial() {
  vec2 P = vWPos.xz;
  vec2 uv = P / uMapSize;
  float outside = max(max(-uv.x, uv.x - 1.0), max(-uv.y, uv.y - 1.0)) * max(uMapSize.x, uMapSize.y);
  float ground = texture(uElev, clamp(uv, vec2(0.0), vec2(1.0))).r;
  if (ground > vWPos.y + 0.02 && outside <= 0.0) discard; // dry land (a highland lake's surface stands above the sea)
  // the depth below this surface: the sea's at 0, a highland lake's at its own level
  float depth = max(vWPos.y - ground, 0.0) + max(outside, 0.0) * 0.08;
  float storm = smoothstep(1.2, 1.5, texture(uRain, P / uRainSize).r * 2.0); // the texture holds rain / 2
  float temp = texture(uClim, uv).g - uWarm * 0.3;
  // colour by depth: clear turquoise shallows, deep blue sea
  vec3 shallow = srgb(vec3(0.16, 0.46, 0.46)), mid = srgb(vec3(0.05, 0.25, 0.36)), deep = srgb(vec3(0.012, 0.07, 0.14));
  vec3 c = mix(shallow, mid, smoothstep(0.0, 0.7, depth));
  c = mix(c, deep, smoothstep(0.7, 2.6, depth));
  c = mix(c, c * srgb(vec3(0.7, 0.75, 0.8)), storm * 0.6);
  // deep water is opaque, so the sea looks the same over the map's sea bed and beyond the map's edge
  float alpha = mix(0.3, 1.0, smoothstep(0.0, 0.9, depth));
  // the last tiles before the map's edge turn opaque: beyond it there is no sea bed to see through to
  alpha = max(alpha, smoothstep(-5.0, 0.0, outside));
  // waves: two swells and a ripple, scrolling with the wind; rougher in a storm
  float t = uTime;
  float sw1 = det(P * 0.11 + t * vec2(0.012, 0.007)).r;
  float sw2 = det(P * 0.29 - t * vec2(0.010, 0.016)).r;
  float rip = det(P * 1.3 + t * vec2(0.03, -0.02)).r;
  float rip2 = det(P * 3.1 - t * vec2(0.05, 0.04)).b;
  float amp = 0.10 + storm * 0.25;
  float h = (sw1 * 0.55 + sw2 * 0.3) * amp + (rip * 0.6 + rip2 * 0.4) * (0.02 + storm * 0.03);
  // foam: bands that run up the shore, and whitecaps in a storm
  float shore = 1.0 - smoothstep(0.0, 0.32, depth);
  float bands = 0.5 + 0.5 * sin(depth * 26.0 - t * 1.6 + det(P * 0.5).r * 6.0);
  float foam = shore * smoothstep(0.45, 0.85, bands * 0.6 + det(P * 1.6 + t * 0.03).g * 0.7) * smoothstep(0.0, 0.05, depth);
  foam = max(foam, (1.0 - smoothstep(0.0, 0.06, depth)) * 0.8);
  foam = max(foam, storm * smoothstep(0.72, 0.82, sw2 * 0.6 + rip * 0.5));
  c = mix(c, srgb(vec3(0.86, 0.90, 0.92)), foam);
  alpha = max(alpha, foam * 0.95);
  // ice: cold water freezes in deep winter
  // the ice front wanders (the cold follows latitude; the sea beyond the map's edge is as cold as the edge)
  float iceT = 0.16 - temp + (det(P * 0.035 + 0.2).r - 0.5) * 0.1 + (dFineW(P) - 0.5) * 0.03;
  float ice = uSeason.w * smoothstep(0.0, 0.1, iceT) * smoothstep(0.0, 0.4, depth + 0.3);
  ice *= smoothstep(0.3, 0.5, ice + det(P * 0.7).r * 0.4);
  vec3 iceC = mix(srgb(vec3(0.72, 0.80, 0.86)), srgb(vec3(0.90, 0.94, 0.97)), det(P * 2.0).r);
  c = mix(c, iceC, ice);
  alpha = mix(alpha, 1.0, ice);
  gWater = c;
  gAlpha = alpha;
  gWRough = mix(mix(0.05, 0.14, storm), 0.45, ice) + foam * 0.5;
  gWBump = mix(h, (det(P * 1.5).r - 0.5) * 0.01, ice);
}
`;

// ─── rivers ─────────────────────────────────────────────────────────────────
const RIVER_FRAG_PARS = COMMON + /* glsl */`
uniform sampler2D uClim;
varying vec2 vRUV;     // along the river (tiles), across it (0..1)
varying float vSteep;  // how fast its level falls: cascades and falls
varying float vFade;
vec3 gWater; float gAlpha; float gWRough; float gWBump;

void riverMaterial() {
  vec2 P = vWPos.xz;
  float across = vRUV.y;
  float mid = 1.0 - abs(across - 0.5) * 2.0;           // 0 at the edges, 1 in the middle
  float casc = smoothstep(0.25, 0.8, vSteep);
  float fall = smoothstep(1.0, 1.8, vSteep);
  float speed = 0.3 + min(vSteep, 2.0) * 1.4;
  vec2 f = vec2(vRUV.x - uTime * speed, across * 0.6);
  float r1 = det(f * vec2(0.8, 1.0) + vec2(0.0, 0.31)).r;
  float r2 = det(f * vec2(2.2, 1.8) + 0.53).b;
  float h = (r1 * 0.6 + r2 * 0.4) * (0.025 + casc * 0.06);
  vec3 c = mix(srgb(vec3(0.24, 0.45, 0.42)), srgb(vec3(0.08, 0.25, 0.31)), smoothstep(0.15, 0.85, mid));
  // white water: streaks down a cascade, all foam over a fall, a little at the banks
  // foam in streaks drawn out along the flow (a coarse sample: fine noise would only speckle)
  vec2 st = vec2(across * 1.3, vRUV.x * 0.22 - uTime * speed * 0.3);
  float streak = det(st + 0.17).g * 0.7 + det(st * vec2(2.1, 1.0) + 0.41).r * 0.3;
  float foam = casc * smoothstep(0.42, 0.7, streak + casc * 0.18);
  foam = max(foam, fall * smoothstep(0.25, 0.55, streak)); // a fall is mostly white, in streaks
  foam = max(foam, (1.0 - smoothstep(0.0, 0.35, mid)) * 0.3 * smoothstep(0.55, 0.8, r2));
  c = mix(c, srgb(vec3(0.88, 0.92, 0.94)), foam);
  // still water freezes in deep winter where it is cold; falls keep running
  float temp = texture(uClim, P / uMapSize).g - uWarm * 0.3;
  float ice = uSeason.w * smoothstep(0.0, 0.08, 0.2 - temp) * (1.0 - casc);
  c = mix(c, mix(srgb(vec3(0.74, 0.82, 0.88)), srgb(vec3(0.88, 0.92, 0.95)), r1), ice);
  float alpha = smoothstep(0.0, 0.3, mid) * mix(0.8, 0.95, mid);
  alpha = max(alpha, foam * smoothstep(0.0, 0.25, mid));
  alpha = mix(alpha, smoothstep(0.0, 0.25, mid), ice);
  gWater = c;
  gAlpha = alpha * vFade;
  gWRough = mix(0.08, 0.45, max(foam, ice));
  gWBump = mix(h, 0.0, ice);
}
`;

function patchRiver(mat: THREE.MeshStandardMaterial, uniforms: Record<string, THREE.IUniform>) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS + 'attribute vec2 aRUV; attribute float aSteep; attribute float aFade; varying vec2 vRUV; varying float vSteep; varying float vFade;\n')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vWNormal = vec3(0.0, 1.0, 0.0);\n  vRUV = aRUV; vSteep = aSteep; vFade = aFade;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + RIVER_FRAG_PARS)
      .replace('#include <map_fragment>', 'riverMaterial();\n  diffuseColor.rgb = gWater;\n  diffuseColor.a *= gAlpha;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gWRough;')
      .replace('#include <normal_fragment_maps>', 'normal = bumpNormal(normal, gWBump, faceDirection);');
  };
  mat.customProgramCacheKey = () => 'genesis-river-1';
}

/** The rivers' water: flowing, foaming down cascades and falls, frozen in a cold winter. */
export function riverMaterial(uniforms: Record<string, THREE.IUniform>) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.9 });
  patchRiver(m, uniforms);
  return m;
}

function patchWater(mat: THREE.MeshStandardMaterial, uniforms: Record<string, THREE.IUniform>) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vWNormal = vec3(0.0, 1.0, 0.0);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + WATER_FRAG_PARS)
      .replace('#include <map_fragment>', 'waterMaterial();\n  diffuseColor.rgb = gWater;\n  diffuseColor.a *= gAlpha;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gWRough;')
      .replace('#include <normal_fragment_maps>', 'normal = bumpNormal(normal, gWBump, faceDirection);');
  };
  mat.customProgramCacheKey = () => 'genesis-water-2';
}

/**
 * The terrain's material. Diffuse (Lambert) lighting by default: the ground is matte, and on modest GPUs the
 * physically based lighting's specular costs more than it shows. `pbr` uses the physically based material
 * (sky reflections on wet ground and rivers) for the highest presets.
 */
export function terrainMaterial(uniforms: Record<string, THREE.IUniform>, pbr = false) {
  const m = pbr ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, envMapIntensity: 0.55 }) : new THREE.MeshLambertMaterial({ color: 0xffffff });
  patchTerrain(m, uniforms);
  return m;
}

export function waterMaterial(uniforms: Record<string, THREE.IUniform>) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 1.0 });
  patchWater(m, uniforms);
  return m;
}
