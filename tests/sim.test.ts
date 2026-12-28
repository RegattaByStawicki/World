// Testy rdzenia żeglugi: npm test (Node 22, bez zależności). Zakres: PLAYABLE-01, nie kalibracja fizyki.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newState, step, telemetry, Helm, PROFILES, KN, TICK, wrap180, lookAhead, type BoatState, type CollisionWorld, type Command, type Assists } from '../src/sail/sim.ts';
import { addSegs, addBox, clearColliders, hitObstacle } from '../src/sail/colliders.ts';

const open: CollisionWorld = { land: () => -3, obstacle: () => null };
const idle: Command = { rudder: 0, sheet: 0 };
const W = { from: 305, tws: 12 };
const ok = (s: BoatState) => assert.ok(Object.values(s).every((v) => typeof v !== 'number' || Number.isFinite(v)), 'NaN w stanie');
function run(s: BoatState, sec: number, a: Assists, world = open, wind = W, input: (t: number) => Command = () => idle, helm = new Helm()) {
  const ev: string[] = [];
  for (let i = 0; i < Math.round(sec / TICK); i++) ev.push(...step(s, helm.command(s, input(i * TICK), a, wind), wind, world));
  ok(s); return ev;
}

test('jednostki: 1 kn przez godzinę = 1852 m', () => assert.equal(Math.round(KN * 3600), 1852));

test('wiatr pozorny: 15 kn pod wiatr, 5 kn z wiatrem (ruch 5 kn, wiatr z N 10 kn)', () => {
  const s = newState(0, 0, 0, { from: 0, tws: 10 }); s.v = 5 * KN;
  assert.ok(Math.abs(telemetry(s).aws - 15) < 1e-6); assert.ok(Math.abs(telemetry(s).vmg - 5) < 1e-6);
  s.heading = 180; assert.ok(Math.abs(telemetry(s).aws - 5) < 1e-6); assert.ok(Math.abs(telemetry(s).vmg + 5) < 1e-6);
  s.heading = 90; const t = telemetry(s); assert.ok(t.awa < 0 && t.awa > -90, 'wiatr z lewej, przesunięty ku dziobowi');
});

test('10 minut żeglugi z losowym sterowaniem: bez NaN, prędkość w granicach', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const p of ['casual', 'sport', 'pro'] as const) {
    let c: Command = idle, next = 0; const s = newState(0, 0, 20, W);
    run(s, 600, PROFILES[p], open, W, (t) => { if (t >= next) { next = t + 1 + rnd() * 6; c = rnd() < 0.5 ? idle : { rudder: Math.sign(rnd() - 0.5), sheet: Math.round(rnd() * 2 - 1) }; } return c; });
    assert.ok(Math.abs(s.v) < 8 * KN); assert.ok(Math.hypot(s.x, s.z) > 50, 'jacht się przemieszcza');
  }
});

test('casual: bez dotykania sterów jacht płynie, trzyma kurs i trym', () => {
  for (const h of [0, 20, 90, 150, 200, 270]) {
    const s = newState(0, 0, h, W); run(s, 60, PROFILES.casual);
    assert.ok(s.v > 3 * KN, `kurs ${h}: ${(s.v / KN).toFixed(1)} kn`);
    if (Math.abs(wrap180(W.from - h)) > 50) assert.ok(Math.abs(wrap180(s.heading - h)) < 3, `kurs ${h} -> ${s.heading.toFixed(1)}`);
  }
});

test('casual: start dziobem do wiatru — asysta odpada z łopotu', () => {
  for (const d of [-20, 0, 20]) { const s = newState(0, 0, 305 + d, W); run(s, 60, PROFILES.casual); assert.ok(s.v > 2.5 * KN, `${d}: ${s.v / KN}`); }
});

test('zwrot na polecenie: przez sztag i przez rufę, na obu halsach', () => {
  for (const p of ['casual', 'sport', 'pro'] as const) for (const [twa, kind] of [[50, 'tack'], [-50, 'tack'], [140, 'gybe'], [-140, 'gybe']] as const) {
    const s = newState(0, 0, (305 - twa + 360) % 360, W), helm = new Helm();
    run(s, 30, PROFILES[p], open, W, () => idle, helm);
    const before = Math.sign(telemetry(s).twa); helm.tack(s);
    const ev = run(s, 20, PROFILES[p], open, W, () => idle, helm);
    assert.deepEqual(ev, [kind], `${p} ${twa}`); assert.equal(Math.sign(telemetry(s).twa), -before);
  }
});

test('asysty nie dodają napędu: idealny trym ręczny = autotrym', () => {
  const a = newState(0, 0, 35, W), b = newState(0, 0, 35, W);
  run(a, 60, PROFILES.casual); run(b, 60, { ...PROFILES.casual, trim: false });    // b: szot od początku ustawiony optymalnie
  assert.ok(Math.abs(a.v - b.v) < 0.15 * KN);
});

test('wynik nie zależy od FPS (30/60/120) przy stałym kroku', () => {
  const res = [30, 60, 120].map((fps) => {
    const s = newState(0, 0, 20, W), helm = new Helm(); let acc = 0;
    for (let f = 0; f < fps * 60; f++) { acc += 1 / fps; while (acc >= TICK - 1e-9) { acc -= TICK; step(s, helm.command(s, idle, PROFILES.casual, W), W, open); } }
    return s;
  });
  for (const r of res) assert.ok(Math.hypot(r.x - res[1].x, r.z - res[1].z) < 0.2);
});

test('brzeg: jacht nie wpływa na ląd (skarpa, płaski ląd, narożnik) i da się odpłynąć na silniku', () => {
  const lands: CollisionWorld['land'][] = [
    (_x, z) => clampH((-z - 60) * 0.5 - 1), (_x, z) => (z < -60 ? 0.9 : -2.4), (x, z) => (z < -60 || x > 40 ? 0.9 : -2.4),
  ];
  for (const land of lands) for (const h of [0, 25, 330, 45]) {
    const s = newState(0, 0, h, { from: 180, tws: 18 }), world = { land, obstacle: () => null };
    for (let i = 0; i < 120 / TICK; i++) { step(s, idle, { from: 180, tws: 18 }, world); assert.ok(land(s.x, s.z) < -0.6, `środek jachtu na lądzie ${s.x},${s.z}`); }
    ok(s);
    const z0 = s.z; s.engine = true; s.throttle = -1;
    for (let i = 0; i < 30 / TICK; i++) step(s, idle, { from: 180, tws: 8 }, world);
    assert.ok(Math.hypot(s.x, s.z - z0) > 5 || s.z > z0 + 5, 'nie da się odpłynąć');
  }
});
const clampH = (v: number) => Math.max(-3, Math.min(2, v));

test('przeszkody: cienki pomost nie do przeskoczenia, normalna na osi odcinka niezerowa', () => {
  addSegs([{ a: [-50, -40], b: [50, -40], width: 0.4 }]);
  addBox({ cx: 0, cz: 60, fx: 1, fz: 0, hl: 5, hw: 1.5 });
  try {
    const n = hitObstacle(0, -40, 0.35)!; assert.ok(Math.abs(Math.hypot(n.nx, n.nz) - 1) < 1e-9);
    const c = hitObstacle(0, 60, 0.35)!; assert.ok(Math.abs(Math.hypot(c.nx, c.nz) - 1) < 1e-9);
    const world = { land: () => -3, obstacle: hitObstacle };
    const s = newState(0, 0, 0, { from: 180, tws: 24 }); s.engine = true; s.throttle = 1;
    for (let i = 0; i < 60 / TICK; i++) { step(s, idle, { from: 180, tws: 24 }, world); assert.ok(s.z > -40, 'przeskok przez pomost'); }
    s.x = 0; s.z = 0; s.heading = 0; assert.ok(Math.abs(lookAhead(s, world, 100)! - 40) < 5);
  } finally { clearColliders('static'); }
});
