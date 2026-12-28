import * as THREE from 'three';
import type { Pipeline } from './pipeline';

/** Poziom grafiki: pełna (AO, odbicia, gęste piksele), średnia (pełny potok, 1 piksel), prosta. Automat schodzi niżej, gdy brakuje klatek. */
const NAMES = ['Prosta', 'Średnia', 'Pełna'];
export class AutoQuality {
  level: number;
  fps = 0;
  private auto = true; private t0 = 0; private n = 0; private low = 0; private last = 0;
  private btns: HTMLButtonElement[] = [];
  private readonly maxRatio: number;

  constructor(private renderer: THREE.WebGLRenderer, pipeline: Pipeline, private setPipeline: (on: boolean) => void, private refit: () => void, private say: (t: string) => void) {
    this.level = pipeline.enabled ? 2 : 0; this.maxRatio = renderer.getPixelRatio();
  }
  set(l: number, manual = true) {
    this.level = Math.max(0, Math.min(2, l)); if (manual) this.auto = false;
    this.renderer.setPixelRatio(this.level === 2 ? this.maxRatio : Math.min(this.maxRatio, 1)); this.setPipeline(this.level > 0); this.refit();
    this.low = 0; this.n = 0; this.t0 = 0; this.mark();
  }
  buttons(host: HTMLElement) {
    this.btns = NAMES.map((name, i) => { const b = document.createElement('button'); b.textContent = name; b.onclick = () => this.set(i); host.appendChild(b); return b; });
    this.mark();
  }
  private mark() { this.btns.forEach((b, i) => b.classList.toggle('on', i === this.level)); }
  /** Wywoływane co klatkę podczas żeglugi: średnia z 2 s; trzy słabe okna z rzędu obniżają poziom. */
  tick(now: number) {
    if (now - this.last > 1000) { this.t0 = now; this.n = 0; }       // powrót do karty lub przerwa: licz od nowa
    this.last = now; this.n++;
    if (now - this.t0 < 2000) return;
    this.fps = this.n * 1000 / (now - this.t0); this.t0 = now; this.n = 0;
    this.low = this.fps < 28 ? this.low + 1 : 0;
    if (this.auto && this.low >= 3 && this.level > 0) { this.set(this.level - 1, false); this.say(`Grafika: ${NAMES[this.level].toLowerCase()} (za mało klatek)`); }
  }
}
