import * as THREE from 'three';
import { toField } from '../render/field';

/** Drobne, liczne elementy portów: zasięg rysowania w metrach (i czy rzucają cień). Reszta kluczy rysuje się jak dawniej. */
const FAR: Record<string, [number, boolean?]> = {
  hull: [2600, true], det: [2600, true], lhull: [900, true], ldet: [900, true], board: [900, true], beam: [260], pile: [600, true], guidepile: [700, true], float: [300], cleat: [45], pedestal: [160], buoy: [240], bollard: [130],
  p_body: [140], p_legs: [140], p_head: [140], lamp_post: [350], lamp_head: [350], opti: [300], trolley: [120], kayak: [220], rack: [200], bench: [140], post: [260], cradleBeam: [260], tarp: [600], dinghy: [350],
};

/** Zbiera wiele kopii tej samej geometrii+materiału i wystawia je jako InstancedMesh (mało draw calli = płynnie na telefonie). */
export class Batcher {
  private items = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material; lo?: THREE.BufferGeometry; mats: THREE.Matrix4[]; cols: (THREE.Color | null)[]; shadow: boolean }>();
  private tmp = new THREE.Object3D();

  register(key: string, geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = true, lo?: THREE.BufferGeometry) {
    if (!this.items.has(key)) this.items.set(key, { geo, mat, lo, mats: [], cols: [], shadow: castShadow });
  }
  add(key: string, pos: THREE.Vector3Like, rotY = 0, scale: THREE.Vector3Like = { x: 1, y: 1, z: 1 }, color?: THREE.ColorRepresentation, rotX = 0, rotZ = 0) {
    const it = this.items.get(key)!;
    const o = this.tmp;
    o.position.set(pos.x, pos.y, pos.z); o.rotation.set(rotX, rotY, rotZ, 'YXZ'); o.scale.set(scale.x, scale.y, scale.z); o.updateMatrix();
    it.mats.push(o.matrix.clone()); it.cols.push(color !== undefined ? new THREE.Color(color) : null);
  }
  addMatrix(key: string, m: THREE.Matrix4, color?: THREE.ColorRepresentation) {
    const it = this.items.get(key)!; it.mats.push(m.clone()); it.cols.push(color !== undefined ? new THREE.Color(color) : null);
  }
  build(): THREE.Group {
    const g = new THREE.Group(), free: (() => void)[] = []; g.userData.free = free;
    for (const [key, it] of this.items) {
      if (!it.mats.length) continue;
      const inst = new THREE.InstancedMesh(it.geo, it.mat, it.mats.length);
      inst.name = key;
      it.mats.forEach((m, i) => inst.setMatrixAt(i, m));
      if (it.cols.some((c) => c)) it.cols.forEach((c, i) => inst.setColorAt(i, c ?? new THREE.Color(1, 1, 1)));
      inst.castShadow = it.shadow; inst.receiveShadow = true;
      inst.computeBoundingSphere();
      const f = FAR[key.replace(/\d+$/, '')];
      if (f) free.push(toField(key, inst, f[0], { shadow: it.shadow && f[1], mirror: f[0] >= 600 && key !== 'board', lo: it.lo, stride: key === 'board' ? 6 : undefined })); else g.add(inst);
    }
    return g;
  }
}

export function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
