import * as THREE from 'three';
import { fieldStats } from './field';
import type { AutoQuality } from './quality';

/** Nazwa karty graficznej i informacja, czy przeglądarka rysuje bez akceleracji (procesorem). */
export function gpuInfo(r: THREE.WebGLRenderer) {
  const gl = r.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), name = String(x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return { name, software: /swiftshader|llvmpipe|software|basic render|softpipe/i.test(name) };
}

/** Panel diagnostyczny (F3 albo Ustawienia → Panel diagnostyczny): FPS, czas klatki, pamięć, obiekty. */
export class Diag {
  on = false; private el = document.createElement('div'); private cv = document.createElement('canvas'); private tx = document.createElement('pre');
  private t: number[] = []; private last = 0; private shown = 0; private cpu = 0; private gpu: ReturnType<typeof gpuInfo>; private calls = 0; private tris = 0;
  constructor(private r: THREE.WebGLRenderer, private q: AutoQuality, private extra: () => string[]) {
    this.gpu = gpuInfo(r); this.el.id = 'diag'; this.el.hidden = true; this.cv.width = 240; this.cv.height = 48; this.el.append(this.cv, this.tx); document.body.appendChild(this.el);
    // telefon: domyślnie dwie linijki, dotknięcie rozwija całość
    if (matchMedia('(max-width: 600px)').matches) this.el.classList.add('min'); this.el.onclick = () => { if (matchMedia('(max-width: 600px)').matches) this.el.classList.toggle('min'); this.shown = 0; };
    r.info.autoReset = false;
    addEventListener('keydown', (e) => { if (e.key === 'F3') { e.preventDefault(); this.toggle(); } });
    if (/[?&#]diag/.test(location.href)) this.toggle(true);
  }
  toggle(v = !this.on) { this.on = v; this.el.hidden = !v; this.t.length = 0; }
  /** begin/end obejmują całą pracę procesora w klatce. */
  begin() { this.r.info.reset(); this.c0 = performance.now(); } private c0 = 0;
  end(now: number) {
    const dt = now - this.last; this.last = now; if (!this.on) return;
    this.cpu += (performance.now() - this.c0 - this.cpu) * 0.1; if (dt < 1000) { this.t.push(dt); if (this.t.length > 240) this.t.shift(); }
    this.calls = this.r.info.render.calls; this.tris = this.r.info.render.triangles;
    if (now - this.shown < 400 || this.t.length < 5) return; this.shown = now;
    const s = [...this.t].sort((a, b) => a - b), avg = s.reduce((a, b) => a + b) / s.length, p99 = s[Math.min(s.length - 1, Math.floor(s.length * 0.99))], m = (performance as any).memory, f = fieldStats(), i = this.r.info, d = this.r.getDrawingBufferSize(new THREE.Vector2());
    if (this.el.classList.contains('min')) { this.tx.textContent = `FPS ${(1000 / avg).toFixed(0)}  najgorsze 1% ${p99.toFixed(0)} ms\n${(this.tris / 1e6).toFixed(2)} mln trójk.  dotknij: więcej`; return; }
    this.tx.textContent = [
      `FPS ${(1000 / avg).toFixed(0)}   klatka ${avg.toFixed(1)} ms   najgorsze 1% ${p99.toFixed(0)} ms`,
      `procesor ${this.cpu.toFixed(1)} ms   ${avg > 20 && this.cpu < avg * 0.5 ? 'ogranicza karta graficzna' : avg > 20 ? 'ogranicza procesor' : 'zapas mocy'}`,
      `draw calls ${this.calls}   trójkąty ${(this.tris / 1e6).toFixed(2)} mln`,
      `obraz ${d.x}×${d.y}   skala ${(this.q.scale * 100).toFixed(0)}%   grafika ${['prosta', 'średnia', 'pełna'][this.q.level]}${this.q.auto ? ' (auto)' : ''}`,
      `obiekty ${f.drawn} z ${f.total}   siatki ${i.memory.geometries}   tekstury ${i.memory.textures}   shadery ${i.programs?.length ?? 0}`,
      m ? `pamięć JS ${(m.usedJSHeapSize / 1048576).toFixed(0)} MB z ${(m.jsHeapSizeLimit / 1048576).toFixed(0)} MB` : 'pamięć JS: przeglądarka nie podaje',
      ...this.extra(), this.gpu.name.replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 64), ...(this.gpu.software ? ['UWAGA: brak akceleracji sprzętowej w przeglądarce'] : []),
    ].join('\n');
    const g = this.cv.getContext('2d')!; g.clearRect(0, 0, 240, 48); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(0, 48 - 16.7, 240, 1); g.fillRect(0, 48 - 33.3, 240, 1);
    this.t.forEach((v, k) => { g.fillStyle = v < 18 ? '#7fe0a0' : v < 34 ? '#ffd36a' : '#ff7b6b'; g.fillRect(k, 48 - Math.min(48, v), 1, Math.min(48, v)); });
  }
}
