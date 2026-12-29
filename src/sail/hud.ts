import type { Sailing } from './sailing';
import { CAMERAS } from './sailing';
import { Coach } from './coach';
import { optSail, NO_GO, L, D2R, LAND, PROFILES, type BoatState, type Telemetry, type Profile } from './sim';

// HUD żeglugi: przyrządy, minimapa, przyciski i ustawienia. Tylko czyta stan; zmiany idą przez metody Sailing.

export type HudKey = 'left' | 'right' | 'in' | 'out';
export interface Prefs { profile: Profile | null; windFrom: number; tws: number }
const KEY = 'regatta.playable01';
export function loadPrefs(): Prefs {
  const d: Prefs = { profile: 'casual', windFrom: 305, tws: 12 };
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (j.profile in PROFILES) d.profile = j.profile;
    if (Number.isFinite(j.windFrom)) d.windFrom = ((j.windFrom % 360) + 360) % 360;
    if (Number.isFinite(j.tws)) d.tws = Math.max(3, Math.min(24, j.tws));
  } catch { /* brak dostępu albo uszkodzony zapis: wartości domyślne */ }
  return d;
}
export function savePrefs(p: Partial<Prefs>) { try { localStorage.setItem(KEY, JSON.stringify({ ...loadPrefs(), ...p })); } catch { /* bez zapisu */ } }

const deg3 = (a: number) => String(Math.round(a + 360) % 360).padStart(3, '0') + '°';
const side = (a: number) => `${Math.round(Math.abs(a))}° ${a > 0 ? 'PB' : 'LB'}`;
const ASSISTS = { trim: ['Autotrym', 'szoty same ustawiają się do wiatru'], course: ['Trzymanie kursu', 'po puszczeniu steru jacht płynie prosto'], noGo: ['Ochrona przed łopotem', 'sam odpada, gdy kurs jest za ostry'], shore: ['Ostrzeganie o brzegu', 'odległość do przeszkody przed dziobem'] } as const;
export const PROFILE_INFO: Record<Profile, [string, string]> = {
  casual: ['Casual', 'Ty wybierasz kierunek, trym i ochrona przed łopotem działają same.'],
  sport: ['Sport', 'Sam pracujesz szotami. Jacht trzyma kurs po puszczeniu steru.'],
  pro: ['Pro', 'Bez asyst: ster, szoty i wiatr w Twoich rękach.'],
};

export class SailHud {
  private root: HTMLElement;
  private toastEl: HTMLElement;
  private toastTimer = 0;
  private map: MiniMap;
  readonly coach: Coach;
  private $ = (id: string) => document.getElementById(id)!;

  constructor(private sail: Sailing) {
    const hud = this.$('hud'), top = hud.querySelector('.top')!;
    const w = this.root = document.createElement('div'); w.id = 'sail-ui'; w.hidden = true;
    w.innerHTML = `
      <div class="sail-inst">
        <div class="inst-wind"><div class="wind-rose" title="Niebieska strzałka: wiatr prawdziwy. Żółta: pozorny. Dziób na górze."><i class="nogo"></i><div class="wind-boat"></div><div class="wind-arrow" id="sail-arrow"></div><div class="wind-arrow app" id="sail-arrow-app"></div></div>
          <div class="inst-main"><b id="sail-speed">0.0</b><small>kn</small><span>prędkość</span></div></div>
        <div class="inst-grid">
          <div><b id="sail-course">000°</b><span>kurs</span></div>
          <div><b id="sail-twa">0°</b><span>kąt do wiatru</span></div>
          <div><b id="sail-wind">12</b><small>kn</small><span>wiatr</span></div>
          <div><b id="sail-aws">12</b><small>kn</small><span>wiatr pozorny</span></div>
          <div><b id="sail-vmg">0.0</b><small>kn</small><span>VMG</span></div>
          <div><b id="sail-heel">0°</b><span>przechył</span></div>
        </div>
        <div class="trim"><div class="trim-scale"><div class="trim-opt" id="sail-trim-opt"></div><div class="trim-bar" id="sail-trim-bar"></div></div><span id="sail-trim">trym</span></div>
      </div>
      <button class="minimap" id="sail-map" aria-label="Minimapa, zmień skalę"><canvas width="300" height="300"></canvas><span id="sail-map-scale"></span></button>
      <div class="ahead" id="sail-ahead" hidden></div>
      <div class="coach" id="sail-coach" hidden></div>
      <div class="wheel" id="sail-wheel" role="slider" aria-label="Ster" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0"><span>◀</span><i></i><b id="sail-knob"></b><span>▶</span></div>
      <div class="sail-acts">
        <button class="act" id="act-tack">Zwrot</button>
        <button class="act" id="act-trim">Autotrym</button>
        <button class="act" id="act-course">Kurs</button>
        <button class="act" id="act-cam">Kamera</button>
        <button class="act" id="act-set" aria-expanded="false">Ustawienia</button>
      </div>
      <div class="sail-pad right">
        <button class="pad" data-k="in" aria-label="wybierz szoty albo dodaj gazu">⤓<small>wybierz</small></button>
        <button class="pad" data-k="out" aria-label="luzuj szoty albo ujmij gazu">⤒<small>luzuj</small></button>
      </div>
      <div class="sail-set panel" id="sail-set" hidden></div>`;
    hud.appendChild(w);
    this.toastEl = document.createElement('div'); this.toastEl.className = 'toast'; this.toastEl.hidden = true; this.toastEl.setAttribute('role', 'status'); hud.appendChild(this.toastEl);
    w.querySelectorAll<HTMLButtonElement>('.pad').forEach((b) => {
      const k = b.dataset.k as HudKey;
      const set = (on: boolean) => { sail.press(k, on); b.classList.toggle('on', on); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* zdarzenie bez wskaźnika */ } set(true); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(t, () => set(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    this.coach = new Coach(this.$('sail-coach'), matchMedia('(pointer: coarse)').matches);
    this.bindWheel(this.$('sail-wheel'));
    this.$('act-tack').onclick = () => sail.tack();
    this.$('act-trim').onclick = () => sail.toggleAssist('trim');
    this.$('act-course').onclick = () => sail.toggleAssist('course');
    this.$('act-cam').onclick = () => sail.setCamera(sail.cam + 1);
    this.$('act-set').onclick = () => this.toggleSettings();
    // klik nie zostawia fokusu na przycisku: spacja i Enter należą do sterowania
    hud.addEventListener('click', (e) => { if ((e as PointerEvent).detail) (e.target as HTMLElement).closest('button')?.blur(); });
    this.map = new MiniMap(w.querySelector('canvas')!, this.$('sail-map-scale'));
    this.$('sail-map').onclick = () => this.map.next();
    this.buildSettings();
    // przyciski górne: Płyń + Porty
    const btn = document.createElement('button'); btn.id = 'btn-sail'; btn.className = 'btn'; btn.textContent = '⛵ Płyń'; btn.title = 'Wsiądź na jacht (Enter)';
    const ports = this.$('btn-ports'), grp = document.createElement('div'); grp.className = 'top-btns'; top.insertBefore(grp, ports); grp.append(btn, ports);
    this.sync();
  }

  /** Ster analogowy: im dalej od środka, tym mocniejszy skręt; po puszczeniu wraca do zera. */
  private bindWheel(w: HTMLElement) {
    let id = -1; const set = (e: PointerEvent) => { const r = w.getBoundingClientRect(), v = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / (r.width * 0.36))); this.sail.wheel = Math.abs(v) < 0.08 ? 0 : Math.sign(v) * Math.pow(Math.abs(v), 1.2); };
    w.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; try { w.setPointerCapture(id); } catch { /* zdarzenie bez wskaźnika */ } set(e); w.classList.add('on'); });
    w.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) w.addEventListener(t, (e) => { if (e.pointerId !== id) return; id = -1; this.sail.wheel = null; w.classList.remove('on'); });
    w.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private buildSettings() {
    const s = this.sail, el = this.$('sail-set');
    el.innerHTML = `
      <h2>Ustawienia</h2>
      <div class="seg" role="group" aria-label="Poziom">${(Object.keys(PROFILES) as Profile[]).map((p) => `<button data-p="${p}">${PROFILE_INFO[p][0]}</button>`).join('')}</div>
      ${(Object.keys(ASSISTS) as (keyof typeof ASSISTS)[]).map((k) => `<label class="tgl"><input type="checkbox" data-a="${k}"><span>${ASSISTS[k][0]}<small>${ASSISTS[k][1]}</small></span></label>`).join('')}
      <label class="rng">Wiatr z kierunku <output id="set-dir-o"></output><input id="set-dir" type="range" min="0" max="355" step="5"></label>
      <label class="rng">Siła wiatru <output id="set-tws-o"></output><input id="set-tws" type="range" min="3" max="24" step="1"></label>
      <div class="seg" role="group" aria-label="Grafika" id="set-gfx"></div>
      <button class="wide" id="set-diag">Panel diagnostyczny (F3)</button>
      <button class="wide" id="set-coach">Pokaż podpowiedzi od nowa</button>
      <button class="wide" id="set-restart">Wróć na pozycję startową</button>
      <p>Jacht treningowy, ok. 31 stóp (to nie BoB); wygląd z Bety. Fizyka tymczasowa, przed kalibracją. Dno uproszczone, bez pomiaru głębokości.</p>
      <p class="keys">A/D ster · W/S szoty lub gaz · T zwrot · R autotrym · F kurs · C lub 1–4 kamera · M silnik · Backspace start</p>`;
    el.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((b) => (b.onclick = () => s.setProfile(b.dataset.p as Profile)));
    el.querySelectorAll<HTMLInputElement>('[data-a]').forEach((b) => (b.onchange = () => { s.toggleAssist(b.dataset.a as 'trim'); b.blur(); }));
    const dir = this.$('set-dir') as HTMLInputElement, tws = this.$('set-tws') as HTMLInputElement;
    dir.value = String(Math.round(s.wind.from / 5) * 5); tws.value = String(s.wind.tws);
    const apply = () => { s.setWind(+dir.value, +tws.value); this.sync(); };
    for (const i of [dir, tws]) { i.oninput = apply; i.onchange = () => i.blur(); }
    this.$('set-coach').onclick = () => { this.coach.restart(); this.coach.on = true; this.toggleSettings(false); };
    this.$('set-restart').onclick = () => { s.restart(); this.toggleSettings(false); };
  }

  toggleSettings(on = this.$('sail-set').hidden) {
    this.$('sail-set').hidden = !on; this.$('act-set').setAttribute('aria-expanded', String(on)); this.$('act-set').classList.toggle('on', on);
  }

  /** Przyciski i ustawienia zgodnie ze stanem. */
  sync() {
    const s = this.sail, e = s.state?.engine;
    this.$('act-trim').classList.toggle('on', s.assists.trim); this.$('act-course').classList.toggle('on', s.assists.course);
    this.$('act-cam').textContent = CAMERAS[s.cam]; this.coach.on = s.profile === 'casual';
    this.root.classList.toggle('simple', s.profile === 'casual'); this.root.classList.toggle('no-sheet', s.assists.trim && !e);
    this.root.querySelectorAll<HTMLElement>('.pad[data-k=in] small').forEach((x) => (x.textContent = e ? 'gaz +' : 'wybierz'));
    this.root.querySelectorAll<HTMLElement>('.pad[data-k=out] small').forEach((x) => (x.textContent = e ? 'gaz −' : 'luzuj'));
    this.root.querySelectorAll<HTMLElement>('[data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === s.profile));
    this.root.querySelectorAll<HTMLInputElement>('[data-a]').forEach((b) => (b.checked = s.assists[b.dataset.a as 'trim']));
    this.$('set-dir-o').textContent = deg3(s.wind.from); this.$('set-tws-o').textContent = `${s.wind.tws} kn`;
    this.$('place-sub').textContent = s.active ? `wiatr z ${deg3(s.wind.from)}, ${s.wind.tws} kn` : this.$('place-sub').textContent;
  }

  show(on: boolean) {
    this.root.hidden = !on; document.body.classList.toggle('sailing', on); this.$('hint').style.opacity = '0';
    if (on) this.map.reset(); else this.toggleSettings(false);
    this.sync();
  }

  toast(t: string) {
    this.toastEl.textContent = t; this.toastEl.hidden = false; clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toastEl.hidden = true), 2400);
  }

  update(s: BoatState, t: Telemetry, ahead: number | null) {
    const $ = this.$, set = (id: string, v: string) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
    set('sail-speed', t.sog.toFixed(1)); set('sail-course', deg3(s.heading)); set('sail-twa', side(t.twa));
    set('sail-wind', t.tws.toFixed(0)); set('sail-aws', t.aws.toFixed(0)); set('sail-vmg', t.vmg.toFixed(1)); set('sail-heel', Math.round(t.heel) + '°');
    $('sail-arrow').style.transform = `rotate(${t.twa + 180}deg)`; $('sail-arrow-app').style.transform = `rotate(${t.awa + 180}deg)`;
    ($('sail-arrow').parentElement as HTMLElement).style.setProperty('--twa', `${t.twa}deg`);
    const opt = optSail(t.twa), a = Math.abs(t.twa), off = s.sheet - opt, el = $('sail-trim');
    set('sail-trim', s.engine ? `silnik: ${s.throttle > 0.02 ? 'naprzód' : s.throttle < -0.02 ? 'wstecz' : 'luz'} ${Math.round(Math.abs(s.throttle) * 100)}%`
      : a < NO_GO ? 'w łopocie, odpadnij' : off > 6 ? 'za luźno, wybierz szot' : off < -6 ? 'przebrany, luzuj szot' : 'trym dobry');
    el.className = s.engine ? 'ok' : a < NO_GO || Math.abs(off) > 12 ? 'bad' : Math.abs(off) > 6 ? 'warn' : 'ok';
    $('sail-trim-bar').style.left = (s.engine ? (s.throttle + 1) * 50 : s.sheet / 90 * 100) + '%';
    $('sail-trim-opt').style.left = s.engine ? '50%' : opt / 90 * 100 + '%';
    $('sail-ahead').hidden = ahead === null; if (ahead !== null) set('sail-ahead', `Przeszkoda przed dziobem: ${Math.round(ahead / 5) * 5} m`);
    const kn = Math.max(-1, Math.min(1, s.rudder)); $('sail-knob').style.transform = `translate(-50%, -50%) translateX(${(kn * 62).toFixed(1)}px) rotate(${(kn * 100).toFixed(0)}deg)`;
    this.coach.update(s, 0.1);
    this.map.draw(s, (x, z) => this.sail.landAt(x, z));
  }
}

/** Minimapa (północ u góry): ląd próbkowany z tej samej wysokości, której używają kolizje. */
class MiniMap {
  private g: CanvasRenderingContext2D;
  private img = document.createElement('canvas'); private ig: CanvasRenderingContext2D;
  private ranges = [500, 1500, 5000]; private r = 0;
  private cx = NaN; private cz = NaN; private row = 0; private next_: { c: HTMLCanvasElement; x: number; z: number } | null = null;
  private trail: [number, number][] = []; private n = 0;
  private static N = 150;

  constructor(private c: HTMLCanvasElement, private scale: HTMLElement) { this.g = c.getContext('2d')!; this.ig = this.img.getContext('2d')!; this.img.width = this.img.height = MiniMap.N; this.label(); }
  private label() { this.scale.textContent = this.ranges[this.r] >= 1000 ? `${this.ranges[this.r] / 1000} km` : `${this.ranges[this.r]} m`; }
  next() { this.r = (this.r + 1) % this.ranges.length; this.cx = NaN; this.next_ = null; this.label(); }
  reset() { this.trail.length = 0; this.cx = NaN; this.next_ = null; }

  /** Tło liczone po kilka wierszy na wywołanie — bez zacięć obrazu. */
  private scan(s: BoatState, land: (x: number, z: number) => number) {
    const N = MiniMap.N, R = this.ranges[this.r] * 1.5, stale = ++this.n % 80 === 0;      // co ~8 s: dokładniejsze kafelki mogły się doczytać
    if (!this.next_ && (Number.isNaN(this.cx) || Math.hypot(s.x - this.cx, s.z - this.cz) > R * 0.25 || stale)) {
      const c = document.createElement('canvas'); c.width = c.height = N; this.next_ = { c, x: s.x, z: s.z }; this.row = 0;
    }
    const p = this.next_; if (!p) return;
    const g = p.c.getContext('2d')!; g.fillStyle = '#7f8f6d';
    for (let k = 0; k < 15 && this.row < N; k++, this.row++) for (let i = 0; i < N; i++) {
      if (land(p.x + ((i + 0.5) / N * 2 - 1) * R, p.z + ((this.row + 0.5) / N * 2 - 1) * R) >= LAND) g.fillRect(i, this.row, 1, 1);
    }
    if (this.row >= N) { this.ig.clearRect(0, 0, N, N); this.ig.drawImage(p.c, 0, 0); this.cx = p.x; this.cz = p.z; this.next_ = null; }
  }

  draw(s: BoatState, land: (x: number, z: number) => number) {
    this.scan(s, land);
    const last = this.trail[this.trail.length - 1];
    if (!last || Math.hypot(last[0] - s.x, last[1] - s.z) > 12) { this.trail.push([s.x, s.z]); if (this.trail.length > 600) this.trail.shift(); }
    const g = this.g, S = this.c.width, h = S / 2, range = this.ranges[this.r], k = h / range, R = range * 1.5;
    g.fillStyle = '#17415a'; g.fillRect(0, 0, S, S);
    g.imageSmoothingEnabled = false;
    if (!Number.isNaN(this.cx)) g.drawImage(this.img, h + (this.cx - R - s.x) * k, h + (this.cz - R - s.z) * k, 2 * R * k, 2 * R * k);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.beginPath();
    for (const [x, z] of this.trail) g.lineTo(h + (x - s.x) * k, h + (z - s.z) * k);
    g.stroke();
    g.save(); g.translate(h, h); g.rotate(s.windFrom * D2R); g.fillStyle = '#64c4e8';
    g.fillRect(-3, -h + 8, 6, 30); g.beginPath(); g.moveTo(-11, -h + 36); g.lineTo(11, -h + 36); g.lineTo(0, -h + 54); g.fill(); g.restore();
    const q = Math.max(1, L * k / 26);
    g.save(); g.translate(h, h); g.rotate(s.heading * D2R); g.scale(q, q); g.fillStyle = '#fff'; g.strokeStyle = '#0b1d2a';
    g.beginPath(); g.moveTo(0, -16); g.quadraticCurveTo(9, 0, 6, 12); g.lineTo(-6, 12); g.quadraticCurveTo(-9, 0, 0, -16); g.fill(); g.stroke(); g.restore();
    g.fillStyle = '#fff'; g.font = '600 22px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('N', h, 24);
  }
}
