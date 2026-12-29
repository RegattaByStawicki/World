import type * as THREE from 'three';

/** Zwalnia kopię geometrii w pamięci JS po wysłaniu jej na kartę graficzną (statyczne siatki świata, setki MB).
 *  Nie używać dla siatek zmienianych później albo trafianych promieniem (raycast) — wtedy podaj `keep`. */
export function freeAfterUpload(root: THREE.Object3D, keep: string[] = []) {
  const drop = (a: THREE.BufferAttribute | null | undefined) => { if (a && (a as any).isBufferAttribute) a.onUpload(function (this: THREE.BufferAttribute) { (this as any).array = null; }); };
  root.traverse((o) => {
    const m = o as THREE.Mesh, g = m.geometry; if (!g || (m as any).isInstancedMesh) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    for (const k in g.attributes) if (!keep.includes(k)) drop(g.attributes[k] as THREE.BufferAttribute);
    if (!keep.includes('index')) drop(g.index);
  });
}
