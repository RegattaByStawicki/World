import * as THREE from 'three';
import type { OsmMarina } from '../core/geo';

// Znaczniki portów z nazwami — widoczne z daleka, znikają, gdy jesteś blisko.
export function buildPins(list: OsmMarina[], heightAt: (x: number, z: number) => number) {
  const group = new THREE.Group();
  const items: { s: THREE.Sprite; pole: THREE.Mesh; at: THREE.Vector3; aspect: number; prio: number }[] = [];
  const v = new THREE.Vector3();
  const poleGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 6);
  for (const m of list) {
    const zakatek = m.kind === 'zakatek';
    const label = m.name.replace(/^Zakątek wodny /, '');
    const c = document.createElement('canvas'); const g = c.getContext('2d')!;
    const font = '600 44px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    g.font = font; const w = Math.ceil(g.measureText(label).width) + 96; c.width = w; c.height = 84;
    g.font = font;
    g.fillStyle = zakatek ? 'rgba(20,60,40,.82)' : 'rgba(9,24,36,.85)';
    g.beginPath(); g.roundRect(0, 0, w, 84, 42); g.fill();
    g.fillStyle = zakatek ? '#8fd18a' : '#f2b33d'; g.beginPath(); g.arc(42, 42, 16, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#eaf3f8'; g.textBaseline = 'middle'; g.fillText(label, 72, 44);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, fog: false }));
    s.renderOrder = 10; s.center.set(0.5, 0);
    const pole = new THREE.Mesh(poleGeo, new THREE.MeshBasicMaterial({ color: zakatek ? 0x8fd18a : 0xf2b33d, transparent: true, opacity: 0.7, fog: false }));
    const at = new THREE.Vector3(m.at[0], Math.max(0.5, heightAt(m.at[0], m.at[1])), m.at[1]);
    group.add(s, pole);
    items.push({ s, pole, at, aspect: w / 84, prio: zakatek ? 1 : 0 });
  }
  return {
    group,
    update(cam: THREE.PerspectiveCamera, viewH = innerHeight, viewW = innerWidth) {
      const order = items.map((it) => ({ it, d: cam.position.distanceTo(it.at) })).sort((a, b) => a.it.prio - b.it.prio || a.d - b.d);
      const boxes: [number, number, number, number][] = [];
      for (const { it, d } of order) {
        let vis = d > 160 && cam.position.y > 45;   // nisko (z wody, spacer) bez napisów
        const h = d * 0.035, lift = Math.min(d * 0.06, 400);
        if (vis) {
          it.s.scale.set(h * it.aspect, h, 1);
          it.s.position.set(it.at.x, it.at.y + lift, it.at.z);
          // rozpychanie: chowamy napis, który zasłoniłby ważniejszy/bliższy
          v.copy(it.s.position).project(cam);
          if (v.z > 1) vis = false;
          else {
            const px = (v.x * 0.5 + 0.5) * viewW, py = (-v.y * 0.5 + 0.5) * viewH;
            const ph = (h / (2 * d * Math.tan((cam.fov * Math.PI) / 360))) * viewH, pw = ph * it.aspect;
            const box: [number, number, number, number] = [px - pw / 2, py - ph, px + pw / 2, py];
            if (boxes.some((o) => box[0] < o[2] + 6 && box[2] + 6 > o[0] && box[1] < o[3] + 4 && box[3] + 4 > o[1])) vis = false;
            else boxes.push(box);
          }
        }
        it.s.visible = it.pole.visible = vis;
        if (!vis) continue;
        it.pole.scale.set(d * 0.0012, lift, d * 0.0012);
        it.pole.position.set(it.at.x, it.at.y + lift / 2, it.at.z);
        (it.s.material as THREE.SpriteMaterial).opacity = Math.min(1, (d - 160) / 200);
      }
    },
  };
}
