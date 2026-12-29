import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';

// Ludzie z animacją (modele CC0 Quaternius, public/data/chars): przechodnie na pomostach i placach
// oraz postać gracza w trybie 🚶 Spacer. Animacje: Idle, Walk, Run, Wave, Interact.

const FILES = ['hoodie_character', 'punk', 'adventurer', 'worker_woman', 'animated_woman', 'suit_woman'];
type Proto = { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip>; scale: number };
let protos: Proto[] | null = null;
let loading: Promise<Proto[]> | null = null;

export function loadHumans(base: string): Promise<Proto[]> {
  if (protos) return Promise.resolve(protos);
  if (loading) return loading;
  const L = new GLTFLoader();
  loading = Promise.all(FILES.map((f) => L.loadAsync(`${base}data/chars/${f}.glb`).then((g) => {
    const box = new THREE.Box3().setFromObject(g.scene), h = box.max.y - box.min.y;
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mt of mats as THREE.MeshStandardMaterial[]) { mt.roughness = Math.max(0.55, mt.roughness ?? 0.8); mt.metalness = 0; }
      }
    });
    return { scene: g.scene, clips: new Map(g.animations.map((a) => [a.name, a])), scale: 1.76 / Math.max(0.1, h) };
  }))).then((p) => (protos = p));
  return loading;
}

/** Jedna postać z mikserem animacji. */
export class Human {
  root = new THREE.Group();
  private mixer: THREE.AnimationMixer;
  private acts = new Map<string, THREE.AnimationAction>();
  private cur = '';
  constructor(p: Proto, scale = 1) {
    const s = skClone(p.scene);
    s.scale.setScalar(p.scale * scale);
    this.root.add(s);
    this.mixer = new THREE.AnimationMixer(s);
    for (const [n, c] of p.clips) this.acts.set(n, this.mixer.clipAction(c));
  }
  play(name: string, fade = 0.25, speed = 1) {
    const a = this.acts.get(name); if (!a) return;
    a.timeScale = speed;
    if (name === this.cur) return;
    const prev = this.acts.get(this.cur);
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (prev) prev.fadeOut(fade);
    this.cur = name;
  }
  update(dt: number) { this.mixer.update(dt); }
}

/** Miejsca przechodniów zgłaszane przez sceny (zamiast statycznych figurek). */
export const CROWD_SPOTS: { x: number; y: number; z: number; rot: number; kid: boolean }[] = [];

/** Tłum: animowane postacie tylko w promieniu R od kamery (reszta ukryta) — mało kosztuje. */
export class Crowd {
  group = new THREE.Group();
  private items: { h: Human; x: number; y: number; z: number; t: number; mode: string }[] = [];
  constructor(scene: THREE.Scene, base: string, private R = 110) {
    this.group.name = 'ludzie';
    scene.add(this.group);
    loadHumans(base).then((P) => { this.P = P; }).catch((e) => console.warn('ludzie: brak modeli', e));
  }
  private P: Proto[] | null = null;
  private done = 0;
  private sd = 17;
  private spawn() {
    const P = this.P!; const r = () => ((this.sd = (this.sd * 16807) % 2147483647) / 2147483647);
    for (; this.done < CROWD_SPOTS.length; this.done++) {
      const s = CROWD_SPOTS[this.done];
      const h = new Human(P[Math.floor(r() * P.length)], s.kid ? 0.7 : 0.94 + r() * 0.12);
      h.root.position.set(s.x, s.y, s.z); h.root.rotation.y = s.rot;
      const mode = r() < 0.12 ? 'Wave' : r() < 0.25 ? 'Interact' : 'Idle';
      h.play(mode, 0); h.update(r() * 3);
      h.root.visible = false;
      this.group.add(h.root);
      this.items.push({ h, x: s.x, y: s.y, z: s.z, t: r() * 10, mode });
    }
  }
  update(dt: number, cam: THREE.Vector3) {
    if (this.P && this.done < CROWD_SPOTS.length) this.spawn();
    const R2 = this.R * this.R;
    for (const it of this.items) {
      const d2 = (it.x - cam.x) ** 2 + (it.z - cam.z) ** 2 + (it.y - cam.y) ** 2;
      const vis = d2 < R2;
      it.h.root.visible = vis;
      if (!vis) continue;
      it.t -= dt;
      if (it.t < 0) {   // od czasu do czasu zmiana zachowania
        it.t = 6 + Math.random() * 10;
        const m = Math.random();
        it.mode = m < 0.1 ? 'Wave' : m < 0.3 ? 'Interact' : 'Idle';
        it.h.play(it.mode, 0.4);
      }
      it.h.update(dt);
    }
  }
}
