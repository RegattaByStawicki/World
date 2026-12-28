// Rdzeń żeglugi: czysta symulacja bez DOM i Three.js (stały krok 60 Hz, powtarzalna).
// MODEL TYMCZASOWY: równania i stałe przeniesione 1:1 z pierwotnego src/sail/sailing.ts (World, „kandydat A”).
// To NIE jest wybór docelowej fizyki — rozstrzygnie go P-BOB. Jacht to jednostka ~31 stóp z World, nie BoB.
//
// Kurs: stopnie kompasowe (0 = północ = −z, 90 = wschód = +x). windFrom: SKĄD wieje. Prędkości wewnątrz w m/s.
// Asysty działają wyłącznie przez polecenia (ster, szot) — nigdy nie dodają napędu ani nie zmieniają stanu jachtu.

export const KN = 1852 / 3600;
export const L = 9.4, B = L * 0.33;
export const D2R = Math.PI / 180;
export const TICK = 1 / 60;
export const NO_GO = 34;                 // poniżej tego kąta żagle łopoczą (model World)

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const wrap180 = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

/** Biegunowa (ułamek prędkości wiatru) dla kąta do wiatru prawdziwego 0..180°. */
export function polar(twa: number) {
  const a = Math.abs(twa);
  const P: [number, number][] = [[0, 0], [32, 0], [36, 0.12], [40, 0.3], [45, 0.4], [52, 0.46], [70, 0.52], [90, 0.57], [110, 0.6], [130, 0.6], [150, 0.53], [180, 0.44]];
  for (let i = 1; i < P.length; i++) if (a <= P[i][0]) { const [a0, v0] = P[i - 1], [a1, v1] = P[i]; return v0 + (v1 - v0) * (a - a0) / (a1 - a0); }
  return 0.44;
}
/** Optymalny kąt bomu (od osi jachtu) dla danego kąta do wiatru. */
export const optSail = (twa: number) => clamp((Math.abs(twa) - 22) * 0.55, 4, 85);

export interface Wind { from: number; tws: number }            // ustawienie bazowe: °, węzły
export interface Command { rudder: number; sheet: number }     // −1..1: ster (+ = w prawo), szot/gaz (+ = wybierz / gaz+)
export interface CollisionWorld {
  land(x: number, z: number): number;                          // wysokość terenu; >= −0,6 = ląd
  obstacle(x: number, z: number, r: number): { nx: number; nz: number; depth: number } | null;
}
export type SimEvent = 'tack' | 'gybe' | 'shore' | 'obstacle';

export interface BoatState {
  x: number; z: number; heading: number; v: number; vl: number; heel: number;
  boom: number; sheet: number; rudder: number; boomSide: number; flutter: number;
  engine: boolean; throttle: number; bump: number;
  t: number; tws: number; windFrom: number;                    // chwilowy wiatr (ze szkwałami)
  safeX: number; safeZ: number;                                // ostatnie położenie bez kolizji
}

export function newState(x: number, z: number, heading: number, wind: Wind): BoatState {
  const twa = wrap180(wind.from - heading), sheet = optSail(twa), side = -Math.sign(twa) || 1;
  return { x, z, heading, v: 0, vl: 0, heel: 0, boom: sheet * side, sheet, rudder: 0, boomSide: side, flutter: 0,
    engine: false, throttle: 0, bump: 0, t: 0, tws: wind.tws, windFrom: wind.from, safeX: x, safeZ: z };
}

export const LAND = -0.6;
const PROBES: [number, number][] = [[0.46, 0], [0.2, 0.42], [0.2, -0.42], [-0.25, 0.45], [-0.25, -0.45], [-0.48, 0]];

/** Jeden krok symulacji. Zwraca zdarzenia (zwroty, kolizje). */
export function step(s: BoatState, cmd: Command, wind: Wind, world: CollisionWorld, dt = TICK): SimEvent[] {
  const ev: SimEvent[] = [];
  // wiatr: lekkie szkwały i skręty
  s.t += dt;
  s.tws = wind.tws * (1 + 0.12 * Math.sin(s.t * 0.21) + 0.07 * Math.sin(s.t * 0.73 + 1.3));
  s.windFrom = wind.from + 4 * Math.sin(s.t * 0.05) + 1.5 * Math.sin(s.t * 0.31);
  const want = clamp(cmd.rudder, -1, 1), sh = clamp(cmd.sheet, -1, 1);
  s.rudder += (want - s.rudder) * Math.min(1, dt * (want ? 3.5 : 5));
  if (s.engine) s.throttle = clamp(s.throttle + 0.6 * sh * dt, -1, 1);
  else s.sheet = clamp(s.sheet - 28 * sh * dt, 3, 88);
  // skręt zależny od prędkości; strumień zaśrubowy: na silniku ster działa też w miejscu
  const sp = Math.abs(s.v) / KN;
  const wash = s.engine ? Math.abs(s.throttle) * 2.5 : 0;
  const rate = 22 * s.rudder * Math.min(1, 0.25 + (sp + wash) / 3.5) * (s.v < -0.8 * KN ? -1 : 1);
  const prevTwa = wrap180(s.windFrom - s.heading);
  // w łopocie bez prędkości wiatr spycha dziób na jedną z burt
  const irons = !s.engine && Math.abs(prevTwa) < 34 ? Math.max(0, 1 - sp / 2) * (1 - Math.abs(s.rudder)) : 0;
  const fall = -Math.sign(prevTwa || 1) * 5 * irons;
  s.heading = (s.heading + (rate + fall) * dt + 360) % 360;
  const twa = wrap180(s.windFrom - s.heading), atwa = Math.abs(twa);
  const side = -Math.sign(twa) || s.boomSide;
  if (side !== s.boomSide && !s.engine) {
    ev.push(atwa > 120 || Math.abs(prevTwa) > 120 ? 'gybe' : 'tack');
    s.boomSide = side;
  }
  // bom: szot ogranicza kąt; żagiel nie wychodzi dalej niż linia wiatru
  const free = Math.max(0, atwa - 8);
  const target = (s.engine ? 0 : Math.min(s.sheet, free, 88)) * s.boomSide;
  s.boom += (target - s.boom) * Math.min(1, dt * (Math.abs(target - s.boom) > 60 ? 6 : 2.5));
  // sprawność trymu
  const opt = optSail(twa);
  let eff: number;
  if (s.engine || atwa < 32) eff = 0;
  else if (s.sheet > opt) eff = Math.max(0.05, 1 - Math.pow((s.sheet - opt) / 22, 2));
  else eff = Math.max(0.2, 1 - Math.pow((opt - s.sheet) / 30, 2));
  const over = s.sheet < opt - 6 ? Math.min(1, (opt - s.sheet - 6) / 25) : 0;
  s.flutter = !s.engine && (s.sheet > opt + 12 || free < 6 || atwa < 34) ? 1 : Math.max(0, s.flutter - dt * 2);
  // prędkość z biegunowej, bezwładność, opór steru
  const hullSpeed = 7.4;
  const vt = s.engine ? (s.throttle >= 0 ? s.throttle * 6.5 : s.throttle * 3.2) * KN : hullSpeed * Math.tanh((polar(twa) * s.tws * eff) / hullSpeed) * KN;
  const acc = s.engine ? 0.35 : vt > s.v ? 0.22 : atwa < 34 ? 0.2 : 0.12;
  s.v += (vt - s.v) * Math.min(1, dt * acc);
  s.v *= 1 - Math.abs(s.rudder) * 0.06 * dt;
  // przechył i dryf na zawietrzną
  const lat = atwa < 34 ? 0.1 : atwa < 100 ? 1 - (atwa - 40) / 120 : Math.max(0, (180 - atwa) / 160);
  const heelT = s.engine ? 0 : clamp(26 * Math.pow(s.tws / 16, 1.4) * lat * (0.4 + 0.6 * eff + 0.5 * over), 0, 32) * -s.boomSide;
  s.heel += (heelT - s.heel) * Math.min(1, dt * 1.2);
  const lee = s.engine ? -Math.sin(twa * D2R) * 0.08 * s.tws / 12 * KN
    : (atwa < 34 ? 0.25 : (0.06 + 0.1 * lat) * (0.4 + 0.6 * Math.min(1, sp / 4))) * s.tws / 12 * KN * s.boomSide;
  s.vl += (lee * Math.max(0.5, 1 - sp / 10) - s.vl) * Math.min(1, dt * 0.8);
  // ruch: f = dziób, r = prawa burta
  const h = s.heading * D2R, fx = Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
  let nx = s.x + (fx * s.v + rx * s.vl) * dt, nz = s.z + (fz * s.v + rz * s.vl) * dt;
  // kolizje: brzeg i przeszkody (krok przy 7 kn to ~6 cm, więc nic cienkiego nie da się przeskoczyć)
  let hit: SimEvent | null = null, hx = 0, hz = 0;
  for (let it = 0; it < 3; it++) {
    let moved = false;
    for (const [a, b] of PROBES) {
      const px = nx + fx * L * a + rx * B * b, pz = nz + fz * L * a + rz * B * b;
      if (world.land(px, pz) >= LAND) {
        const e = 1.5;
        let gx = world.land(px + e, pz) - world.land(px - e, pz), gz = world.land(px, pz + e) - world.land(px, pz - e), g = Math.hypot(gx, gz);
        if (g < 1e-4) { gx = px - s.safeX; gz = pz - s.safeZ; g = Math.hypot(gx, gz) || 1; }   // płaski ląd: wracaj ku ostatniej bezpiecznej wodzie
        nx -= gx / g * 0.6; nz -= gz / g * 0.6; hx -= gx / g; hz -= gz / g; hit = 'shore'; moved = true;
      } else {
        const o = world.obstacle(px, pz, 0.35);
        if (o) { nx += o.nx * o.depth; nz += o.nz * o.depth; hx += o.nx; hz += o.nz; hit = 'obstacle'; moved = true; }
      }
    }
    if (!moved) break;
  }
  if (hit) {
    if (s.bump <= 0 && Math.abs(s.v) > 0.6 * KN) ev.push(hit);
    s.bump = 0.8;
    // odbicie: lekko do tyłu, a dziób odchodzi od przeszkody (jak odepchnięcie bosakiem)
    if (fx * hx + fz * hz < 0.2) s.v = -Math.max(0.5 * KN, Math.abs(s.v) * 0.3);
    const turn = Math.sign(fx * hz - fz * hx) || 1;
    if (Math.abs(s.rudder) < 0.3) s.heading = (s.heading + turn * 25 * dt + 360) % 360;
    s.vl *= 0.3;
  } else { s.safeX = nx; s.safeZ = nz; }
  s.bump -= dt;
  s.x = nx; s.z = nz;
  return ev;
}

// ---------- telemetria (tylko odczyt) ----------
export interface Telemetry { stw: number; sog: number; cog: number; twa: number; tws: number; awa: number; aws: number; vmg: number; heel: number }
/** Wielkości do HUD; + = prawa burta. Bez prądu, więc SOG różni się od STW tylko dryfem. VMG > 0 = pod wiatr. */
export function telemetry(s: BoatState): Telemetry {
  const h = s.heading * D2R, w = s.windFrom * D2R;
  const vE = Math.sin(h) * s.v + Math.cos(h) * s.vl, vN = Math.cos(h) * s.v - Math.sin(h) * s.vl;
  const aE = -Math.sin(w) * s.tws * KN - vE, aN = -Math.cos(w) * s.tws * KN - vN;      // wiatr pozorny = wiatr − ruch jachtu
  return {
    stw: s.v / KN, sog: Math.hypot(vE, vN) / KN, cog: (Math.atan2(vE, vN) / D2R + 360) % 360,
    twa: wrap180(s.windFrom - s.heading), tws: s.tws,
    awa: wrap180(Math.atan2(-aE, -aN) / D2R - s.heading), aws: Math.hypot(aE, aN) / KN,
    vmg: (vE * Math.sin(w) + vN * Math.cos(w)) / KN, heel: Math.abs(s.heel),
  };
}

// ---------- asysty ----------
export interface Assists { trim: boolean; course: boolean; noGo: boolean; shore: boolean }
export type Profile = 'casual' | 'sport' | 'pro';
export const PROFILES: Record<Profile, Assists> = {
  casual: { trim: true, course: true, noGo: true, shore: true },
  sport: { trim: false, course: true, noGo: false, shore: true },
  pro: { trim: false, course: false, noGo: false, shore: false },
};
export const CLOSE_HAULED = 46;          // kurs, do którego odpada asysta przeciw łopotowi i po zwrocie

/** Sternik pomocniczy: zamienia wejście gracza i włączone asysty na polecenia dla step(). */
export class Helm {
  hold: number | null = null;            // utrzymywany kurs
  turn: { to: number; dir: number; t: number } | null = null;    // zwrot na polecenie
  private last = 0;

  reset() { this.hold = null; this.turn = null; this.last = 0; }

  /** Zwrot: na wiatr przez sztag, z wiatrem przez rufę. */
  tack(s: BoatState) {
    const twa = wrap180(s.windFrom - s.heading), sg = Math.sign(twa) || 1;
    const up = Math.abs(twa) < 100;
    const goal = up ? -sg * (CLOSE_HAULED + 2) : -sg * 135;      // docelowe TWA na nowym halsie
    this.turn = { to: (s.windFrom - goal + 720) % 360, dir: up ? sg : -sg, t: 0 };
  }

  command(s: BoatState, user: Command, a: Assists, wind: Wind, dt = TICK): Command {
    let rudder = user.rudder, sheet = user.sheet;
    const yaw = wrap180(s.heading - this.last) / dt; this.last = s.heading;
    const steer = (to: number) => clamp((wrap180(to - s.heading) - clamp(yaw, -25, 25) * 0.45) / 14, -1, 1);
    if (user.rudder) { this.turn = null; this.hold = null; }
    else if (this.turn) {
      const left = wrap180(this.turn.to - s.heading);
      this.turn.t += dt;
      if (Math.abs(left) < 6 || this.turn.t > 25) { if (a.course || a.noGo) this.hold = this.turn.to; this.turn = null; }
      else rudder = Math.abs(left) > 40 ? this.turn.dir : steer(this.turn.to);
    } else {
      if (a.course && !this.moving(s)) this.hold ??= s.heading;
      if (!a.course && !a.noGo) this.hold = null;
      if (a.noGo && !s.engine) {
        // odpadnij, jeśli kurs prowadzi w kąt martwy (strona: aktualny hals)
        const cur = this.hold ?? s.heading, off = wrap180(wind.from - cur);
        if (Math.abs(off) < CLOSE_HAULED) {
          const sg = Math.sign(wrap180(s.windFrom - s.heading)) || 1;
          this.hold = (wind.from - sg * (CLOSE_HAULED + 1) + 720) % 360;
        }
      }
      if (this.hold !== null) rudder = steer(this.hold);
    }
    if (s.v < -0.8 * KN) rudder = user.rudder || -rudder;       // bieg wsteczny: ster działa odwrotnie
    if (a.trim && !s.engine && !user.sheet) sheet = clamp((s.sheet - optSail(wrap180(s.windFrom - s.heading))) / 3, -1, 1);
    return { rudder, sheet };
  }
  private moving(s: BoatState) { return Math.abs(s.rudder) > 0.15; }   // kurs zapamiętany dopiero po powrocie steru
}

/** Odległość do brzegu/przeszkody na wprost (m) albo null, jeśli czysto do `range`. */
export function lookAhead(s: BoatState, world: CollisionWorld, range: number): number | null {
  const h = s.heading * D2R, fx = Math.sin(h), fz = -Math.cos(h);
  for (let d = L * 0.6; d <= range; d += 3) {
    const x = s.x + fx * d, z = s.z + fz * d;
    if (world.land(x, z) >= LAND || world.obstacle(x, z, 1.6)) return d;
  }
  return null;
}
