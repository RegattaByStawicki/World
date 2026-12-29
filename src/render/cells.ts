import * as THREE from 'three';

// Duża scalona siatka (drogi, mosty) → komórki z własnym indeksem na wspólnych wierzchołkach.
// Dzięki temu karta graficzna pomija to, czego nie widać, i to, co jest dalej niż `far`.
const ALL = new Set<{ m: THREE.Mesh; x: number; z: number; r: number; far: number }>();

export function splitCells(mesh: THREE.Mesh, cell: number, far: number) {
  const g = mesh.geometry, P = g.getAttribute('position'), ix = g.index; if (!P || (mesh as any).isInstancedMesh || Array.isArray(mesh.material)) return mesh;
  const n = ix ? ix.count : P.count, by = new Map<string, number[]>(), at = (i: number) => (ix ? ix.getX(i) : i); mesh.updateMatrix(); const v = new THREE.Vector3();
  for (let t = 0; t < n; t += 3) {
    const a = at(t), b = at(t + 1), c = at(t + 2), k = `${Math.floor((P.getX(a) + P.getX(b) + P.getX(c)) / 3 / cell)}_${Math.floor((P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3 / cell)}`;
    let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(a, b, c);
  }
  const grp = new THREE.Group(); grp.name = mesh.name || mesh.parent?.name || ''; grp.position.copy(mesh.position); grp.quaternion.copy(mesh.quaternion); grp.scale.copy(mesh.scale);
  for (const l of by.values()) {
    const G = new THREE.BufferGeometry(); for (const k in g.attributes) G.setAttribute(k, g.attributes[k]); G.setIndex(P.count > 65535 ? new THREE.Uint32BufferAttribute(l, 1) : new THREE.Uint16BufferAttribute(l, 1));
    const bx = new THREE.Box3(); for (const i of l) bx.expandByPoint(v.fromBufferAttribute(P as THREE.BufferAttribute, i)); G.boundingBox = bx; const s = (G.boundingSphere = bx.getBoundingSphere(new THREE.Sphere()));
    const m = new THREE.Mesh(G, mesh.material); m.castShadow = mesh.castShadow; m.receiveShadow = mesh.receiveShadow; m.layers.mask = mesh.layers.mask; grp.add(m);
    const e = { m, x: s.center.x + mesh.position.x, z: s.center.z + mesh.position.z, r: s.radius, far }; ALL.add(e); G.addEventListener('dispose', () => ALL.delete(e));
  }
  if (mesh.parent) { const p = mesh.parent; p.add(grp); p.remove(mesh); }
  return grp;
}
let last = 0;
export function updateCells(cam: THREE.Vector3, k = 1) {
  const now = performance.now(); if (now - last < 250) return; last = now; const up = Math.max(0, cam.y - 20) * 3;
  for (const e of ALL) e.m.visible = Math.hypot(e.x - cam.x, e.z - cam.z) - e.r < e.far * k + up;
}
