// Jacht z Bety (gra-beta, X-95 w scenie Bety) -> public/data/yacht/ : jeden wspolny bufor, 2 poziomy szczegolowosci.
// Wejscie: JSON z siatkami wyeksportowany z dzialajacej Bety (patrz docs/playable-02.md). node scripts/prep_yacht.mjs <json> <meshoptimizer>
import fs from 'node:fs';
const [, , src, mo] = process.argv; const { MeshoptSimplifier: MS } = await import(mo); await MS.ready;
const { out, tex } = JSON.parse(fs.readFileSync(src)); const OUT = 'public/data/yacht/'; fs.mkdirSync(OUT, { recursive: true });
const buf = (s, T) => { const b = Buffer.from(s, 'base64'); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const inv3 = (m) => { // odwrotnosc macierzy afinicznej
  const [a, b, c, , d, e, f, , g, h, i, , x, y, z] = m, D = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
  const R = [(e * i - h * f) / D, (h * c - b * i) / D, (b * f - e * c) / D, 0, (g * f - d * i) / D, (a * i - g * c) / D, (d * c - a * f) / D, 0, (d * h - g * e) / D, (g * b - a * h) / D, (a * e - d * b) / D, 0];
  return [...R, -(R[0] * x + R[4] * y + R[8] * z), -(R[1] * x + R[5] * y + R[9] * z), -(R[2] * x + R[6] * y + R[10] * z), 1];
};
const pt = (m, x, y, z, w = 1) => [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w, m[2] * x + m[6] * y + m[10] * z + m[14] * w];
const S = 1 / 0.65, TO = [-S, 0, 0, 0, 0, S, 0, 0, 0, 0, -S, 0, 0, 0, -0.48, 1];          // dziob na -z, metry, srodek kadluba w 0
const texAvg = JSON.parse(fs.readFileSync(src.replace('.json', '_avg.json')));
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const part = (p) => (/^\/rigG#\d+\/Group#1\/Mesh#1$/.test(p) ? 'main' : /^\/rigG#\d+\/Group#2\//.test(p) ? 'jib' : /^\/rigG#\d+\/Group#1\//.test(p) ? 'boom' : /^\/rigG/.test(p) ? null
  : /^\/crewG[^/]*\/Group#0\//.test(p) ? 'helm' : /^\/crewG/.test(p) ? 'crew' : 'hull');
const groups = {}, sails = {}; const teakKey = Object.keys(tex).find((k) => !tex[k].flipY);
const pivot = {}; 
for (const o of out) {
  const name = part(o.path); if (!name || (o.mat.tr && o.mat.op < 0.05)) continue;
  const mx = mul(TO, o.mx), pos = buf(o.pos, Float32Array), nor = buf(o.nor, Float32Array), n = pos.length / 3, idx = o.idx ? buf(o.idx, Uint32Array) : Uint32Array.from({ length: n }, (_, i) => i);
  if (name === 'main' || name === 'jib') { sails[name] = { uv: Array.from(buf(o.uv, Float32Array)).slice(0, 12), n, pivot: pt(mx, 0, 0, 0), box: [0, 1, 2].map((k) => [Math.min(...Array.from({ length: n }, (_, i) => pos[i * 3 + k])), Math.max(...Array.from({ length: n }, (_, i) => pos[i * 3 + k]))]), s: S * 0.95 }; continue; }
  const det = (m) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  const teak = o.mat.map === teakKey, key = name + (teak ? ':teak' : ''), G = (groups[key] ??= { v: [], i: [] }), base = G.v.length;
  const vc = o.vc ? buf(o.vc, Float32Array) : null, av = o.mat.map && !teak ? texAvg[o.mat.map].map(lin) : [1, 1, 1], uv = teak ? buf(o.uv, Float32Array) : null;
  const im = inv3(mx), glass = o.mat.tr ? 1 : 0, em = (o.mat.em ?? [0, 0, 0]).map((c) => c * (o.mat.ei ?? 1));
  for (let i = 0; i < n; i++) {
    const p = pt(mx, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), a = nor[i * 3], b = nor[i * 3 + 1], c = nor[i * 3 + 2];
    let N = [im[0] * a + im[1] * b + im[2] * c, im[4] * a + im[5] * b + im[6] * c, im[8] * a + im[9] * b + im[10] * c]; const l = Math.hypot(...N) || 1; N = N.map((q) => q / l);
    const C = [0, 1, 2].map((k) => Math.min(1, (o.mat.c?.[k] ?? 1) * av[k] * (vc ? vc[i * 3 + k] : 1) + em[k] * 0.3));
    G.v.push([...p, ...N, ...C, glass ? 0.06 : (o.mat.r ?? 0.6), o.mat.m ?? 0, /\/hull#/.test(o.path) ? 1 : 0, uv ? uv[i * 2] : 0, uv ? uv[i * 2 + 1] : 0]);
  }
  const flip = det(mx) < 0; for (let t = 0; t < idx.length; t += 3) G.i.push(base + idx[t], base + idx[t + (flip ? 2 : 1)], base + idx[t + (flip ? 1 : 2)]);
}
pivot.boom = sails.main.pivot;
const bins = []; let off = 0; const meta = { parts: {}, sails, pivot };
const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); const o = off; bins.push(b); off += b.length; const pad = (4 - (off % 4)) % 4; if (pad) { bins.push(Buffer.alloc(pad)); off += pad; } return [o, a.length]; };
for (const [key, G] of Object.entries(groups)) {
  const [name] = key.split(':'), pv = name === 'boom' ? pivot.boom : [0, 0, 0];
  // sklejenie identycznych wierzcholkow
  const map = new Map(), V = [], re = new Uint32Array(G.v.length);
  G.v.forEach((v, i) => { const k = v.map((x, j) => Math.round(x * (j < 3 ? 2e4 : j < 6 ? 60 : 500))).join(); let j = map.get(k); if (j === undefined) { j = V.length; map.set(k, j); V.push(v); } re[i] = j; });
  const I = Uint32Array.from(G.i, (i) => re[i]);
  if (name === 'boom') { // uklad lokalny bomu: obrot o zero
    const a = -0.28; const c = Math.cos(a), s = Math.sin(a); for (const v of V) { const x = v[0] - pv[0], z = v[2] - pv[2]; v[0] = x * c - z * s; v[2] = x * s + z * c; v[1] -= pv[1]; const nx = v[3], nz = v[5]; v[3] = nx * c - nz * s; v[5] = nx * s + nz * c; }
  }
  const P = new Float32Array(V.length * 3), A = new Float32Array(V.length * 6); V.forEach((v, i) => { P.set(v.slice(0, 3), i * 3); A.set(v.slice(3, 9), i * 6); });
  const lods = [];
  for (const [err, ratio] of [[0.0035, 0.3], [0.02, 0.07]]) {
    const scale = MS.getScale(P, 3);
    const [ix, e] = MS.simplifyWithAttributes(I, P, 3, A, 6, [0.02, 0.02, 0.02, 0.05, 0.05, 0.05], null, Math.max(36, Math.floor(I.length * ratio / 3) * 3), err / scale * 1.0, ['Prune']);
    lods.push(ix); console.log(key, 'tri', I.length / 3, '->', ix.length / 3, 'blad m', (e * scale).toFixed(4));
  }
  const R = P.reduce((m, v) => Math.max(m, Math.abs(v)), 0) / 32767;
  meta.parts[key] = { r: R, lods: lods.map((ix) => {
    const used = new Map(), vs = []; const ii = new Uint32Array(ix.length); ix.forEach((i, k) => { let j = used.get(i); if (j === undefined) { j = vs.length; used.set(i, j); vs.push(V[i]); } ii[k] = j; });
    const pos = new Int16Array(vs.length * 4), nor = new Int8Array(vs.length * 4), col = new Uint16Array(vs.length * 4), rm = new Uint8Array(vs.length * 4), uv = new Float32Array(vs.length * 2);
    vs.forEach((v, i) => { for (let k = 0; k < 3; k++) { pos[i * 4 + k] = Math.round(v[k] / R); nor[i * 4 + k] = Math.round(v[3 + k] * 127); col[i * 4 + k] = Math.round(v[6 + k] * 65535); } rm[i * 4] = v[9] * 255; rm[i * 4 + 1] = v[10] * 255; rm[i * 4 + 2] = v[11] * 255; uv[i * 2] = v[12]; uv[i * 2 + 1] = v[13]; });
    return { pos: put(pos), nor: put(nor), col: put(col), rm: put(rm), ...(key.endsWith(':teak') ? { uv: put(uv) } : {}), idx: put(vs.length < 65536 ? Uint16Array.from(ii) : ii), n: vs.length };
  }) };
}
fs.writeFileSync(OUT + 'yacht.bin', Buffer.concat(bins)); fs.writeFileSync(OUT + 'yacht.json', JSON.stringify(meta)); console.log((off / 1e6).toFixed(2), 'MB', JSON.stringify(sails), pivot);
