import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { hullGeometry } from '../objects/yacht';
import { hitObstacle } from './colliders';
import { newState, step, telemetry, lookAhead, Helm, PROFILES, KN, L, B, D2R, TICK, LAND, clamp, wrap180, type BoatState, type CollisionWorld, type Profile, type Wind } from './sim';
import type { Ocean } from '../world/ocean';
import { PlayerYacht } from '../objects/playerYacht';
import { SailHud, loadPrefs, savePrefs, type HudKey } from './hud';

// Żeglowanie w świecie World: model jachtu, wejście gracza, kamery i HUD.
// Fizyka i asysty są w sim.ts (stały krok 60 Hz); tutaj stan jachtu jest tylko odczytywany i interpolowany do rysowania.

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

/** Kamery: 1 za rufą (orbita), 2 kokpit, 3 z zawietrznej burty, 4 z góry. */
export const CAMERAS = ['Za rufą', 'Kokpit', 'Burta', 'Z góry'] as const;
const START = { x: 150, z: -420, heading: 20 };      // otwarta woda na północ od Centrum Żeglarskiego
const smooth = (dt: number, k: number) => 1 - Math.exp(-dt * k);

export class Sailing {
  active = false;
  parked = false;
  readonly yacht = buildYacht();
  readonly model = new PlayerYacht();
  onEnterKey: (() => void) | null = null;
  state: BoatState;
  wind: Wind;
  assists = { ...PROFILES.casual };
  profile: Profile | null = 'casual';
  cam = 0;
  private prev: BoatState;
  private acc = 0;
  private helm = new Helm();
  private world: CollisionWorld;
  private keys = new Set<string>();
  private touch: Record<HudKey, boolean> = { left: false, right: false, in: false, out: false };
  private lastUser = 0;
  private saved: { min: number; max: number; ztc: boolean; maxPolar: number } | null = null;
  private hud: SailHud;
  /** Ster analogowy (pasek dotykowy) −1..1; null = nieużywany. */
  wheel: number | null = null;
  /** Cel wskazany na wodzie (dotknięcie): jacht trzyma kurs na ten punkt. */
  goal: { x: number; z: number } | null = null;
  private marker = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
  private att = { y: 0, p: 0, r: 0 };
  private look = { yaw: 0, pitch: -0.08, zoom: 1, drag: null as { x: number; y: number; id: number } | null };
  private camYaw = 0;
  private probeT = 0; private hudT = 0; private ahead: number | null = null;

  constructor(scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private controls: OrbitControls,
    private heightAt: (x: number, z: number) => number, private ocean: Ocean, private onChange: (sailing: boolean) => void) {
    this.yacht.root.visible = false; scene.add(this.yacht.root);
    this.model.load(this.yacht.heel).then(() => ocean.setHull(this.model.mask)).catch((e) => console.warn('jacht: zostaje prosty model', e));
    this.world = { land: heightAt, obstacle: hitObstacle };
    const p = loadPrefs();
    this.wind = { from: p.windFrom, tws: p.tws };
    if (p.profile) { this.profile = p.profile; this.assists = { ...PROFILES[p.profile] }; }
    this.state = newState(START.x, START.z, START.heading, this.wind); this.prev = { ...this.state };
    this.hud = new SailHud(this);
    addEventListener('keydown', (e) => this.onKey(e));
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => this.release());
    controls.addEventListener('start', () => (this.lastUser = performance.now() + 1e9));
    controls.addEventListener('end', () => (this.lastUser = performance.now()));
    this.marker.visible = false; this.marker.renderOrder = 5; this.marker.name = 'cel'; scene.add(this.marker);
    this.bindLook(); this.bindTap();
  }

  /** Krótkie dotknięcie albo klik w wodę: płyń w tamtą stronę (wymaga asysty kursu: Casual i Sport). */
  private bindTap() {
    const el = this.controls.domElement as HTMLElement; let d: { x: number; y: number; t: number } | null = null, multi = false; const ray = new THREE.Raycaster(), hit = new THREE.Vector3(), sea = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    el.addEventListener('pointerdown', (e) => { if (!e.isPrimary) { multi = true; return; } multi = false; d = e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
    el.addEventListener('pointerup', (e) => {
      const s = d; if (!e.isPrimary) return; d = null; if (!s || multi || !this.active || !this.assists.course || el.style.cursor === 'crosshair') return;
      if (performance.now() - s.t > 350 || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 9) return;
      ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), this.camera);
      if (!ray.ray.intersectPlane(sea, hit)) hit.copy(ray.ray.origin).addScaledVector(ray.ray.direction.setY(0).normalize(), 600).setY(0);
      this.steerTo(hit.x, hit.z);
    });
  }
  steerTo(x: number, z: number) {
    const s = this.state, dx = x - s.x, dz = z - s.z, r = Math.hypot(dx, dz); if (r < L) return;
    const k = Math.min(1, 700 / r); this.goal = { x: s.x + dx * k, z: s.z + dz * k }; this.helm.turn = null; this.hud.coach.event('steer');
    const off = Math.abs(wrap180(this.wind.from - (Math.atan2(dx, -dz) / D2R)));
    if (off < 44 && !s.engine) this.say('Tam prosto pod wiatr. Jacht popłynie najostrzej, jak może; co jakiś czas zrób Zwrot');
  }

  // ---------- wejście ----------
  private release() { this.keys.clear(); this.touch = { left: false, right: false, in: false, out: false }; }
  press(k: HudKey, on: boolean) { this.touch[k] = on; }

  private onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'enter') { if (e.repeat) return; e.preventDefault(); if (this.onEnterKey) this.onEnterKey(); else this.toggle(); return; }
    if (!this.active) return;
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's', ' '].includes(k)) e.preventDefault();
    this.keys.add(k);
    if (e.repeat) return;
    if (k === 'escape') this.exit();
    else if (k === 'm') this.setEngine(!this.state.engine);
    else if (k === ' ' && this.state.engine) this.state.throttle = 0;
    else if (k === 't') this.tack();
    else if (k === 'r') this.toggleAssist('trim');
    else if (k === 'f') this.toggleAssist('course');
    else if (k === 'c') this.setCamera(this.cam + 1);
    else if (k >= '1' && k <= '4') this.setCamera(+k - 1);
    else if (k === 'o') this.hud.toggleSettings();
    else if (k === 'backspace') { e.preventDefault(); this.restart(); }
  }

  /** Rozglądanie w kamerach własnych (kokpit, burta, z góry). */
  private bindLook() {
    const el = this.controls.domElement as HTMLElement, o = this.look;
    el.addEventListener('pointerdown', (e) => { if (this.ownsCamera && !o.drag) o.drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
    addEventListener('pointermove', (e) => {
      if (!o.drag || e.pointerId !== o.drag.id) return;
      o.yaw += (e.clientX - o.drag.x) * 0.005; o.pitch = clamp(o.pitch + (e.clientY - o.drag.y) * 0.004, -1.1, 0.9);
      o.drag.x = e.clientX; o.drag.y = e.clientY;
    });
    const up = (e: PointerEvent) => { if (o.drag?.id === e.pointerId) o.drag = null; };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { if (this.ownsCamera) o.zoom = clamp(o.zoom * Math.exp(e.deltaY * 0.001), 0.4, 6); }, { passive: true });
  }

  // ---------- polecenia (klawisze i HUD) ----------
  toggle() { if (this.active) this.exit(); else this.enter(); }
  landAt(x: number, z: number) { return this.heightAt(x, z); }
  get pos() { return { x: this.state.x, z: this.state.z }; }
  get engine() { return this.state.engine; }
  /** Dla kamer innych niż „za rufą” pętla główna nie wywołuje controls.update(). */
  get ownsCamera() { return this.active && this.cam !== 0; }

  setProfile(p: Profile) {
    this.profile = p; this.assists = { ...PROFILES[p] }; this.helm.reset();
    savePrefs({ profile: p }); this.hud.sync();
  }
  toggleAssist(k: keyof typeof PROFILES.casual) {
    this.assists[k] = !this.assists[k]; this.helm.reset();
    this.profile = (Object.keys(PROFILES) as Profile[]).find((p) => Object.entries(PROFILES[p]).every(([a, v]) => this.assists[a as 'trim'] === v)) ?? null;
    const name = { trim: 'Autotrym', course: 'Trzymanie kursu', noGo: 'Ochrona przed łopotem', shore: 'Ostrzeganie o brzegu' }[k];
    this.say(`${name}: ${this.assists[k] ? 'włączone' : 'wyłączone'}`); this.hud.sync();
  }
  setWind(from: number, tws: number) {
    this.wind.from = (from + 360) % 360; this.wind.tws = clamp(tws, 3, 24);
    savePrefs({ windFrom: this.wind.from, tws: this.wind.tws });
  }
  setCamera(i: number) {
    this.cam = i % CAMERAS.length; Object.assign(this.look, { yaw: 0, pitch: -0.08, zoom: 1, drag: null });
    this.controls.enabled = this.cam === 0; this.camYaw = this.state.heading * D2R;
    if (this.cam === 0 && this.active) this.chase();
    this.hud.sync();
  }
  tack() {
    this.goal = null; this.hud.coach.event('tack');
    if (this.state.engine) { this.say('Zwrot działa pod żaglami'); return; }
    this.helm.tack(this.state); this.say(Math.abs(wrap180(this.state.windFrom - this.state.heading)) < 100 ? 'Do zwrotu przez sztag!' : 'Do zwrotu przez rufę!');
  }
  setEngine(on: boolean) {
    this.state.engine = on; this.state.throttle = 0; this.helm.reset();
    const b = document.getElementById('btn-engine'); if (b) b.textContent = on ? '⛵ Żagle' : '⚙ Silnik';
    this.hud.sync();
    this.say(on ? 'Silnik włączony — żagle zwinięte. Gaz: ↑ / ↓' : 'Żagle postawione — silnik wyłączony');
  }
  /** Ratunek: powrót na otwartą wodę przy Centrum. */
  restart() { this.spawn(START.x, START.z, START.heading, 2.5 * KN); this.chase(); this.say('Jacht na pozycji startowej'); }

  /** Przeniesienie jachtu w dowolne miejsce na wodzie (tryb testowy). Zwraca false, jeśli to ląd. */
  placeAt(x: number, z: number) {
    if (this.heightAt(x, z) >= LAND) return false;
    if (!this.active) { this.enter({ x, z, heading: this.state.heading }); return true; }
    this.spawn(x, z, this.state.heading, 0); this.chase(); this.say('Jacht przeniesiony');
    return true;
  }

  private isFree(x: number, z: number) {
    for (const [dx, dz] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, -4], [4, -4], [-4, 4]]) {
      if (this.heightAt(x + dx, z + dz) >= LAND || hitObstacle(x + dx, z + dz, 1.5)) return false;
    }
    return true;
  }
  private spawn(x: number, z: number, heading: number, v: number) {
    outer: for (let r = 0; r < 160; r += 4) for (let k = 0; k < Math.max(1, r); k++) {
      const a = (k / Math.max(1, r)) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (this.isFree(px, pz)) { x = px; z = pz; break outer; }
    }
    const engine = this.state.engine;
    this.state = newState(x, z, heading, this.wind); this.state.v = v; this.state.engine = engine;
    this.prev = { ...this.state }; this.acc = 0; this.helm.reset(); this.goal = null; this.ocean.trail(null, 0); this.camYaw = heading * D2R;
  }
  private chase() {
    const s = this.state, [fx, fz] = this.fwd(), portrait = this.camera.aspect < 0.8 ? 1.3 : 1, r = 17.5 * portrait, a = 0.2;
    // lekko z zawietrznej strony osi: widać żagle, dziób i wodę przed jachtem
    const sx = -fx * Math.cos(a) - fz * Math.sin(a) * s.boomSide * -1, sz = -fz * Math.cos(a) + fx * Math.sin(a) * s.boomSide * -1;
    this.aim.set(s.x + fx * 1.5, 3.6, s.z + fz * 1.5); this.controls.target.copy(this.aim);
    this.camera.position.set(this.aim.x + sx * r, 6.2 * portrait, this.aim.z + sz * r);
  }
  private aim = new THREE.Vector3(); private yawRate = 0; private lastH = 0;

  enter(at?: { x: number; z: number; heading?: number }) {
    this.spawn(at?.x ?? START.x, at?.z ?? START.z, at?.heading ?? (at ? this.state.heading : START.heading), at ? 0 : 2.5 * KN);
    this.active = true; this.parked = false; this.yacht.root.visible = true;
    const c = this.controls;
    this.saved ??= { min: c.minDistance, max: c.maxDistance, ztc: c.zoomToCursor, maxPolar: c.maxPolarAngle };
    c.minDistance = 6; c.maxDistance = 160; c.zoomToCursor = false; c.maxPolarAngle = Math.PI * 0.47;
    c.stopListenToKeyEvents(); c.enabled = this.cam === 0;
    this.chase();
    if (this.cam === 0) c.update();
    this.hud.show(true);
    document.getElementById('place-name')!.textContent = 'Na wodzie';
    this.onChange(true);
  }

  /** keepBoat: jacht zostaje na wodzie (np. zejście na ląd) — można do niego wrócić. */
  exit(keepBoat = false) {
    if (!this.active) return;
    this.active = false; this.yacht.root.visible = keepBoat; this.parked = keepBoat; this.release();
    const c = this.controls;
    if (this.saved) { c.minDistance = this.saved.min; c.maxDistance = this.saved.max; c.zoomToCursor = this.saved.ztc; c.maxPolarAngle = this.saved.maxPolar; this.saved = null; }
    c.enabled = true; c.listenToKeyEvents(window);
    if (this.cam !== 0) this.chase();
    this.ocean.trail(null, 0); this.marker.visible = false; this.goal = null; this.wheel = null; if (!keepBoat) this.ocean.setBoat(0, 1e7, 0, 1, 0);
    this.hud.show(false);
    this.onChange(false);
  }

  private fwd(h = this.state.heading): [number, number] { return [Math.sin(h * D2R), -Math.cos(h * D2R)]; }
  say(t: string) { this.hud.toast(t); }

  // ---------- klatka ----------
  update(dt: number, time: number) {
    if (!this.active) return;
    const k = this.keys, T = this.touch, down = (...n: string[]) => n.some((x) => k.has(x));
    const user = {
      rudder: this.wheel ?? ((down('arrowright', 'd') || T.right ? 1 : 0) - (down('arrowleft', 'a') || T.left ? 1 : 0)),
      sheet: (down('arrowup', 'w') || T.in ? 1 : 0) - (down('arrowdown', 's') || T.out ? 1 : 0),
    };
    if (user.rudder) { this.goal = null; if (Math.abs(user.rudder) > 0.4) this.hud.coach.event('steer'); }
    if (this.goal) {
      // kurs na wskazany punkt; Helm sam pilnuje kąta martwego
      const dx = this.goal.x - this.state.x, dz = this.goal.z - this.state.z; if (Math.hypot(dx, dz) < 12 || !this.assists.course) this.goal = null; else if (!this.helm.turn) this.helm.hold = (Math.atan2(dx, -dz) / D2R + 360) % 360;
    }
    this.marker.visible = !!this.goal; if (this.goal) { this.marker.position.set(this.goal.x, this.ocean.waveAt(this.goal.x, this.goal.z) + 0.25, this.goal.z); this.marker.scale.setScalar(clamp(Math.hypot(this.goal.x - this.camera.position.x, this.goal.z - this.camera.position.z) / 70, 0.6, 6) * (1 + 0.08 * Math.sin(time * 4))); }
    if (user.sheet && this.assists.trim && !this.state.engine) this.toggleAssist('trim');     // ręczny szot wyłącza autotrym
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= TICK) {
      this.acc -= TICK; this.prev = { ...this.state };
      for (const e of step(this.state, this.helm.command(this.state, user, this.assists, this.wind), this.wind, this.world)) this.say(
        { tack: 'Zwrot przez sztag', gybe: 'Zwrot przez rufę — bom na drugiej burcie', shore: 'Brzeg! Odbijamy…', obstacle: 'Kolizja! Odbijamy…' }[e]);
    }
    // interpolacja między krokami symulacji (obraz płynny przy każdym FPS)
    const q = this.acc / TICK, a = this.prev, b = this.state, mix = (u: number, v: number) => u + (v - u) * q;
    const x = mix(a.x, b.x), z = mix(a.z, b.z), heading = a.heading + wrap180(b.heading - a.heading) * q;
    this.pose(x, z, heading, mix(a.heel, b.heel), mix(a.boom, b.boom), time, dt);
    const [fx, fz] = this.fwd(heading); this.ocean.trail({ x: x + fx * 1.2, z: z + fz * 1.2, speed: b.v }, dt); this.ocean.setBoat(x, z, fx, fz, clamp(Math.abs(b.v) / 3.4, 0, 1) * 0.9);
    this.moveCamera(x, z, heading, dt);
    if ((this.probeT -= dt) <= 0) { this.probeT = 0.4; this.ahead = this.assists.shore && b.v > 0.4 ? lookAhead(b, this.world, clamp(b.v * 14, 20, 60)) : null; }
    if ((this.hudT -= dt) <= 0) { this.hudT = 0.1; this.hud.update(b, telemetry(b), this.ahead); }
  }

  private pose(x: number, z: number, heading: number, heel: number, boom: number, time: number, dt: number) {
    const Y = this.yacht, s = this.state, O = this.ocean, [fx, fz] = this.fwd(heading), A = this.att, e = smooth(dt, 5);
    // jacht pływa na tych samych falach, które widać: dziób, rufa i burty czytają wysokość wody
    const w = (f: number, r: number) => O.waveAt(x + fx * f - fz * r, z + fz * f + fx * r), b0 = w(3.4, 0), st = w(-3.4, 0), rt = w(0, 1.4), lt = w(0, -1.4);
    A.y += ((b0 + st + rt + lt) / 4 * 0.85 - A.y) * e; A.p += (Math.atan2(b0 - st, 6.8) * 0.8 - A.p) * e; A.r += (Math.atan2(lt - rt, 2.8) * 0.35 - A.r) * e;
    Y.root.position.set(x, A.y, z);
    Y.root.rotation.set(0, -heading * D2R, 0);
    Y.heel.rotation.set(A.p + Math.min(0.02, s.v * 0.003), 0, heel * D2R + A.r, 'YXZ');
    this.model.pose({ boom, side: s.boomSide, flutter: s.flutter, engine: s.engine, load: clamp(s.tws / 18, 0, 1), time, dt });
    if (this.model.ready) return;
    Y.main.visible = Y.jibMesh.visible = Y.num.visible = !s.engine; Y.furled.visible = s.engine;
    const flap = s.flutter * (0.12 * Math.sin(time * 23) + 0.06 * Math.sin(time * 37));
    Y.boom.rotation.y = boom * D2R + flap * 0.15;
    Y.main.scale.x = s.boomSide * (1 - s.flutter * 0.7) + flap;
    Y.num.position.x = s.boomSide * 0.18; Y.num.rotation.y = s.boomSide > 0 ? Math.PI / 2 : -Math.PI / 2;
    const jibAng = Math.min(Math.abs(boom) * 0.85, 62) * Math.sign(boom);
    Y.jib.quaternion.setFromAxisAngle(Y.jibAxis, jibAng * D2R + flap * 0.2);
    Y.jibMesh.scale.x = s.boomSide * (1 - s.flutter * 0.7) + flap;
  }

  private moveCamera(x: number, z: number, heading: number, dt: number) {
    const c = this.controls, cam = this.camera, o = this.look, tgt = new THREE.Vector3(x, 2.2, z);
    this.yawRate += (wrap180(heading - this.lastH) / Math.max(dt, 1e-3) - this.yawRate) * smooth(dt, 3); this.lastH = heading;
    if (this.cam === 0) {
      // za rufą: punkt patrzenia wyprzedza jacht w stronę skrętu, kamera wraca za rufę, gdy gracz się nie rozgląda
      const [fx, fz] = this.fwd(heading), lead = clamp(this.yawRate * 0.12, -2.2, 2.2);
      const want = new THREE.Vector3(x + fx * 1.5 - fz * lead, 3.6 + this.att.y * 0.5, z + fz * 1.5 + fx * lead), d = want.clone().sub(this.aim);
      if (d.length() > 20) this.aim.copy(want); else { this.aim.x += d.x * smooth(dt, 9); this.aim.z += d.z * smooth(dt, 9); this.aim.y += d.y * smooth(dt, 2); }
      cam.position.add(this.aim.clone().sub(c.target)); c.target.copy(this.aim);
      if (performance.now() - this.lastUser > 2500) {
        const off = cam.position.clone().sub(this.aim), r = Math.hypot(off.x, off.z), cur = Math.atan2(off.x, off.z), back = Math.atan2(-fx, -fz) + 0.2 * this.state.boomSide;
        const na = cur + wrap180((back - cur) / D2R) * D2R * smooth(dt, 0.9 + Math.min(1.4, Math.abs(this.yawRate) * 0.1));
        cam.position.set(this.aim.x + Math.sin(na) * r, cam.position.y, this.aim.z + Math.cos(na) * r);
      }
      return;
    }
    c.target.copy(tgt);       // reszta świata (cienie, doczytywanie) śledzi punkt celu
    this.camYaw += wrap180(heading - this.camYaw / D2R) * D2R * smooth(dt, 2.5);
    if (this.cam === 1) {
      // kokpit: na nawietrznej burcie, przed sternikiem; głowa przechyla się tylko częściowo z jachtem
      this.yacht.root.updateMatrixWorld(true);
      cam.position.copy(this.yacht.heel.localToWorld(new THREE.Vector3(-this.state.boomSide * 0.95, this.model.ready ? 2.55 : 2.75, L * 0.36)));
      cam.up.set(0, 1, 0);
      const a = heading * D2R - o.yaw, p = o.pitch;
      cam.lookAt(cam.position.x + Math.sin(a) * Math.cos(p), cam.position.y + Math.sin(p), cam.position.z - Math.cos(a) * Math.cos(p));
      cam.rotateZ(this.yacht.heel.rotation.z * 0.35 * Math.cos(o.yaw));
    } else if (this.cam === 2) {
      const a = this.camYaw + this.state.boomSide * 1.9 - o.yaw, r = 20 * o.zoom * (cam.aspect < 0.8 ? 1.5 : 1);
      cam.position.set(x + Math.sin(a) * r, clamp(2.6 - o.pitch * 14, 1.2, 18), z - Math.cos(a) * r);
      cam.lookAt(x, 5, z);
    } else {
      const h = 95 * o.zoom;
      cam.position.set(x, h, z + h * 0.02); cam.lookAt(x, 0, z);
    }
  }
}
