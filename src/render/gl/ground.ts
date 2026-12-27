// The ground as it is drawn. The land's height is a smooth curve (elevation.ts), but the terrain mesh joins points of
// it, 4.5 to 36 m apart, by flat triangles (terrainMesh.ts): on a bank they pass above or below the curve, and someone
// stood on the curve floats over them or sinks in. This is the height of those triangles.

/**
 * The height of the terrain mesh at a point, for a mesh of `r` vertices a tile (1 or more, so that its vertices fall
 * on the same places in every chunk): the same corners, each quad split along the same diagonal, as the mesh is built.
 */
export function drawnHeight(at: (x: number, z: number) => number, r: number, x: number, z: number): number {
  const i = Math.floor(x * r), j = Math.floor(z * r), u = x * r - i, v = z * r - j;
  const a = at(i / r, j / r), b = at((i + 1) / r, j / r), c = at(i / r, (j + 1) / r), d = at((i + 1) / r, (j + 1) / r);
  if (Math.abs(a - d) < Math.abs(b - c)) return v > u ? a + (c - a) * v + (d - c) * u : a + (b - a) * u + (d - b) * v; // split a–d
  return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v); // split b–c
}
