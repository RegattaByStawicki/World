#!/usr/bin/env node
// Pobiera dane OSM dla Małego i Dużego Dąbia z Overpass API i zapisuje je w lokalnych metrach świata
// (public/data/osm.json). Uruchamiane w GitHub Actions (sandbox Claude nie ma dostępu do overpass-api.de).
// Dane © OpenStreetMap contributors, licencja ODbL.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'osm.json');
const BBOX = [53.37, 14.50, 53.51, 14.80]; // S, W, N, E — Dąbie + śródmieście, port i stocznie
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

// ta sama projekcja co src/core/geo.ts
const LAT0 = 53.3965, LON0 = 14.63525, p = (LAT0 * Math.PI) / 180;
const MLAT = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
const MLON = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p);
const loc = (lat, lon) => [Math.round((lon - LON0) * MLON * 10) / 10, Math.round(-(lat - LAT0) * MLAT * 10) / 10];

const b = BBOX.join(',');
// kilka mniejszych zapytań zamiast jednego dużego (Overpass bywa przeciążony)
const GROUPS = {
  woda: `nwr["natural"="water"](${b}); nwr["waterway"~"riverbank|river|canal|dock"](${b}); nwr["place"~"island|islet"](${b});`,
  porty: `nwr["man_made"~"pier|breakwater|groyne|quay"](${b}); nwr["leisure"~"marina|slipway"](${b}); nwr["seamark:type"](${b}); way["bridge"="yes"](${b}); nwr["man_made"~"crane|silo|storage_tank|tower|chimney"](${b}); nwr["building"="ship"](${b});`,
  teren: `nwr["landuse"~"forest|grass|meadow|residential|industrial|allotments"](${b}); nwr["natural"~"wood|wetland|scrub|beach"](${b});`,
  drogi: `way["highway"](${b}); way["railway"="rail"](${b});`,
  budynki: `nwr["building"](${b});`,
  drzewa: `node["natural"="tree"](${b});`,
};
const ENDS = [...ENDPOINTS, 'https://overpass.private.coffee/api/interpreter'];

async function query(name, body) {
  const q = `[out:json][timeout:180];(${body});out geom qt;`;
  for (let attempt = 0; attempt < 7; attempt++) {
    for (const url of ENDS) {
      try {
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RegattaByStawicki-World/0.1 (github.com/RegattaByStawicki/World)' } });
        if (r.ok) { const j = await r.json(); console.log(name, url, j.elements.length); return j.elements; }
        console.warn(name, url, r.status);
      } catch (e) { console.warn(name, url, e.message); }
    }
    await new Promise((res) => setTimeout(res, 30000 * (attempt + 1)));
  }
  throw new Error('Overpass niedostępny: ' + name);
}

async function overpass() {
  const seen = new Set(), elements = [];
  // każde zapytanie w 4 częściach (2x2), żeby nie przekraczać limitów serwerów
  const [S, W, N, E] = BBOX, ms = (S + N) / 2, mw = (W + E) / 2;
  const parts = [[S, W, ms, mw], [S, mw, ms, E], [ms, W, N, mw], [ms, mw, N, E]].map((q) => q.join(','));
  for (const [name, body] of Object.entries(GROUPS)) {
    for (const [pi, part] of parts.entries()) {
      for (const el of await query(`${name}#${pi + 1}`, body.split(b).join(part))) {
        const k = el.type + el.id; if (!seen.has(k)) { seen.add(k); elements.push(el); }
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  return { elements };
}

// sklejanie odcinków relacji w pierścienie
function stitch(ways) {
  const rings = []; const pool = ways.map((w) => w.slice());
  while (pool.length) {
    let ring = pool.shift();
    let guard = 0;
    while (guard++ < 10000) {
      const a = ring[0], z = ring[ring.length - 1];
      if (a[0] === z[0] && a[1] === z[1] && ring.length > 3) break;
      const i = pool.findIndex((w) => eq(w[0], z) || eq(w[w.length - 1], z) || eq(w[0], a) || eq(w[w.length - 1], a));
      if (i < 0) break;
      const w = pool.splice(i, 1)[0];
      if (eq(w[0], z)) ring = ring.concat(w.slice(1));
      else if (eq(w[w.length - 1], z)) ring = ring.concat(w.reverse().slice(1));
      else if (eq(w[w.length - 1], a)) ring = w.concat(ring.slice(1));
      else ring = w.reverse().concat(ring.slice(1));
    }
    if (ring.length > 3) rings.push(ring);
  }
  return rings;
}
const eq = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
const geomOf = (w) => (w.geometry || []).map((g) => [g.lat, g.lon]);
const toLocal = (ring) => ring.map(([la, lo]) => loc(la, lo));

function polygons(el) {
  if (el.type === 'way') { const g = geomOf(el); return g.length > 3 ? [{ outer: toLocal(g), inner: [] }] : []; }
  if (el.type === 'relation') {
    const outer = stitch(el.members.filter((m) => m.type === 'way' && m.role !== 'inner').map(geomOf).filter((g) => g.length));
    const inner = stitch(el.members.filter((m) => m.type === 'way' && m.role === 'inner').map(geomOf).filter((g) => g.length));
    return outer.map((o) => ({ outer: toLocal(o), inner: inner.map(toLocal) }));
  }
  return [];
}
const centroid = (el) => el.type === 'node' ? loc(el.lat, el.lon) : el.center ? loc(el.center.lat, el.center.lon)
  : (() => { const g = el.geometry ?? el.members?.flatMap((m) => m.geometry ?? []) ?? []; const n = g.length || 1; return loc(g.reduce((s, q) => s + q.lat, 0) / n, g.reduce((s, q) => s + q.lon, 0) / n); })();
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : undefined; };

const data = await overpass();
const out = { attribution: '© OpenStreetMap contributors (ODbL)', bbox: BBOX, generated: new Date().toISOString(),
  water: [], islands: [], piers: [], marinas: [], slipways: [], buildings: [], roads: [], rail: [], landuse: [], trees: [], seamarks: [], structures: [] };

for (const el of data.elements) {
  const t = el.tags || {};
  if (t.natural === 'water' || /riverbank|dock/.test(t.waterway || '')) out.water.push(...polygons(el));
  else if (/island|islet/.test(t.place || '')) out.islands.push(...polygons(el).map((pg) => ({ ...pg, name: t.name })));
  else if (/pier|breakwater|groyne|quay/.test(t.man_made || '')) {
    if (el.type === 'way') {
      const g = geomOf(el); const closed = g.length > 3 && eq(g[0], g[g.length - 1]);
      out.piers.push({ kind: t.man_made, area: closed && t.area !== 'no', pts: toLocal(g), width: num(t.width), floating: t.floating === 'yes', name: t.name });
    } else out.piers.push(...polygons(el).map((pg) => ({ kind: t.man_made, area: true, pts: pg.outer, name: t.name })));
  }
  else if (t.leisure === 'marina') out.marinas.push({ name: t.name, at: centroid(el), outline: polygons(el)[0]?.outer, website: t.website, operator: t.operator });
  else if (t.leisure === 'slipway') out.slipways.push({ at: centroid(el), pts: el.type === 'way' ? toLocal(geomOf(el)) : undefined, name: t.name });
  else if (t.building) for (const pg of polygons(el)) out.buildings.push({
    ...pg, type: t.building, levels: num(t['building:levels']), height: num(t.height), minLevel: num(t['building:min_level']),
    roof: t['roof:shape'], roofColour: t['roof:colour'], colour: t['building:colour'], material: t['building:material'], name: t.name,
  });
  else if (t.highway && el.type === 'way') out.roads.push({ kind: t.highway, pts: toLocal(geomOf(el)), bridge: t.bridge === 'yes', name: t.name, lanes: num(t.lanes), width: num(t.width) });
  else if (t.railway === 'rail' && el.type === 'way') out.rail.push({ pts: toLocal(geomOf(el)), bridge: t.bridge === 'yes' });
  else if (t.landuse || t.natural) {
    if (t.natural === 'tree') out.trees.push(loc(el.lat, el.lon));
    else out.landuse.push(...polygons(el).map((pg) => ({ ...pg, kind: t.landuse || t.natural })));
  }
  if (/crane|silo|storage_tank|tower|chimney/.test(t.man_made || '')) out.structures.push({ kind: t.man_made, at: centroid(el), outline: el.type !== 'node' ? polygons(el)[0]?.outer : undefined, height: num(t.height), name: t.name, crane: t['crane:type'] });
  if (t['seamark:type']) out.seamarks.push({ type: t['seamark:type'], at: centroid(el), name: t['seamark:name'] || t.name,
    colour: t[`seamark:${t['seamark:type']}:colour`], shape: t[`seamark:${t['seamark:type']}:shape`], light: t['seamark:light:character'] });
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out));
const counts = Object.fromEntries(Object.entries(out).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length]));
console.log('OSM zapisane:', OUT, counts);
