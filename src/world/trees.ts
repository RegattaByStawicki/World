import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Drzewa: dwa typy low-poly (liściaste / iglaste), InstancedMesh — jedna para draw calli na typ.

function colorize(g: THREE.BufferGeometry, c: THREE.Color) {
  const n = g.getAttribute('position').count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function jitter(g: THREE.BufferGeometry, amt: number, seed = 1) {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  // spójny jitter dla współdzielonych wierzchołków (po pozycji)
  const key = (x: number, y: number, z: number) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
  const m = new Map<string, number>();
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < p.count; i++) {
    const k = key(p.getX(i), p.getY(i), p.getZ(i));
    if (!m.has(k)) m.set(k, 1 + (rnd() - 0.5) * amt);
    const f = m.get(k)!; p.setXYZ(i, p.getX(i) * f, p.getY(i) * (0.9 + 0.1 * f), p.getZ(i) * f);
  }
  g.computeVertexNormals();
  return g;
}

export function deciduous() {
  const trunk = colorize(new THREE.CylinderGeometry(0.12, 0.2, 0.5, 6).translate(0, 0.25, 0).toNonIndexed(), new THREE.Color(0x4a3a2a));
  const c1 = jitter(new THREE.IcosahedronGeometry(0.34, 1), 0.35, 3).translate(0, 0.66, 0);
  const c2 = jitter(new THREE.IcosahedronGeometry(0.24, 1), 0.4, 7).translate(0.14, 0.82, 0.06);
  const c3 = jitter(new THREE.IcosahedronGeometry(0.22, 1), 0.4, 11).translate(-0.13, 0.78, -0.08);
  const crown = mergeGeometries([c1, c2, c3])!;
  colorize(crown, new THREE.Color(1, 1, 1));
  return { trunk, crown };
}
export function conifer() {
  const trunk = colorize(new THREE.CylinderGeometry(0.06, 0.1, 0.3, 5).translate(0, 0.15, 0).toNonIndexed(), new THREE.Color(0x4a3a2a));
  const parts = [0, 1, 2].map((i) => new THREE.ConeGeometry(0.3 - i * 0.07, 0.42, 7).translate(0, 0.38 + i * 0.22, 0).toNonIndexed());
  const crown = colorize(jitter(mergeGeometries(parts)!, 0.15, 5), new THREE.Color(1, 1, 1));
  return { trunk, crown };
}

export function buildTrees(points: [number, number, number][], heightAt: (x: number, z: number) => number, rng: () => number) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const types = [deciduous(), conifer()];
  const buckets: [number, number, number][][] = [[], []];
  for (const p of points) buckets[rng() < 0.78 ? 0 : 1].push(p);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
  const greens = [0x3e5a2c, 0x4b6a33, 0x355024, 0x5a7238, 0x2f4a2a];
  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  types.forEach((geo, ti) => {
    const pts = buckets[ti];
    const inst = new THREE.InstancedMesh(geo.crown, mat, pts.length);
    const trunks = new THREE.InstancedMesh(geo.trunk, trunkMat, pts.length);
    const col = new THREE.Color();
    pts.forEach(([x, z, dens], i) => {
      const h = (ti === 0 ? 8 : 10) + rng() * 8 * Math.min(1, dens + 0.2);
      q.setFromAxisAngle(v.set(0, 1, 0), rng() * Math.PI * 2);
      s.set(h * (0.62 + rng() * 0.25), h, h * (0.62 + rng() * 0.25));
      m.compose(v.set(x, heightAt(x, z) - 0.2, z), q, s);
      inst.setMatrixAt(i, m); trunks.setMatrixAt(i, m);
      col.setHex(ti === 1 ? 0x2c4a30 : greens[Math.floor(rng() * greens.length)]).multiplyScalar(0.85 + rng() * 0.3);
      inst.setColorAt(i, col);
    });
    inst.castShadow = true; inst.receiveShadow = true;
    inst.computeBoundingSphere(); trunks.computeBoundingSphere(); trunks.castShadow = true;
    group.add(inst, trunks);
  });
  return group;
}
