// ─── Sky: the time of day, clouds, rain, snow and storms ────────────────────
// Light: the picture keeps its own clock, since one step of the simulation is a
// whole day. The sun rises in the east, passes through the north (so the land is
// lit from the top of the map, as maps are) and sets in the west; dawn and dusk
// are warm, the night is moonlit and blue. Lit windows glow where people live.
//
// Weather comes from the simulation's rain field, the same one its farms grow under:
// - clouds where the rain field is high, darker in storms; seen from far, faded
//   out as the camera comes down below them;
// - their shadows on everything (a patch every lit material takes, below);
// - rain, or snow where it is cold, around the camera where the field says it
//   rains there, heavier in a storm;
// - lightning only in a storm, and mist at dawn and in the rain.
// The clouds' drift and the falling of drops are decoration; where they are is not.

import * as THREE from 'three';

const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mixN = (a: number, b: number, t: number) => a + (b - a) * t;

/** How high the clouds float (tiles). */
export const CLOUD_H = 4.2;

/** GLSL: the cloud cover at a point of the map (0 clear to about 0.85 overcast), from the rain field. */
const COVER = /* glsl */`
uniform sampler2D uSkyRain;
uniform sampler2D uSkyNoise;
uniform vec2 uSkyRainSize;
uniform float uSkyTime;
uniform vec2 uSkyWind;
float skyCover(vec2 P) {
  vec2 q = P * 0.035 + uSkyWind * uSkyTime * 0.004;
  // the rain field is coarse (a cell every two or three tiles): read it through a warp, so clouds are not square
  vec2 warp = (texture(uSkyNoise, q * 0.7 + 0.5).gb - 0.5) * 7.0;
  float rain = texture(uSkyRain, (P + warp) / uSkyRainSize).r * 2.0;
  float puff = texture(uSkyNoise, q).r * 0.65 + texture(uSkyNoise, q * 2.7 + 0.31).g * 0.35;
  return clamp((rain - 1.08) * 1.6 + (puff - 0.5) * 1.1 + 0.12, 0.0, 0.85);
}
`;

/** The uniforms the sky shares with every material it patches. */
export interface SkyUniforms { [k: string]: THREE.IUniform }

/**
 * Patches a lit material's shaders so the clouds' shadows fall on it: the sunlight it takes is dimmed by the cover
 * of the cloud between it and the sun.
 */
export function patchCloudShadows(sh: THREE.WebGLProgramParametersWithUniforms, u: SkyUniforms) {
  Object.assign(sh.uniforms, u);
  if (!sh.vertexShader.includes('#include <project_vertex>') || !sh.fragmentShader.includes('#include <lights_fragment_end>')) return;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nuniform vec2 uSkyShift;\nuniform float uSkyH;\nvarying vec2 vSkyP;')
    .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 cwp = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
    cwp = instanceMatrix * cwp;
    #endif
    cwp = modelMatrix * cwp;
    // the point of the cloud layer on the way to the sun
    vSkyP = cwp.xz + uSkyShift * max(0.0, uSkyH - cwp.y);
  }`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + COVER + 'uniform float uSkyShadow;\nuniform float uSpecMax;\nvarying vec2 vSkyP;')
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  {
    float cs = 1.0 - uSkyShadow * skyCover(vSkyP);
    reflectedLight.directDiffuse *= cs;
    reflectedLight.directSpecular *= cs;
    // the moon's and a low sun's glints on the water stay glints (unbounded, the bloom would blow them into stars)
    reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(uSpecMax));
  }`);
}

export interface Light {
  /** 0 at night to 1 in full day. */
  day: number;
  /** 0 by day to 1 at night: lit windows. */
  night: number;
  /** Warmth of a low sun (dawn and dusk). */
  dusk: number;
}

export class Sky {
  group = new THREE.Group();
  moon = new THREE.DirectionalLight(0x8ea4d8, 0);
  uniforms: SkyUniforms;
  sunDir = new THREE.Vector3(-0.62, 0.62, -0.48).normalize();
  light: Light = { day: 1, night: 0, dusk: 0 };
  private clouds: THREE.Mesh;
  private cloudMat: THREE.ShaderMaterial;
  private precip: THREE.InstancedMesh;
  private precipMat: THREE.ShaderMaterial;
  private flashUntil = 0;
  private nextFlash = 0;
  /** How much it rains (or snows) around the camera now, 0 to 1, and whether it is snow. */
  weather = { amount: 0, snow: false, storm: 0, flash: 0 };

  private noise: THREE.DataTexture;

  constructor(mapW: number, mapH: number, rainTex: THREE.Texture, rainSize: THREE.Vector2, time: THREE.IUniform) {
    const noise = this.noise = cloudNoise(128);
    this.uniforms = {
      uSkyRain: { value: rainTex }, uSkyNoise: { value: noise }, uSkyRainSize: { value: rainSize }, uSkyTime: time,
      uSkyWind: { value: new THREE.Vector2(0.8, 0.6) }, uSkyShift: { value: new THREE.Vector2() }, uSkyH: { value: CLOUD_H },
      uSkyShadow: { value: 0.4 }, uSpecMax: { value: 100 },
    };
    // the cloud layer: a sheet over the map and beyond its edge
    const M = 40;
    const g = new THREE.PlaneGeometry(mapW + M * 2, mapH + M * 2, 1, 1).rotateX(-Math.PI / 2).translate(mapW / 2, CLOUD_H, mapH / 2);
    this.cloudMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { ...this.uniforms, uOpacity: { value: 0.5 }, uLit: { value: new THREE.Color(1, 1, 1) }, uDark: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vP = wp.xz; gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: COVER + `
uniform float uOpacity; uniform vec3 uLit; uniform float uDark;
varying vec2 vP;
void main() {
  float c = skyCover(vP);
  float rain = texture(uSkyRain, vP / uSkyRainSize).r * 2.0;
  float storm = smoothstep(1.2, 1.5, rain);
  vec3 col = uLit * mix(1.0, 0.45, storm) * (0.85 + 0.15 * texture(uSkyNoise, vP * 0.11).b);
  gl_FragColor = vec4(col, c * uOpacity);
  #include <colorspace_fragment>
}`,
    });
    this.clouds = new THREE.Mesh(g, this.cloudMat);
    this.clouds.renderOrder = 5;
    this.clouds.frustumCulled = false;
    this.group.add(this.clouds);
    // rain and snow: streaks or flakes in a box around the camera, sized in screen pixels
    const cap = 8000;
    const drop = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    drop.translate(0, -0.5, 0); // centred: a flake turns about its middle (a streak is drawn about its middle too)
    const seed = new Float32Array(cap * 4);
    for (let k = 0; k < cap; k++) { // a fixed scatter (golden-ratio sequences: no visible pattern, no randomness)
      seed[k * 4] = (k * 0.6180339887) % 1; seed[k * 4 + 1] = (k * 0.7548776662) % 1;
      seed[k * 4 + 2] = (k * 0.5698402910) % 1; seed[k * 4 + 3] = (k * 0.3819660113) % 1;
    }
    drop.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    this.precipMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uSkyTime: time, uCenter: { value: new THREE.Vector3() }, uBox: { value: 20 }, uPx: { value: 0.05 }, uSnow: { value: 0 }, uWind: { value: new THREE.Vector2(0.8, 0.6) }, uCamPos: { value: new THREE.Vector3() }, uBright: { value: 1 }, uMetre: { value: 1 / 36 } },
      vertexShader: `
attribute vec4 aSeed;
uniform float uSkyTime; uniform vec3 uCenter; uniform float uBox; uniform float uPx; uniform float uSnow; uniform vec2 uWind; uniform vec3 uCamPos; uniform float uMetre;
varying float vA; varying vec2 vUv;
void main() {
  // each drop's place, fixed on the map and repeating every box width, so drops stay put as the camera moves
  vec2 base = aSeed.xy * uBox;
  vec2 p = uCenter.xz - uBox * 0.5 + mod(base - (uCenter.xz - uBox * 0.5), uBox);
  float fallH = uBox * 0.45;
  // a raindrop falls through the box in about 0.7 s, a snowflake in about 5 s
  float fallTime = mix(0.7, 5.0, uSnow) * (0.8 + 0.4 * aSeed.z);
  float t = fract(uSkyTime / fallTime + aSeed.w);
  float y = uCenter.y + fallH * (1.0 - t);
  vec2 drift = uWind * (mix(0.35, 0.8, uSnow) * fallH * (1.0 - t)) + uSnow * vec2(sin(uSkyTime * 1.3 + aSeed.z * 30.0), cos(uSkyTime * 1.1 + aSeed.w * 30.0)) * max(uPx * 6.0, 0.4 * uMetre);
  vec3 wp = vec3(p.x + drift.x, y, p.y + drift.y);
  // its size where it is: a pixel at its distance (so it never thins to nothing) or its true size, if larger
  float pxHere = uPx * distance(uCamPos, wp) / max(1e-4, distance(uCamPos, uCenter));
  // a streak (rain: a drop blurred along its fall, about 0.7 m) or a soft flake (snow, about 1.5 cm, blurred)
  vec3 toCam = normalize(uCamPos - wp);
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
  float r = 0.7 + 0.6 * aSeed.z;
  float len = mix(max(10.0 * pxHere, 0.7 * uMetre * r), max(2.2 * pxHere, 0.022 * uMetre * r), uSnow);
  float wid = mix(max(1.3 * pxHere, 0.004 * uMetre), max(2.2 * pxHere, 0.022 * uMetre * r), uSnow);
  vec3 up = mix(vec3(0.0, 1.0, 0.0), normalize(cross(toCam, side)), uSnow);
  vec3 pos = wp + side * (position.x * wid) + up * (position.y * len) - vec3(uWind.x, 0.0, uWind.y) * position.y * len * (1.0 - uSnow) * 0.4;
  vUv = uv;
  // a streak thinner than a pixel is drawn a pixel wide and fainter, so the rain's weight stays true
  vA = smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.85, t) * mix(min(1.0, 0.004 * uMetre / (1.3 * pxHere)) * 0.7 + 0.3, 1.0, uSnow);
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}`,
      fragmentShader: `uniform float uSnow; uniform float uBright; varying float vA; varying vec2 vUv;
void main() {
  // rain: a soft, thin streak, faint at its ends; snow: a round flake with a soft edge
  vec2 q = vUv * 2.0 - 1.0;
  float rain = exp(-q.x * q.x * 3.0) * smoothstep(1.0, 0.3, abs(q.y));
  float flake = smoothstep(1.0, 0.25, length(q));
  float a = mix(rain * 0.45, flake * 0.9, uSnow) * vA;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vec3(mix(0.74, 0.97, uSnow)) * uBright, a);
}`,
    });
    this.precip = new THREE.InstancedMesh(drop, this.precipMat, cap);
    this.precip.count = 0;
    this.precip.frustumCulled = false;
    this.precip.renderOrder = 6;
    this.group.add(this.precip);
  }

  /**
   * Lights the scene for an hour of the day (0 to 24): the sun's way and colour, the moon, the sky's fill, the
   * haze and the sky behind the map.
   */
  setHour(hour: number, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, fog: THREE.Fog, bg: THREE.Color, scene: THREE.Scene, pbr: boolean) {
    // the sun's path: up at 6, highest (58°) at 13, down at 20; from the east through the north to the west
    const k = (hour - 6) / 14;
    const el = Math.sin(Math.PI * Math.max(-0.25, Math.min(1.25, k))) * 58 * Math.PI / 180;
    const az = Math.PI * Math.max(0, Math.min(1, k)) + 0.35;
    const sinEl = Math.sin(Math.max(el, 0.14));
    this.sunDir.set(Math.cos(az) * Math.cos(Math.max(el, 0.14)), sinEl, -Math.sin(az) * Math.cos(Math.max(el, 0.14))).normalize();
    const day = smoothstep(-0.06, 0.22, Math.sin(el));
    const dusk = day * (1 - smoothstep(0.12, 0.45, Math.sin(el)));
    this.light = { day, night: 1 - smoothstep(0.0, 0.35, Math.sin(el) + 0.1), dusk };
    sun.color.setRGB(1, mixN(0.94, 0.56, dusk), mixN(0.86, 0.3, dusk));
    sun.intensity = 2.7 * day;
    // the moon: a cool light from high in the north-east (no shadows)
    this.moon.position.set(0.5, 1, -0.6).multiplyScalar(100);
    this.moon.intensity = 0.75 * (1 - day);
    hemi.color.setRGB(mixN(0.22, 0.84, day), mixN(0.28, 0.88, day), mixN(0.48, 0.92, day));
    hemi.groundColor.setRGB(mixN(0.08, 0.35, day), mixN(0.08, 0.31, day), mixN(0.12, 0.25, day));
    hemi.color.lerp(new THREE.Color().setRGB(0.95, 0.66, 0.5), dusk * 0.5);
    hemi.intensity = (pbr ? 0.35 : 1.1) * mixN(0.6, 1, day) * (1 - 0.3 * dusk); // the golden hour: the low sun dominates
    // the haze: blue by day, amber at dusk, deep blue at night; whiter in the morning mist
    const mist = smoothstep(4.5, 6.5, hour) * (1 - smoothstep(7.5, 9.5, hour));
    const hz = new THREE.Color().setRGB(mixN(0.04, 0.35, day), mixN(0.06, 0.45, day), mixN(0.13, 0.55, day));
    hz.lerp(new THREE.Color().setRGB(0.75, 0.48, 0.32), dusk * 0.6);
    hz.lerp(new THREE.Color().setRGB(0.7, 0.72, 0.74), mist * 0.5);
    fog.color.copy(hz);
    bg.setRGB(mixN(0.008, 0.012, day), mixN(0.014, 0.05, day), mixN(0.03, 0.11, day));
    // the sky's light (a midday sky's picture) gives way to the low sun's at the golden hour, so its warmth shows
    scene.environmentIntensity = mixN(0.12, 1, day) * (1 - 0.65 * dusk);
    this.uniforms.uSkyShadow.value = 0.4 * day;
    this.uniforms.uSpecMax.value = mixN(0.25, 1.2, day) + 60 * smoothstep(0.35, 0.6, Math.sin(el));
    // the clouds' shadows fall along the sunlight
    const s = Math.max(0.25, this.sunDir.y);
    (this.uniforms.uSkyShift.value as THREE.Vector2).set(this.sunDir.x / s, this.sunDir.z / s);
    (this.cloudMat.uniforms.uLit.value as THREE.Color).setRGB(mixN(0.16, 1, day), mixN(0.18, mixN(1, 0.8, dusk), day), mixN(0.26, mixN(1, 0.7, dusk), day));
    return mist;
  }

  /**
   * The weather around the camera (src/sim/weather.ts: the town's day there, or the rain field's weather away from
   * towns): how hard rain or snow falls and how much of a storm it is, 0..1; `cold` whether it falls as snow, `zoom`
   * the camera's pixels per tile.
   */
  update(time: number, show: boolean, here: { fall: number; storm: number }, cold: boolean, zoom: number, center: THREE.Vector3, camPos: THREE.Vector3, viewW: number, viewH: number, cap: number, wind: THREE.Vector2) {
    // clouds: seen from far; the camera passes below them as it comes down
    const far = 1 - smoothstep(9, 20, zoom);
    this.clouds.visible = show && far > 0.01;
    this.cloudMat.uniforms.uOpacity.value = 0.55 * far;
    (this.uniforms.uSkyWind.value as THREE.Vector2).copy(wind);
    // rain or snow where it falls around the camera, from the town view in
    const amount = show ? here.fall * smoothstep(10, 18, zoom) : 0;
    const storm = show ? here.storm : 0;
    this.weather = { amount, snow: cold, storm, flash: 0 };
    const n = Math.round(Math.min(cap, this.precip.instanceMatrix.count) * amount);
    this.precip.count = n;
    this.precip.visible = n > 0;
    if (n > 0) {
      const u = this.precipMat.uniforms;
      (u.uCenter.value as THREE.Vector3).copy(center);
      const px = 1 / zoom; // tiles per screen pixel at the centre of the view
      u.uPx.value = px;
      u.uBox.value = Math.max(viewW, viewH) * px * 1.1;
      u.uSnow.value = cold ? 1 : 0;
      (u.uWind.value as THREE.Vector2).copy(wind).multiplyScalar(0.6 + storm);
      (u.uCamPos.value as THREE.Vector3).copy(camPos);
      u.uBright.value = 0.35 + 0.65 * this.light.day;
    }
    // lightning: only in a storm, a flash every few seconds (the timing is decoration; the storm is real)
    if (storm > 0.2 && !cold) {
      if (time > this.nextFlash) {
        const h = Math.sin(time * 12.9898) * 43758.5453;
        this.nextFlash = time + 2500 + (h - Math.floor(h)) * 6000;
        this.flashUntil = time + 140;
      }
      if (time < this.flashUntil) this.weather.flash = storm;
    }
    return this.weather;
  }

  dispose() {
    this.clouds.geometry.dispose();
    this.cloudMat.dispose();
    this.precip.geometry.dispose();
    this.noise.dispose();
    this.precipMat.dispose();
    this.precip.dispose();
  }
}

/**
 * Soft, tileable noise for the clouds' shapes: three octaves of value noise, one per channel (a fixed hash: the
 * same clouds' texture on every machine).
 */
function cloudNoise(N: number) {
  const hash = (x: number, y: number, s: number) => { let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const value = (x: number, y: number, cells: number, s: number) => {
    const fx = (x / N) * cells, fy = (y / N) * cells, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const g = (a: number, b: number) => hash(((a % cells) + cells) % cells, ((b % cells) + cells) % cells, s);
    return (g(ix, iy) * (1 - sx) + g(ix + 1, iy) * sx) * (1 - sy) + (g(ix, iy + 1) * (1 - sx) + g(ix + 1, iy + 1) * sx) * sy;
  };
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4;
    data[o] = Math.round((value(x, y, 4, 1) * 0.6 + value(x, y, 8, 2) * 0.28 + value(x, y, 16, 3) * 0.12) * 255);
    data[o + 1] = Math.round((value(x, y, 6, 4) * 0.65 + value(x, y, 12, 5) * 0.35) * 255);
    data[o + 2] = Math.round(value(x, y, 16, 6) * 255);
    data[o + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
