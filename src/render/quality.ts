import * as THREE from 'three';
import type { Pipeline } from './pipeline';

/** Poziomy grafiki. Automat najpierw dostraja rozdzielczość (od 0,7 bazowej), dopiero potem zmienia poziom — i potrafi wrócić wyżej. */
const NAMES = ['Prosta', 'Średnia', 'Pełna'];
export interface Preset { pipeline: boolean; ao: boolean; mirror: number; shadow: number; lod: number }
export class AutoQuality {
  level: number; fps = 0; scale = 1; ms = 0; auto = true;
  private sum = 0; private n = 0; private worst = 0; private bad = 0; private good = 0; private last = 0; private tried = 0;
  private btns: HTMLButtonElement[] = [];
  private readonly maxRatio: number;
  /** Mocny telefon: ostrzejszy obraz (do 2 pikseli na punkt), gdy klatek jest zapas. */
  private get top() { return this.mobile && this.level === 0 && devicePixelRatio >= 2 ? 1.33 : 1; }

  constructor(private renderer: THREE.WebGLRenderer, private pipeline: Pipeline, private mobile: boolean, private apply: (p: Preset) => void, private refit: () => void, private say: (t: string) => void) {
    this.maxRatio = renderer.getPixelRatio(); this.level = mobile ? 0 : pipeline.enabled ? 1 : 0; this.push();
  }
  private push() {
    const l = this.level, m = this.mobile;
    this.renderer.setPixelRatio(Math.max(0.6, (l === 2 ? this.maxRatio : Math.min(this.maxRatio, m ? 1.5 : 1.25)) * this.scale));
    this.pipeline.enabled = l > 0; this.pipeline.ao = l === 2;
    this.apply({ pipeline: l > 0, ao: l === 2, mirror: m ? (l ? 640 : 384) : [512, 768, 1024][l], shadow: m ? 1024 : [1024, 2048, 2048][l], lod: m ? (l ? 1.2 : 1) : [0.7, 1, 1.4][l] });
    this.refit(); this.mark();
  }
  set(l: number, manual = true) { this.level = Math.max(0, Math.min(2, l)); if (manual) { this.auto = false; this.scale = 1; } this.bad = this.good = 0; this.push(); }
  buttons(host: HTMLElement) {
    const mk = (t: string, f: () => void) => { const b = document.createElement('button'); b.textContent = t; b.onclick = f; host.appendChild(b); return b; };
    this.btns = [...NAMES.map((name, i) => mk(name, () => this.set(i))), mk('Auto', () => { this.auto = true; this.mark(); })]; this.mark();
  }
  private mark() { this.btns.forEach((b, i) => b.classList.toggle('on', i === 3 ? this.auto : i === this.level)); }
  /** Co klatkę: okna po 1,5 s. */
  tick(now: number) {
    const dt = now - this.last; this.last = now; if (dt > 1000 || document.hidden) { this.sum = this.n = 0; return; }
    this.sum += dt; this.n++; if (dt > this.worst) this.worst = dt; if (this.sum < 1500) return;
    this.ms = this.sum / this.n; this.fps = 1000 / this.ms; this.sum = this.n = 0; this.worst = 0; if (!this.auto) return;
    this.bad = this.fps < 50 ? this.bad + 1 : 0; this.good = this.fps > 57 ? this.good + 1 : 0;
    if (this.bad >= 2) {
      this.bad = 0;
      if (this.scale > 0.72) { this.scale = Math.max(0.7, this.scale - (this.fps < 35 ? 0.15 : 0.08)); this.push(); }
      else if (this.level > 0 && this.fps < 40) { this.scale = 1; this.tried++; this.set(this.level - 1, false); this.say(`Grafika: ${NAMES[this.level].toLowerCase()} (za mało klatek)`); }
    } else if (this.good >= 5 && this.scale < this.top) { this.good = 0; this.scale = Math.min(this.top, this.scale + 0.08); this.push(); }
    else if (this.good >= 10 && !this.mobile && this.level === 1 && !this.tried) { this.good = 0; this.tried++; this.set(2, false); }
  }
}
