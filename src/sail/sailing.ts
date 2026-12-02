import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { hullGeometry } from '../objects/yacht';
import { hitObstacle } from './colliders';

// Sterowanie jachtem: uproszczona, ale żeglarsko poprawna fizyka.
// Kurs w stopniach kompasowych (0 = północ = -z, 90 = wschód = +x). Wiatr „z” kierunku windFrom.
// Prędkość z biegunowej (martwy kąt ~40°, najszybciej półwiatr–baksztag), trym żagli szotami,
// przechył od siły bocznej, dryf, bezwładność, zwrot przez sztag i przez rufę (przerzucenie bomu).

const KN = 0.514444;             // m/s na węzeł
const L = 9.4, B = L * 0.33;     // jacht ~31 stóp
const D2R = Math.PI / 180;
const wrap180 = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

/** Biegunowa (ułamek prędkości wiatru) dla kąta do wiatru prawdziwego 0..180°. */
export function polar(twa: number) {
  const a = Math.abs(twa);
  const P: [number, number][] = [[0, 0], [32, 0], [36, 0.12], [40, 0.3], [45, 0.4], [52, 0.46], [70, 0.52], [90, 0.57], [110, 0.6], [130, 0.6], [150, 0.53], [180, 0.44]];
  for (let i = 1; i < P.length; i++) if (a <= P[i][0]) { const [a0, v0] = P[i - 1], [a1, v1] = P[i]; return v0 + (v1 - v0) * (a - a0) / (a1 - a0); }
  return 0.44;
}
/** Optymalny kąt bomu (od osi jachtu) dla danego kąta do wiatru. */
export const optSail = (twa: number) => THREE.MathUtils.clamp((Math.abs(twa) - 22) * 0.55, 4, 85);

function col(g: THREE.BufferGeometry, c: number) {
  const cc = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g;
}

/** Żagiel trójkątny z wybrzuszeniem (siatka u×v); hal = róg halsowy w (0,0,0), head = róg fału, clew = róg szotowy. */
function sailGeometry(head: THREE.Vector3, clew: THREE.Vector3, depth: number) {
  const NU = 8, NV = 10, pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const u = i / NU, v = j / NV;
    const p = clew.clone().multiplyScalar(u * (1 - v)).addScaledVector(head, v);
    const chord = clew.length() * (1 - v);
    p.x += depth * chord * 4 * u * (1 - u) * (1 - 0.3 * v);    // wybrzuszenie w +x (zawietrzna ustawiana skalą)
    pos.push(p.x, p.y, p.z);
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
    if (i + j < NU + NV) idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.computeVertexNormals(); return g;
}

function buildYacht() {
  const root = new THREE.Group(); root.name = 'moj-jacht';
  const heel = new THREE.Group(); root.add(heel);
  const free = 0.55 + L * 0.045, draft = 0.9 + L * 0.06;
  const { hull, deck, sheerAt } = hullGeometry({ L, B, free, draft });
  const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, side: THREE.DoubleSide });
  const hm = new THREE.Mesh(hull, hullMat); hm.castShadow = true; heel.add(hm);
  const parts: THREE.BufferGeometry[] = [];
  deck.deleteAttribute('uv'); parts.push(col(deck, 0xe9e2d2));
  const deckY = sheerAt(0.55);
  parts.push(col(new THREE.BoxGeometry(B * 0.6, 0.55, L * 0.34).toNonIndexed().translate(0, deckY + 0.25, -L * 0.05), 0xf4f4f2));
  parts.push(col(new THREE.BoxGeometry(B * 0.61, 0.16, L * 0.24).toNonIndexed().translate(0, deckY + 0.35, -L * 0.05), 0x1a2228));
  parts.push(col(new THREE.BoxGeometry(B * 0.62, 0.05, L * 0.24).toNonIndexed().translate(0, sheerAt(0.1) + 0.02, L * 0.29), 0xa68a62)); // kokpit (teak)
  parts.push(col(new THREE.BoxGeometry(0.12, draft * 0.75, L * 0.16).toNonIndexed().translate(0, -draft * 0.5, -L * 0.03), 0x2a2a2a));
  parts.push(col(new THREE.BoxGeometry(0.06, draft * 0.6, L * 0.07).toNonIndexed().translate(0, -draft * 0.35, L * 0.4), 0x2a2a2a));
  parts.push(col(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 16).toNonIndexed().rotateX(Math.PI / 2).translate(0, sheerAt(0.08) + 0.6, L * 0.37), 0x9aa0a4)); // koło sterowe
  // załoga: sternik i osoba przy szotach (kamizelki)
  for (const [x, z, c] of [[0, L * 0.42, 0xff6a00], [B * 0.25, L * 0.25, 0xd9473c]] as [number, number, number][]) {
    parts.push(col(new THREE.CapsuleGeometry(0.22, 0.6, 3, 8).toNonIndexed().translate(x, sheerAt(0.1) + 0.55, z), c));
    parts.push(col(new THREE.SphereGeometry(0.13, 10, 8).toNonIndexed().translate(x, sheerAt(0.1) + 1.12, z), 0xf1c9a5));
  }
  // maszt
  const mastZ = -L * 0.1, mastH = L * 1.35 + 1.2, mastTop = new THREE.Vector3(0, deckY + mastH, mastZ);
  parts.push(col(new THREE.CylinderGeometry(0.06, 0.09, mastH, 8).toNonIndexed().translate(0, deckY + mastH / 2, mastZ), 0xc9ccd0));
  parts.push(col(new THREE.TorusGeometry(B * 0.22, 0.025, 4, 10, Math.PI).toNonIndexed().rotateX(-Math.PI / 2).translate(0, sheerAt(0.95) + 0.6, -L * 0.42), 0xd6d9dc));
  const det = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }));
  det.castShadow = true; heel.add(det);
  // olinowanie stałe (sztag, achtersztag, wanty)
  const bow = new THREE.Vector3(0, sheerAt(1) + 0.1, -L * 0.48), stern = new THREE.Vector3(0, sheerAt(0) + 0.5, L * 0.5);
  const sh1 = new THREE.Vector3(B * 0.46, deckY, mastZ + 0.4), sh2 = new THREE.Vector3(-B * 0.46, deckY, mastZ + 0.4);
  const rig = new THREE.BufferGeometry().setFromPoints([mastTop, bow, mastTop, stern, mastTop, sh1, mastTop, sh2]);
  heel.add(new THREE.LineSegments(rig, new THREE.LineBasicMaterial({ color: 0x8c949a })));
  // grot na bomie (obraca się wokół masztu)
  const sailMat = new THREE.MeshStandardMaterial({ color: 0xf6f4ee, roughness: 0.75, side: THREE.DoubleSide });
  const boomY = deckY + 0.95, boomL = L * 0.45;
  const boom = new THREE.Group(); boom.position.set(0, boomY, mastZ); heel.add(boom);
  const boomMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, boomL, 8).rotateX(Math.PI / 2).translate(0, 0, boomL / 2), new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 0.5, roughness: 0.4 }));
  boomMesh.castShadow = true; boom.add(boomMesh);
  const main = new THREE.Mesh(sailGeometry(new THREE.Vector3(0, mastTop.y - boomY - 0.3, 0), new THREE.Vector3(0, 0.05, boomL), 0.09), sailMat);
  main.castShadow = true; boom.add(main);
  // fok: róg halsowy na dziobie, obrót wokół sztagu
  const jibTack = bow.clone().add(new THREE.Vector3(0, 0.25, 0.15));
  const jibHead = jibTack.clone().lerp(mastTop, 0.82);
  const jib = new THREE.Group(); jib.position.copy(jibTack); heel.add(jib);
  const jibAxis = jibHead.clone().sub(jibTack).normalize();
  const jibMesh = new THREE.Mesh(sailGeometry(jibHead.clone().sub(jibTack), new THREE.Vector3(0, 0.6, L * 0.4), 0.11), sailMat);
  jibMesh.castShadow = true; jib.add(jibMesh);
  // numer na grocie
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = '#1d3f7a'; g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.fillText('POL 19', 64, 46);
  const num = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  num.rotation.y = Math.PI / 2; num.position.set(0.02, (mastTop.y - boomY) * 0.55, boomL * 0.28); boom.add(num);
  // grot zwinięty na bomie (pod pokrowcem) — widoczny przy pracy na silniku
  const furled = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, boomL * 0.92, 10).rotateX(Math.PI / 2).translate(0, 0.2, boomL * 0.47), new THREE.MeshStandardMaterial({ color: 0x1f4f8a, roughness: 0.8 }));
  furled.visible = false; boom.add(furled);
  return { root, heel, boom, main, jib, jibMesh, jibAxis, num, furled };
}

export interface SailHud { speed: HTMLElement; course: HTMLElement; twa: HTMLElement; wind: HTMLElement; arrow: HTMLElement; trim: HTMLElement; trimBar: HTMLElement; trimOpt: HTMLElement }

export class Sailing {
  active = false;
  readonly yacht = buildYacht();
  // stan
  x = 0; z = 0; heading = 30; v = 0; vl = 0; heelDeg = 0; boom = 30; sheet = 30; rudder = 0;
  engine = false; throttle = 0;
  onEnterKey: (() => void) | null = null;
  parked = false;
  windFrom = 305; tws0 = 12; tws = 12; private wt = 0; private boomSide = 1; private flutter = 0;
  private keys = new Set<string>();
  private touch = { left: false, right: false, in: false, out: false };
  private lastUser = 0;
  private saved: { min: number; max: number; ztc: boolean; maxPolar: number } | null = null;
  private hud: SailHud;
  private toast: HTMLElement;
  private toastT = 0;
  private bump = 0;

  constructor(scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private controls: OrbitControls,
    private heightAt: (x: number, z: number) => number, private onChange: (sailing: boolean) => void) {
    this.yacht.root.visible = false; scene.add(this.yacht.root);
    this.hud = this.buildHud();
    this.toast = document.createElement('div'); this.toast.className = 'toast'; this.toast.hidden = true;
    document.getElementById('hud')!.appendChild(this.toast);
    addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (this.onEnterKey) this.onEnterKey(); else this.toggle(); return; }
      if (!this.active) return;
      if (e.key === 'Escape') { this.exit(); return; }
      if (e.key === 'm' || e.key === 'M') { this.setEngine(!this.engine); return; }
      if (e.key === ' ' && this.engine) { e.preventDefault(); this.throttle = 0; return; }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's', 'A', 'D', 'W', 'S'].includes(e.key)) { e.preventDefault(); this.keys.add(e.key.toLowerCase()); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
    controls.addEventListener('start', () => (this.lastUser = performance.now() + 1e9));
    controls.addEventListener('end', () => (this.lastUser = performance.now()));
  }

  private buildHud(): SailHud {
    const hud = document.getElementById('hud')!;
    const wrap = document.createElement('div'); wrap.id = 'sail-ui'; wrap.hidden = true;
    wrap.innerHTML = `
      <div class="sail-inst">
        <div class="inst-wind"><div class="wind-rose"><div class="wind-boat">⛵</div><div class="wind-arrow" id="sail-arrow"></div></div></div>
        <div class="inst-grid">
          <div><b id="sail-speed">0.0</b><small>kn</small><span>prędkość</span></div>
          <div><b id="sail-course">000°</b><span>kurs</span></div>
          <div><b id="sail-twa">0°</b><span>kąt do wiatru</span></div>
          <div><b id="sail-wind">12</b><small>kn</small><span>wiatr</span></div>
        </div>
        <div class="trim"><div class="trim-scale"><div class="trim-opt" id="sail-trim-opt"></div><div class="trim-bar" id="sail-trim-bar"></div></div><span id="sail-trim">trym</span></div>
      </div>
      <div class="sail-pad left">
        <button class="pad" data-k="left" aria-label="ster w lewo">◀</button>
        <button class="pad" data-k="right" aria-label="ster w prawo">▶</button>
      </div>
      <div class="sail-pad right">
        <button class="pad" data-k="in" aria-label="wybierz szoty">⤓<small>wybierz</small></button>
        <button class="pad" data-k="out" aria-label="luzuj szoty">⤒<small>luzuj</small></button>
      </div>`;
    hud.appendChild(wrap);
    wrap.querySelectorAll<HTMLButtonElement>('.pad').forEach((b) => {
      const k = b.dataset.k as keyof Sailing['touch'];
      const on = (e: Event) => { e.preventDefault(); this.touch[k] = true; b.classList.add('on'); };
      const off = () => { this.touch[k] = false; b.classList.remove('on'); };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    // przycisk Płyń / Wyjdź
    const top = hud.querySelector('.top')!;
    const btn = document.createElement('button'); btn.id = 'btn-sail'; btn.className = 'btn'; btn.textContent = '⛵ Płyń';
    btn.title = 'Wsiądź do jachtu przy Centrum Żeglarskim (Enter)';
    btn.onclick = () => this.toggle();
    const portsBtn = document.getElementById('btn-ports')!;
    const grp = document.createElement('div'); grp.className = 'top-btns'; top.insertBefore(grp, portsBtn); grp.append(btn, portsBtn);
    const $ = (id: string) => document.getElementById(id)!;
    return { speed: $('sail-speed'), course: $('sail-course'), twa: $('sail-twa'), wind: $('sail-wind'), arrow: $('sail-arrow'), trim: $('sail-trim'), trimBar: $('sail-trim-bar'), trimOpt: $('sail-trim-opt') };
  }

  toggle() { if (this.active) this.exit(); else this.enter(); }

  setEngine(on: boolean) {
    this.engine = on; this.throttle = 0;
    const b = document.getElementById('btn-engine'); if (b) b.textContent = on ? '⛵ Żagle' : '⚙ Silnik';
    document.querySelectorAll<HTMLElement>('#sail-ui .pad[data-k=in] small').forEach((e) => (e.textContent = on ? 'gaz +' : 'wybierz'));
    document.querySelectorAll<HTMLElement>('#sail-ui .pad[data-k=out] small').forEach((e) => (e.textContent = on ? 'gaz −' : 'luzuj'));
    this.say(on ? 'Silnik włączony — żagle zwinięte' : 'Żagle postawione — silnik wyłączony');
  }

  /** Przeniesienie jachtu w dowolne miejsce na wodzie (tryb testowy). Zwraca false, jeśli to ląd. */
  placeAt(x: number, z: number) {
    if (this.heightAt(x, z) >= -0.6) return false;
    if (!this.active) { this.enter({ x, z, heading: this.heading }); return true; }
    const dx = x - this.x, dz = z - this.z;
    this.x = x; this.z = z; this.v = 0; this.vl = 0;
    this.camera.position.x += dx; this.camera.position.z += dz; this.controls.target.x += dx; this.controls.target.z += dz;
    this.say('Jacht przeniesiony');
    return true;
  }
  get pos() { return { x: this.x, z: this.z }; }

  /** Start: przy pomoście Centrum Żeglarskiego, na wolnej wodzie, dziobem ku jezioru. */
  enter(at?: { x: number; z: number; heading?: number }) {
    const free = (x: number, z: number) => {
      for (const [dx, dz] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, -4], [4, -4], [-4, 4]]) {
        if (this.heightAt(x + dx, z + dz) >= -0.6 || hitObstacle(x + dx, z + dz, 1.5)) return false;
      }
      return true;
    };
    const cx0 = at?.x ?? 112, cz0 = at?.z ?? -150;
    let sx = cx0, sz = cz0;
    outer: for (let r = 0; r < 160; r += 4) for (let k = 0; k < Math.max(1, r); k++) {
      const a = (k / Math.max(1, r)) * Math.PI * 2, x = cx0 + Math.cos(a) * r, z = cz0 + Math.sin(a) * r;
      if (free(x, z)) { sx = x; sz = z; break outer; }
    }
    this.x = sx; this.z = sz; this.heading = at?.heading ?? (at ? this.heading : 20); this.v = at ? 0 : 1.2 * KN; this.vl = 0; this.heelDeg = 0;
    const twa = wrap180(this.windFrom - this.heading); this.sheet = optSail(twa); this.boom = this.sheet; this.boomSide = -Math.sign(twa) || 1;
    this.active = true; this.yacht.root.visible = true;
    const c = this.controls;
    this.saved = { min: c.minDistance, max: c.maxDistance, ztc: c.zoomToCursor, maxPolar: c.maxPolarAngle };
    c.minDistance = 6; c.maxDistance = 160; c.zoomToCursor = false; c.maxPolarAngle = Math.PI * 0.47;
    c.stopListenToKeyEvents();
    const f = this.fwd();
    c.target.set(this.x, 2.2, this.z);
    this.camera.position.set(this.x - f[0] * 24, 8, this.z - f[1] * 24);
    c.update();
    document.getElementById('sail-ui')!.hidden = false;
    document.getElementById('btn-sail')!.textContent = 'Wyjdź';
    document.getElementById('hint')!.style.opacity = '1';
    document.getElementById('hint')!.textContent = matchMedia('(pointer: coarse)').matches
      ? '◀ ▶ ster · wybierz / luzuj — szoty · przeciągnij — rozglądanie'
      : '← → ster · ↑ wybierz / ↓ luzuj szoty · M — silnik · Enter — wyjdź · mysz — rozglądanie';
    setTimeout(() => (document.getElementById('hint')!.style.opacity = '0'), 9000);
    document.getElementById('place-name')!.textContent = 'Na wodzie';
    document.getElementById('place-sub')!.textContent = `wiatr z ${Math.round(this.windFrom)}° (NW), ${this.tws0} kn`;
    this.onChange(true);
  }

  /** keepBoat: jacht zostaje na wodzie (np. zejście na ląd) — można do niego wrócić. */
  exit(keepBoat = false) {
    if (!this.active) return;
    this.active = false; this.yacht.root.visible = keepBoat; this.parked = keepBoat; this.keys.clear();
    const c = this.controls;
    if (this.saved) { c.minDistance = this.saved.min; c.maxDistance = this.saved.max; c.zoomToCursor = this.saved.ztc; c.maxPolarAngle = this.saved.maxPolar; }
    c.listenToKeyEvents(window);
    document.getElementById('sail-ui')!.hidden = true;
    document.getElementById('btn-sail')!.textContent = '⛵ Płyń';
    this.onChange(false);
  }

  private fwd(): [number, number] { const h = this.heading * D2R; return [Math.sin(h), -Math.cos(h)]; }

  private say(t: string) { this.toast.textContent = t; this.toast.hidden = false; this.toastT = 2.2; }

  update(dt: number, time: number) {
    if (!this.active) return;
    dt = Math.min(dt, 0.1);
    // wiatr: lekkie szkwały i skręty
    this.wt += dt;
    this.tws = this.tws0 * (1 + 0.12 * Math.sin(this.wt * 0.21) + 0.07 * Math.sin(this.wt * 0.73 + 1.3));
    const wf = this.windFrom + 4 * Math.sin(this.wt * 0.05) + 1.5 * Math.sin(this.wt * 0.31);
    // sterowanie
    const k = this.keys, T = this.touch;
    const left = k.has('arrowleft') || k.has('a') || T.left, right = k.has('arrowright') || k.has('d') || T.right;
    const want = (right ? 1 : 0) - (left ? 1 : 0);
    this.rudder += (want - this.rudder) * Math.min(1, dt * (want ? 3.5 : 5));
    const sIn = k.has('arrowup') || k.has('w') || T.in, sOut = k.has('arrowdown') || k.has('s') || T.out;
    if (this.engine) {
      if (sIn) this.throttle = Math.min(1, this.throttle + 0.6 * dt);
      if (sOut) this.throttle = Math.max(-1, this.throttle - 0.6 * dt);
    } else {
      if (sIn) this.sheet = Math.max(3, this.sheet - 28 * dt);
      if (sOut) this.sheet = Math.min(88, this.sheet + 28 * dt);
    }
    // skręt: zależny od prędkości (bez prędkości ster nie działa)
    const sp = Math.abs(this.v) / KN;
    const wash = this.engine ? Math.abs(this.throttle) * 2.5 : 0;   // strumień zaśrubowy: ster działa też w miejscu
    const rate = 22 * this.rudder * Math.min(1, 0.25 + (sp + wash) / 3.5) * (this.v < -0.8 * KN ? -1 : 1);   // ster odwrotnie dopiero przy wyraźnym biegu wstecz
    const prevTwa = wrap180(wf - this.heading);
    // w łopocie bez prędkości wiatr spycha dziób na jedną z burt (jacht sam „odpada”)
    const irons = !this.engine && Math.abs(prevTwa) < 34 ? Math.max(0, 1 - sp / 2) * (1 - Math.abs(this.rudder)) : 0;
    const fall = -Math.sign(prevTwa || 1) * 5 * irons;
    this.heading = (this.heading + (rate + fall) * dt + 360) % 360;
    const twa = wrap180(wf - this.heading), atwa = Math.abs(twa);
    // strona żagli: zawsze po zawietrznej; przerzucenie przy przejściu linii wiatru (zwrot przez sztag / rufę)
    const side = -Math.sign(twa) || this.boomSide;
    if (side !== this.boomSide && !this.engine) {
      if (atwa > 120 || Math.abs(prevTwa) > 120) this.say('Zwrot przez rufę — bom przeleciał na drugą burtę!');
      else this.say('Zwrot przez sztag');
      this.boomSide = side;
    }
    // bom: szot ogranicza kąt; żagiel nie wychodzi dalej niż linia wiatru (łopocze)
    const free = Math.max(0, atwa - 8);
    const target = this.engine ? 0 : Math.min(this.sheet, free, 88);
    this.boom += (target * this.boomSide - this.boom) * Math.min(1, dt * (Math.abs(target * this.boomSide - this.boom) > 60 ? 6 : 2.5));
    // sprawność trymu
    const opt = optSail(twa);
    let eff: number;
    const luff = this.sheet > opt + 12 || free < 6;
    if (this.engine) eff = 0;
    else if (atwa < 32) eff = 0;                                        // w łopocie (martwy kąt)
    else if (this.sheet > opt) eff = Math.max(0.05, 1 - Math.pow((this.sheet - opt) / 22, 2));   // za luźno — żagiel łopocze
    else eff = Math.max(0.2, 1 - Math.pow((opt - this.sheet) / 30, 2));                         // przebrany — hamuje i przechyla
    const over = this.sheet < opt - 6 ? Math.min(1, (opt - this.sheet - 6) / 25) : 0;
    this.flutter = !this.engine && (luff || atwa < 34) ? 1 : Math.max(0, this.flutter - dt * 2);
    // prędkość z biegunowej, bezwładność
    const hullSpeed = 7.4;
    const vt = this.engine ? (this.throttle >= 0 ? this.throttle * 6.5 : this.throttle * 3.2) * KN : hullSpeed * Math.tanh((polar(twa) * this.tws * eff) / hullSpeed) * KN;
    const acc = this.engine ? 0.35 : vt > this.v ? 0.22 : atwa < 34 ? 0.2 : 0.12;
    this.v += (vt - this.v) * Math.min(1, dt * acc);
    // opór steru przy mocnym wychyleniu
    this.v *= 1 - Math.abs(this.rudder) * 0.06 * dt;
    // przechył: siła boczna rośnie na ostrych kursach, z siłą wiatru i przy przebranym żaglu
    const side_f = atwa < 34 ? 0.1 : atwa < 100 ? 1 - (atwa - 40) / 120 : Math.max(0, (180 - atwa) / 160);
    const heelT = this.engine ? 0 : THREE.MathUtils.clamp(26 * Math.pow(this.tws / 16, 1.4) * side_f * (0.4 + 0.6 * eff + 0.5 * over), 0, 32) * (-this.boomSide);
    this.heelDeg += (heelT - this.heelDeg) * Math.min(1, dt * 1.2);
    // dryf (znoszenie) na zawietrzną: większy na ostrych kursach i przy małej prędkości
    const leewayT = this.engine ? -Math.sin(twa * D2R) * 0.08 * this.tws / 12 * KN : (atwa < 34 ? 0.25 : (0.06 + 0.1 * side_f) * (0.4 + 0.6 * Math.min(1, sp / 4))) * this.tws / 12 * KN * (this.boomSide);
    this.vl += (leewayT * Math.max(0.5, 1 - sp / 10) - this.vl) * Math.min(1, dt * 0.8);
    // ruch (boczny wektor: na prawą burtę = (-fz, fx))
    const [fx, fz] = this.fwd(), sx = -fz, sz = fx;
    let nx = this.x + (fx * this.v + sx * this.vl) * dt, nz = this.z + (fz * this.v + sz * this.vl) * dt;
    // kolizje: brzeg (heightAt), pomosty, statki, jachty przy pomostach
    const probes: [number, number][] = [[0.46, 0], [0.2, 0.42], [0.2, -0.42], [-0.25, 0.45], [-0.25, -0.45], [-0.48, 0]];
    let hit: string | null = null, hnx = 0, hnz = 0;
    for (let it = 0; it < 3; it++) {
      let moved = false;
      for (const [a, b] of probes) {
        const px = nx + fx * L * a + sx * B * b, pz = nz + fz * L * a + sz * B * b;
        if (this.heightAt(px, pz) >= -0.6) {
          // normalna z gradientu terenu — wypchnij w stronę wody
          const e = 1.5, gx = this.heightAt(px + e, pz) - this.heightAt(px - e, pz), gz = this.heightAt(px, pz + e) - this.heightAt(px, pz - e);
          const gl = Math.hypot(gx, gz) || 1;
          nx -= gx / gl * 0.6; nz -= gz / gl * 0.6; hnx -= gx / gl; hnz -= gz / gl; hit = 'brzeg'; moved = true;
        } else {
          const o = hitObstacle(px, pz, 0.35);
          if (o) { nx += o.nx * o.depth; nz += o.nz * o.depth; hnx += o.nx; hnz += o.nz; hit = 'przeszkoda'; moved = true; }
        }
      }
      if (!moved) break;
    }
    if (hit) {
      if (this.bump <= 0 && Math.abs(this.v) > 0.6 * KN) this.say(hit === 'brzeg' ? 'Uwaga — mielizna / brzeg!' : 'Kolizja! Odbijamy…');
      this.bump = 0.8;
      // odbicie: lekko do tyłu, a dziób odchodzi od przeszkody (jak odepchnięcie bosakiem) — da się odpłynąć
      const along = fx * hnx + fz * hnz;                    // < 0: przeszkoda przed dziobem
      if (along < 0.2) this.v = -Math.max(0.5 * KN, Math.abs(this.v) * 0.3);
      const turn = Math.sign(fx * hnz - fz * hnx) || 1;     // obrót w stronę normalnej
      if (Math.abs(this.rudder) < 0.3) this.heading = (this.heading + turn * 25 * dt + 360) % 360;
      this.vl *= 0.3;
    }
    this.bump -= dt;
    this.x = nx; this.z = nz;
    // model
    const Y = this.yacht;
    const bob = 0.05 * Math.sin(time * 1.4) + 0.03 * Math.sin(time * 2.3 + 1);
    Y.root.position.set(this.x, bob, this.z);
    Y.root.rotation.set(0, -this.heading * D2R, 0);
    Y.heel.rotation.set(0.012 * Math.sin(time * 1.1) - Math.min(0.03, this.v * 0.004), 0, this.heelDeg * D2R, 'YXZ');
    Y.main.visible = Y.jibMesh.visible = Y.num.visible = !this.engine; Y.furled.visible = this.engine;
    const flap = this.flutter * (0.12 * Math.sin(time * 23) + 0.06 * Math.sin(time * 37));
    Y.boom.rotation.y = this.boom * D2R + flap * 0.15;
    Y.main.scale.x = this.boomSide * (1 - this.flutter * 0.7) + flap;
    Y.num.position.x = this.boomSide * 0.18; Y.num.rotation.y = this.boomSide > 0 ? Math.PI / 2 : -Math.PI / 2;
    const jibAng = Math.min(Math.abs(this.boom) * 0.85, 62) * Math.sign(this.boom);
    Y.jib.quaternion.setFromAxisAngle(Y.jibAxis, jibAng * D2R + flap * 0.2);
    Y.jibMesh.scale.x = this.boomSide * (1 - this.flutter * 0.7) + flap;
    // kamera: podąża za jachtem, wraca za rufę, gdy użytkownik się nie rozgląda
    const c = this.controls, cam = this.camera;
    const tgt = new THREE.Vector3(this.x, 2.2, this.z), d = tgt.clone().sub(c.target);
    c.target.copy(tgt); cam.position.add(d);
    if (performance.now() - this.lastUser > 2500) {
      const off = cam.position.clone().sub(tgt);
      const r = Math.hypot(off.x, off.z), cur = Math.atan2(off.x, off.z), want2 = Math.atan2(-fx, -fz);
      const diff = wrap180((want2 - cur) / D2R) * D2R;
      const na = cur + diff * Math.min(1, dt * 0.8);
      cam.position.set(tgt.x + Math.sin(na) * r, cam.position.y, tgt.z + Math.cos(na) * r);
    }
    // HUD
    const H = this.hud;
    H.speed.textContent = (Math.max(0, this.v) / KN).toFixed(1);
    H.course.textContent = String(Math.round(this.heading) % 360).padStart(3, '0') + '°';
    H.twa.textContent = Math.round(atwa) + '° ' + (twa > 0 ? 'PB' : 'LB');
    H.twa.title = twa > 0 ? 'wiatr z prawej burty' : 'wiatr z lewej burty';
    H.wind.textContent = this.tws.toFixed(0);
    H.arrow.style.transform = `rotate(${twa + 180}deg)`;     // strzałka: skąd wieje względem dziobu (dziób = góra)
    const tr = this.engine ? `silnik: ${this.throttle > 0.02 ? 'naprzód' : this.throttle < -0.02 ? 'wstecz' : 'luz'} ${Math.round(Math.abs(this.throttle) * 100)}% (↑/↓, spacja = luz)` : atwa < 34 ? 'w łopocie — odpadnij!' : this.sheet > opt + 6 ? 'za luźno — wybierz ↑' : this.sheet < opt - 6 ? 'przebrany — luzuj ↓' : 'trym dobry';
    H.trim.textContent = tr;
    H.trim.className = this.engine ? 'ok' : atwa < 34 || Math.abs(this.sheet - opt) > 12 ? 'bad' : Math.abs(this.sheet - opt) > 6 ? 'warn' : 'ok';
    H.trimBar.style.left = this.engine ? ((this.throttle + 1) / 2 * 100) + '%' : (this.sheet / 90 * 100) + '%';
    H.trimOpt.style.left = this.engine ? '50%' : (opt / 90 * 100) + '%';
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toast.hidden = true; }
  }
}
