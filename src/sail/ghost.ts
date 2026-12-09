import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Tryb ducha (tylko komputer): swobodny lot nad całą mapą, bez kolizji z budynkami.
// WASD — ruch, mysz — rozglądanie (kliknij w widok, Esc puszcza kursor), Spacja/E — w górę, C/Q — w dół,
// Shift — szybko (x6), kółko myszy — prędkość bazowa.

export class Ghost {
  active = false;
  private yaw = 0; private pitch = 0; private speed = 40;
  private keys = new Set<string>();
  private el: HTMLElement;
  constructor(private camera: THREE.PerspectiveCamera, private controls: OrbitControls, dom: HTMLElement, private minY: (x: number, z: number) => number, private toast: (s: string) => void) {
    this.el = dom;
    addEventListener('keydown', (e) => { if (!this.active || e.target instanceof HTMLInputElement) return; this.keys.add(e.code); if (e.code === 'Space') e.preventDefault(); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => {
      if (!this.active || document.pointerLockElement !== this.el) return;
      this.yaw -= e.movementX * 0.0022; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * 0.0022));
    });
    dom.addEventListener('click', () => { if (this.active && document.pointerLockElement !== dom) dom.requestPointerLock?.(); });
    addEventListener('wheel', (e) => { if (this.active) this.speed = Math.max(3, Math.min(400, this.speed * (e.deltaY < 0 ? 1.2 : 1 / 1.2))); }, { passive: true });
  }
  enter() {
    if (this.active) return;
    const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
    this.yaw = Math.atan2(-d.x, -d.z); this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    this.active = true; this.controls.enabled = false;
    this.toast('👻 Tryb ducha: WASD, mysz (kliknij w widok), Spacja/C góra-dół, Shift szybko, kółko = prędkość');
  }
  exit() {
    if (!this.active) return;
    this.active = false; this.keys.clear(); this.controls.enabled = true;
    if (document.pointerLockElement === this.el) document.exitPointerLock();
    const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
    this.controls.target.copy(this.camera.position).addScaledVector(d, 60);
    this.controls.update();
  }
  update(dt: number) {
    if (!this.active) return;
    const c = this.camera, k = this.keys;
    c.rotation.order = 'YXZ'; c.rotation.set(this.pitch, this.yaw, 0);
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const u = (k.has('Space') || k.has('KeyE') ? 1 : 0) - (k.has('KeyC') || k.has('KeyQ') ? 1 : 0);
    const v = this.speed * (k.has('ShiftLeft') || k.has('ShiftRight') ? 6 : 1) * dt;
    const dir = new THREE.Vector3(); c.getWorldDirection(dir);
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    c.position.addScaledVector(dir, f * v).addScaledVector(right, s * v); c.position.y += u * v;
    c.position.y = Math.max(c.position.y, this.minY(c.position.x, c.position.z) + 1.0);
  }
}
