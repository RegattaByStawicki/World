import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { pierDeckAt } from './colliders';
import { Human, loadHumans } from '../objects/humans';

// Postać na lądzie: chodzenie po mapie 3D (teren, nabrzeża, pomosty), widok zza pleców.
// WASD / strzałki — ruch względem kamery, Shift — bieg, Spacja — skok, mysz — rozglądanie.
// Na ściany budynków nie wejdzie (próg ~0.6 m), do wody też nie (chyba że pomost).

const D2R = Math.PI / 180;

function person() {
  const g = new THREE.Group(); g.name = 'postac';
  const m = (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });
  const jacket = m(0xd9481f), jeans = m(0x2c3e5c), skin = m(0xe8b896), shoe = m(0x222222), hair = m(0x4a3324);
  const legs: THREE.Group[] = [], arms: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(s * 0.1, 0.92, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.72, 3, 8), jeans); thigh.position.y = -0.44; leg.add(thigh);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.26), shoe); foot.position.set(0, -0.88, -0.05); leg.add(foot);
    g.add(leg); legs.push(leg);
    const arm = new THREE.Group(); arm.position.set(s * 0.24, 1.42, 0);
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.56, 3, 8), jacket); a.position.y = -0.3; arm.add(a);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), skin); hand.position.y = -0.64; arm.add(hand);
    g.add(arm); arms.push(arm);
  }
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), jacket); torso.position.y = 1.2; torso.scale.set(1.15, 1, 0.75); g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), skin); head.position.y = 1.66; g.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), hair); cap.position.y = 1.68; g.add(cap);
  g.traverse((o: any) => { if (o.isMesh) o.castShadow = true; });
  return { g, legs, arms };
}

export class Walker {
  active = false;
  x = 0; z = 0; y = 0; vy = 0; yaw = 0; private phase = 0; private speed = 0;
  private body = person();
  private human: Human | null = null;
  private keys = new Set<string>();
  private touch = { f: false, b: false, l: false, r: false };
  private lastUser = 0;
  private saved: { min: number; max: number; ztc: boolean; maxPolar: number } | null = null;

  constructor(scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private controls: OrbitControls,
    private heightAt: (x: number, z: number) => number, private say: (t: string) => void) {
    this.body.g.visible = false; scene.add(this.body.g);
    loadHumans(import.meta.env.BASE_URL).then((P) => {
      this.human = new Human(P[0]); this.human.root.visible = this.active; this.body.g.visible = false;
      this.human.play('Idle', 0); scene.add(this.human.root);
    }).catch(() => {});
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'shift', ' '].includes(k)) { e.preventDefault(); this.keys.add(k); }
      if (k === ' ' && this.onGround()) this.vy = 4.2;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
    controls.addEventListener('start', () => (this.lastUser = performance.now() + 1e9));
    controls.addEventListener('end', () => (this.lastUser = performance.now()));
    // przyciski dotykowe
    const pad = document.createElement('div'); pad.id = 'walk-ui'; pad.hidden = true;
    pad.innerHTML = `<div class="sail-pad left"><button class="pad" data-k="l">◀</button><button class="pad" data-k="f">▲</button><button class="pad" data-k="b">▼</button><button class="pad" data-k="r">▶</button></div>`;
    document.getElementById('hud')!.appendChild(pad);
    pad.querySelectorAll<HTMLButtonElement>('.pad').forEach((b) => {
      const k = b.dataset.k as keyof Walker['touch'];
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.touch[k] = true; });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => (this.touch[k] = false));
    });
  }

  /** Wysokość podłoża: teren 3D albo pomost. */
  ground(x: number, z: number) {
    const t = this.heightAt(x, z), p = pierDeckAt(x, z);
    return p !== null ? Math.max(t, p) : t;
  }
  private onGround() { return this.y <= this.ground(this.x, this.z) + 0.05; }

  canStand(x: number, z: number) { const g = this.ground(x, z); return g > -0.25 || pierDeckAt(x, z) !== null; }

  enter(x: number, z: number, yaw?: number) {
    if (!this.canStand(x, z)) return false;
    this.x = x; this.z = z; this.y = this.ground(x, z); this.vy = 0;
    if (yaw !== undefined) this.yaw = yaw;
    this.active = true; this.body.g.visible = !this.human; if (this.human) this.human.root.visible = true;
    const c = this.controls;
    this.saved = { min: c.minDistance, max: c.maxDistance, ztc: c.zoomToCursor, maxPolar: c.maxPolarAngle };
    c.minDistance = 2.5; c.maxDistance = 60; c.zoomToCursor = false; c.maxPolarAngle = Math.PI * 0.62;
    c.stopListenToKeyEvents();
    const fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    c.target.set(this.x, this.y + 1.6, this.z);
    this.camera.position.set(this.x - fx * 6, this.y + 3.2, this.z - fz * 6);
    c.update();
    document.getElementById('walk-ui')!.hidden = !matchMedia('(pointer: coarse)').matches;
    const hint = document.getElementById('hint')!; hint.style.opacity = '1';
    hint.textContent = matchMedia('(pointer: coarse)').matches ? 'Strzałki na ekranie: chodzenie · przesuń palcem: rozglądanie' : 'WASD / strzałki — chodzenie · Shift — bieg · Spacja — skok · mysz — rozglądanie';
    setTimeout(() => (hint.style.opacity = '0'), 8000);
    document.getElementById('place-name')!.textContent = 'Na lądzie';
    document.getElementById('place-sub')!.textContent = 'spacer';
    return true;
  }

  exit() {
    if (!this.active) return;
    this.active = false; this.body.g.visible = false; if (this.human) this.human.root.visible = false; this.keys.clear();
    const c = this.controls;
    if (this.saved) { c.minDistance = this.saved.min; c.maxDistance = this.saved.max; c.zoomToCursor = this.saved.ztc; c.maxPolarAngle = this.saved.maxPolar; }
    c.listenToKeyEvents(window);
    document.getElementById('walk-ui')!.hidden = true;
  }

  update(dt: number) {
    if (!this.active) return;
    dt = Math.min(dt, 0.1);
    const k = this.keys, T = this.touch;
    let f = (k.has('w') || k.has('arrowup') || T.f ? 1 : 0) - (k.has('s') || k.has('arrowdown') || T.b ? 1 : 0);
    let r = (k.has('d') || k.has('arrowright') || T.r ? 1 : 0) - (k.has('a') || k.has('arrowleft') || T.l ? 1 : 0);
    // kierunek względem kamery
    const cam = this.camera.position, tg = this.controls.target;
    const cy = Math.atan2(tg.x - cam.x, -(tg.z - cam.z));   // kurs kamery (0 = północ)
    const run = k.has('shift');
    const len = Math.hypot(f, r);
    let vx = 0, vz = 0;
    if (len > 0) {
      f /= len; r /= len;
      const mv = cy + Math.atan2(r, f);
      const sp = run ? 4.6 : 1.7;
      vx = Math.sin(mv) * sp; vz = -Math.cos(mv) * sp;
      // obrót postaci w stronę ruchu
      let d = mv - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 10);
    }
    this.speed += (Math.hypot(vx, vz) - this.speed) * Math.min(1, dt * 8);
    // ruch z kontrolą przeszkód: próg 0.6 m (schody, krawężniki), bez wchodzenia do wody
    const tryMove = (nx: number, nz: number) => {
      if (!this.canStand(nx, nz)) return false;
      const g = this.ground(nx, nz);
      return g - this.y <= 0.6;
    };
    const nx = this.x + vx * dt, nz = this.z + vz * dt;
    let blocked = false;
    if (tryMove(nx, nz)) { this.x = nx; this.z = nz; }
    else if (tryMove(nx, this.z)) { this.x = nx; blocked = true; }
    else if (tryMove(this.x, nz)) { this.z = nz; blocked = true; }
    else blocked = len > 0;
    void blocked;
    // grawitacja / podłoże
    const g = this.ground(this.x, this.z);
    this.vy -= 9.81 * dt; this.y += this.vy * dt;
    if (this.y <= g) { this.y = g; this.vy = 0; }
    // model + animacja kroku
    const B = this.body;
    B.g.position.set(this.x, this.y, this.z); B.g.rotation.y = -this.yaw;
    if (this.human) {
      const H = this.human; H.root.position.set(this.x, this.y, this.z); H.root.rotation.y = Math.PI - this.yaw;
      if (this.speed < 0.25) H.play('Idle'); else if (this.speed < 3.2) H.play('Walk', 0.25, Math.max(0.6, this.speed / 1.5)); else H.play('Run', 0.25, Math.max(0.7, this.speed / 4.5));
      H.update(dt);
    }
    this.phase += dt * (2 + this.speed * 2.4);
    const sw = Math.min(1, this.speed / 2) * (run ? 0.9 : 0.55);
    B.legs[0].rotation.x = Math.sin(this.phase) * sw; B.legs[1].rotation.x = -Math.sin(this.phase) * sw;
    B.arms[0].rotation.x = -Math.sin(this.phase) * sw * 0.8; B.arms[1].rotation.x = Math.sin(this.phase) * sw * 0.8;
    // kamera: podąża, po chwili wraca za plecy
    const c = this.controls, tgt = new THREE.Vector3(this.x, this.y + 1.6, this.z);
    const d = tgt.clone().sub(c.target); c.target.copy(tgt); this.camera.position.add(d);
    if (performance.now() - this.lastUser > 2500 && this.speed > 0.3) {
      const off = this.camera.position.clone().sub(tgt), rr = Math.hypot(off.x, off.z);
      const cur = Math.atan2(off.x, off.z), want = Math.atan2(-Math.sin(this.yaw), Math.cos(this.yaw));
      let df = want - cur; df = Math.atan2(Math.sin(df), Math.cos(df));
      const na = cur + df * Math.min(1, dt * 1.5);
      this.camera.position.set(tgt.x + Math.sin(na) * rr, this.camera.position.y, tgt.z + Math.cos(na) * rr);
    }
    void D2R; void this.say;
  }
}
