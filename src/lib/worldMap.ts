import * as THREE from 'three';
import { Terrain3D, MAP_OPT } from '../world/terrain3d';
import { Block } from '../world/block';
import { Reeds } from '../world/reeds';
import { buildBridges3D } from '../world/bridges3d';
import { buildShips, SHIPS } from '../objects/ships';
import { dataUrl } from '../core/loader';

/** Sama mapa World (teren 3D, bloki GTA, trzciny, mosty, statki) do osadzenia w innej grze (beta REGATTY).
 *  Układ: metry, x = wschód, z = południe, woda y = 0. Gra wywołuje update(pozycja kamery w układzie mapy, dt). */
// zgodność ze starszym three.js w grze-gospodarzu (renderer czyta attribute._updateRange)
for (const C of [THREE.BufferAttribute, THREE.InterleavedBuffer] as unknown as { prototype: Record<string, unknown> }[]) {
  for (const k of ['updateRange', '_updateRange']) if (!(k in C.prototype)) Object.defineProperty(C.prototype, k, { get() { return (this.__ur ??= { offset: 0, count: -1 }); }, configurable: true });
}

export async function createWorldMap(opts: { aniso?: number; seabed?: number | null; onProgress?: (f: number) => void } = {}) {
  MAP_OPT.seabed = opts.seabed === undefined ? -1.2 : opts.seabed;   // płaskie dno tuż pod wodą: bez dołów i ścian (-20 m robiło pionowe klify na łąkach)
  MAP_OPT.cut = 0.3;   // fale gry-gospodarza sięgają ~±0,8 m: wszystko niżej niż 0,3 m nad wodą to dno
  const group = new THREE.Group(); group.name = 'worldMap';
  const host = group as unknown as THREE.Scene;
  const aniso = opts.aniso ?? 8;
  const t3d = new Terrain3D(host, aniso);
  const blocks: { B: Block; bounds: [number, number, number, number]; st: string }[] = [];
  try {
    const bi: { name: string; bounds: [number, number, number, number] }[] = await fetch(dataUrl('blocks/index.json')).then((r) => (r.ok ? r.json() : []));
    for (const b of bi) blocks.push({ B: new Block(dataUrl('blocks/' + b.name)), bounds: b.bounds, st: 'idle' });
  } catch { /* bez bloków */ }
  await t3d.init((f) => opts.onProgress?.(f));
  const heightAt = (x: number, z: number) => {
    for (const b of blocks) if (b.st === 'shown') { const h = b.B.heightAt(x, z); if (h != null) return h; }
    return t3d.heightAt(x, z) ?? -3;
  };
  const uTime = { value: 0 };
  const reeds = new Reeds(host, uTime, heightAt);
  try {
    const b3 = await fetch(dataUrl('t3d/bridges.json')).then((r) => r.json());
    group.add(buildBridges3D(b3));
  } catch { /* bez mostów */ }
  try { group.add(buildShips(SHIPS, uTime)); } catch { /* bez statków */ }
  let lazyT = 0;
  const cam = new THREE.PerspectiveCamera();
  function update(p: THREE.Vector3, dt: number) {
    uTime.value += dt;
    cam.position.copy(p);
    t3d.update(cam);
    const now = performance.now();
    if (now - lazyT > 800) {
      lazyT = now;
      const loading = blocks.some((b) => b.st === 'loading');
      for (const b of blocks) {
        const [x0, z0, x1, z1] = b.bounds;
        const d = Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(z0 - p.z, 0, p.z - z1));
        if (b.st === 'idle' && d < 1300 && !loading) {
          b.st = 'loading';
          b.B.load(null, aniso).then(() => { group.add(b.B.group); b.st = 'shown'; t3d.setHole(b.bounds, true); })
            .catch((e) => { b.st = 'failed'; console.warn('[World] blok', e); });
        } else if (b.st === 'shown' && d > 2400) {
          t3d.setHole(b.bounds, false); b.B.dispose(); b.B = new Block(b.B.baseUrl); b.st = 'idle';
        }
      }
    }
    for (const b of blocks) if (b.st === 'shown') b.B.update(cam.position);
    reeds.update(p, p.y);
  }
  // samoczynna aktualizacja: niewidoczna siatka dostaje kamerę gry przy każdym renderze
  const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  tick.frustumCulled = false; tick.renderOrder = -1e6;
  const v = new THREE.Vector3(); let last = performance.now();
  tick.onBeforeRender = (_r, _s, camera) => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); if (now - last < 1) return; last = now;
    group.worldToLocal(camera.getWorldPosition(v)); update(v, dt);
  };
  group.add(tick);
  return { group, heightAt, update, isWater: (x: number, z: number) => heightAt(x, z) < -0.6 };
}
