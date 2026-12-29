// Prywatna wersja do testów: build + dane okolic Małego Dąbia sklejone w paczki (dist-pack/). Uruchomienie: npm run pack
// Nie zmienia public/data ani zwykłego builda. Dalej od Małego Dąbia teren jest celowo zgrubny (mniej danych).
import { execSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path';
const D = 'public/data/', OUT = 'dist-pack/';
const DETAIL = [-1500, -2000, 1500, 500];          // x0, z0, x1, z1: pełna szczegółowość (L0, 1 m); całość musi zmieścić się w 256 MB
const LAKE = [-1600, -9000, 5200, 900];            // L1 (2 m): całe jezioro
const BLOCKS = ['dabie-centrum', 'b0_m1', 'bm1_0', 'bm1_m1', 'b1_m1', 'b0_m2', 'bm1_m2', 'b1_m2'];

fs.rmSync(OUT, { recursive: true, force: true });
execSync(`npx vite build --outDir ${OUT} --emptyOutDir`, { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, VITE_PACKED: '1', BASE_PATH: './' } });
fs.rmSync(OUT + 'data', { recursive: true, force: true }); fs.mkdirSync(OUT + 'packs', { recursive: true });

const groups = new Map(); const add = (g, f, data) => { if (!groups.has(g)) groups.set(g, []); groups.get(g).push([f, data ?? fs.readFileSync(D + f)]); };
const hits = (b, x0, z0, s) => x0 < b[2] && x0 + s > b[0] && z0 < b[3] && z0 + s > b[1];
for (const f of fs.readdirSync(D + 'tex')) add('t_top', 'tex/' + f);
// teren 3D
const ix = JSON.parse(fs.readFileSync(D + 't3d/index.json')), T = ix.tile, coarse = new Set();
const has = (l) => new Set((ix.tiles[l] ?? []).map((k) => k.join('_')));
for (let l = -1; l < ix.levels; l++) {
  const s = T * 2 ** l, box = l < 0 ? null : l === 0 ? DETAIL : l === 1 ? LAKE : [-1e9, -1e9, 1e9, 1e9], up = has(l + 1);
  for (const [i, j] of ix.tiles[l] ?? []) {
    // rodzeństwo zawsze w komplecie: o włączeniu decyduje kafelek nadrzędny
    const pi = Math.floor(i / 2), pj = Math.floor(j / 2);
    if (!box || !hits(box, pi * 2 * s, pj * 2 * s, 2 * s)) { if (up.has(`${pi}_${pj}`)) coarse.add(`${l + 1}/${pi}_${pj}`); continue; }
    const r = l >= 3 ? 'top' : `${l}_${Math.floor(i * s / (2048 * 2 ** l))}_${Math.floor(j * s / (2048 * 2 ** l))}`;
    for (const e of ['bin', 'jpg']) add('t_' + r, `t3d/L${l}/${i}_${j}.${e}`);
  }
}
ix.coarse = [...coarse]; add('t_top', 't3d/index.json', Buffer.from(JSON.stringify(ix)));
// kwadraty, trzciny, miasto
const walk = (d) => fs.readdirSync(D + d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
for (const b of BLOCKS) for (const f of walk('blocks/' + b)) if (!f.includes('/hi/')) add('b_' + b, f);
add('t_top', 'blocks/index.json', Buffer.from(JSON.stringify(JSON.parse(fs.readFileSync(D + 'blocks/index.json')).filter((b) => BLOCKS.includes(b.name)))));
for (const f of walk('reeds')) add('reeds', f);
for (const f of walk('city')) { const m = f.match(/t_(-?\d+)_(-?\d+)/); add(m ? `c_${Math.floor(m[1] / 8)}_${Math.floor(m[2] / 8)}` : 't_top', f); }
add('t_top', 't3d/bridges.json');
for (const a of fs.readdirSync(D + 'areas')) for (const f of walk('areas/' + a)) add('a_' + a, f);
for (const f of walk('chars')) add('chars', f);
for (const f of walk('yacht')) add('yacht', f);
for (const e of fs.readdirSync(D, { withFileTypes: true })) if (e.isFile()) add('base', e.name);
const index = { packs: [], files: {} }; let total = 0, max = 0;
for (const [g, list] of groups) {
  let off = 0; const n = index.packs.push(g.replace(/-/g, 'm') + '.json') - 1;
  for (const [f, d] of list) { index.files[f] = [n, off, d.length]; off += d.length; }
  // base64 w JSON: podgląd artefaktów nie oddaje plików .bin (415)
  fs.writeFileSync(OUT + 'packs/' + index.packs[n], JSON.stringify({ b64: Buffer.concat(list.map((x) => x[1])).toString('base64') })); total += off; max = Math.max(max, off);
}
fs.writeFileSync(OUT + 'packs/index.json', JSON.stringify(index));
let html = fs.readFileSync(OUT + 'index.html', 'utf8');
html = html.replace(/ crossorigin/g, '').replace(/<title>.*?<\/title>/, `<title>Regatta PLAYABLE-02</title>
  <meta name="claude:search" content="Przeglądarkowa gra żeglarska 3D: jacht na jeziorze Dąbie w Szczecinie w skali 1:1. Gracz steruje, ustawia szoty, robi zwroty i zmienia kamery. Wersja testowa z asystami Casual, Sport i Pro. Sailing simulator, symulator żeglarski.">`);
fs.writeFileSync(OUT + 'index.html', html);
const all = fs.readdirSync(OUT, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => fs.statSync(path.join(e.parentPath, e.name)).size);
console.log(`dist-pack: ${all.length} plików, ${(all.reduce((a, b) => a + b) / 1e6).toFixed(1)} MB; paczki: ${index.packs.length}, największa ${(max / 1e6).toFixed(1)} MB, bez szczegółów: ${coarse.size} kafelków`);
