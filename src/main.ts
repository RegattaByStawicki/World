import { Crowd } from './objects/humans';
let crowd: Crowd | null = null;
const blockState = new Map<Block, { bounds: [number, number, number, number]; st: 'idle' | 'start' | 'loading' | 'shown' | 'hidden' | 'failed' }>();
let lazyT = 0;
/** Doczytywanie/ukrywanie bloków wg odległości kamery (wycięcie w terenie NMPT tylko dla widocznych). */
function lazyBlocks() {
  const now = performance.now(); if (now - lazyT < 800 || !t3d) return; lazyT = now;
  const p = camera.position;
  for (const [B, st] of blockState) {
    const [x0, z0, x1, z1] = st.bounds;
    const d = Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(z0 - p.z, 0, p.z - z1));
    if (st.st === 'idle' && d < (QUALITY.mobile ? 600 : 1300) && ![...blockState.values()].some((o) => o.st === 'loading')) {   // po jednym naraz
      st.st = 'loading';
      B.load(scene.environment, renderer.capabilities.getMaxAnisotropy()).then(() => {
        scene.add(B.group); st.st = 'shown'; t3d?.setHole(st.bounds, true); console.info('kwadrat', B.meta.name);
      }).catch((e) => { st.st = 'failed'; console.warn('kwadrat:', e); });
    } else if (st.st === 'shown' && d > (QUALITY.mobile ? 1100 : 2400)) {
      // zwolnienie pamięci: nowy, niewczytany obiekt w miejsce starego
      t3d.setHole(st.bounds, false); B.dispose();
      const nb = new Block(B.baseUrl);
      blocks[blocks.indexOf(B)] = nb; blockState.delete(B); blockState.set(nb, { bounds: st.bounds, st: 'idle' });
    }
  }
}
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PALETTE } from './render/style';
import { buildSky } from './render/sky';
import { Ocean } from './world/ocean';
import { fieldRoot, fieldStats, updateFields } from './render/field';
import { initForest } from './world/forest';
import { splitCells, updateCells } from './render/cells';
import { Diag, gpuInfo } from './render/diag';
import { ProgressTracker, dataUrl, fetchWithProgress, loadImage, loadGray, nextFrame } from './core/loader';
import { QUALITY, type WorldMeta } from './core/geo';
import { buildTerrain, buildFarLand, sampleHeight, updateTerrain, type HeightField } from './world/terrain';
import { buildTrees } from './world/trees';
import { buildCentrum, footprints, insideRect } from './scenes/centrum';
import { buildOsmPort, pointInPoly } from './scenes/osmPort';
import { AreaManager, punchHole } from './world/areas';
import { buildBridges } from './world/bridges';
import { City } from './world/city';
import { buildStructures } from './world/structures';
import { buildShips, SHIPS } from './objects/ships';
import { buildLandmarks, LANDMARK_RECTS, OSM_OVERRIDES, OSM_REPLACED } from './scenes/landmarks';
import { mulberry32 } from './objects/batch';
import { FIXED, portsFromOsm, type Port } from './ports';
import { buildPins } from './world/pins';
import { Reeds } from './world/reeds';
import { buildHarborCranes } from './objects/cranes';
import { buildWaly, replacedByManualBridge } from './scenes/waly';
import { Sailing } from './sail/sailing';
import { showStart } from './sail/start';
import { AutoQuality } from './render/quality';
import { Walker } from './sail/walker';
import { Ghost } from './sail/ghost';
import { Terrain3D, punchCovered } from './world/terrain3d';
import { buildBridges3D } from './world/bridges3d';
import { Pipeline } from './render/pipeline';
import { Block } from './world/block';
import { buildHeroes, type Heroes } from './scenes/hero';
import { buildWalyDetail } from './scenes/walyDetail';
import { buildNEM } from './scenes/nem';
import { SUPPRESS } from './objects/building';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fill = $('loader-fill'), pctEl = $('loader-pct'), txt = $('loader-text');
const progress = new ProgressTracker((f, label) => {
  const p = Math.round(f * 100); fill.style.width = p + '%'; pctEl.textContent = p + '%'; txt.textContent = label;
});

// ---------- renderer / scena ----------
const renderer = new THREE.WebGLRenderer({ antialias: QUALITY.antialias, powerPreference: 'high-performance' });
renderer.setPixelRatio(QUALITY.pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.68;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const fog = new THREE.FogExp2(PALETTE.fog.getHex(), 0.0003);
scene.fog = fog;
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.3, 16000);
camera.position.set(100, 30, -205);

const controls = new OrbitControls(camera, renderer.domElement);
(window as any).__world = { camera, controls, scene };  // do zrzutów testowych
controls.target.set(22, 2, -58);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.485; controls.minDistance = 4; controls.maxDistance = 14000;
controls.screenSpacePanning = false; controls.zoomToCursor = true;
controls.listenToKeyEvents(window);
controls.keyPanSpeed = 25;

// słońce: późne popołudnie, od zachodu-północnego zachodu
// popołudnie: słońce od zachodu-północnego zachodu, naturalne niebo
const sunDir = new THREE.Vector3(-0.72, 0.42, -0.55).normalize();
const sky = buildSky(renderer, sunDir);
scene.add(sky.mesh); fog.color.copy(sky.horizon);
scene.add(fieldRoot);

const hemi = new THREE.HemisphereLight(0x9fc4ef, 0x6d6a55, 0.55); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d8, 3.3);
sun.castShadow = true;
sun.shadow.mapSize.set(QUALITY.mobile ? 1024 : 2048, QUALITY.mobile ? 1024 : 2048);
const S = QUALITY.mobile ? 40 : 90; Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 10, far: 1400 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.12; sun.shadow.radius = 2;
scene.add(sun, sun.target);

const water = new Ocean(renderer, sunDir, fog, sky.cube, (x, z) => heightAt(x, z));
scene.add(water.mesh, water.wake);
const uTime = water.uniforms.uTime as { value: number };
// potok renderowania: GTAO, woda z odbiciami, bloom, gradacja, SMAA (G — przełącz, ?lite — wyłączony)
const pipeline = new Pipeline(renderer, scene, camera);
pipeline.enabled = !QUALITY.mobile && !/[?&]lite/.test(location.search);
pipeline.setSize(innerWidth, innerHeight);
let lodK = 1;
addEventListener('keydown', (e) => { if ((e.key === 'g' || e.key === 'G') && !(e.target instanceof HTMLInputElement)) { pipeline.enabled = !pipeline.enabled; } });
(window as any).__pipeline = pipeline;
const quality = new AutoQuality(renderer, pipeline, QUALITY.mobile, (p) => {
  water.mirrorSize = p.mirror; lodK = p.lod;
  if (sun.shadow.mapSize.x !== p.shadow) { sun.shadow.mapSize.set(p.shadow, p.shadow); sun.shadow.map?.dispose(); (sun.shadow as any).map = null; }
}, () => fit(), (t) => sail?.say(t));
const diag = new Diag(renderer, quality, () => [`cienie ${sun.shadow.mapSize.x}   odbicia ${water.mirrorSize}   teren 3D ${t3d?.group.children.length ?? 0} kafelków`]);
(window as any).__diag = diag; (window as any).__quality = quality; (window as any).__fields = fieldStats; (window as any).__water = water;

function envFromSky() {
  scene.environment = sky.env;
  scene.environmentIntensity = 0.55;
}

// ---------- ładowanie ----------
let heightAt: (x: number, z: number) => number = () => 0;
let centrum: ReturnType<typeof buildCentrum> | null = null;
let pins: ReturnType<typeof buildPins> | null = null;
let areas: AreaManager | null = null;
let city: City | null = null;
let reeds: Reeds | null = null;
let sail: Sailing | null = null;
let t3d: Terrain3D | null = null;
let walker: Walker | null = null;
let ghost: Ghost | null = null;
let heroes: Heroes | null = null;
const blocks: Block[] = [];
(window as any).__blocks = blocks;

async function boot() {
  progress.add('meta', 1, 'Dane świata…');
  progress.add('czo', 3, 'Ortofotomapa Centrum Żeglarskiego (GUGiK)…');
  progress.add('rgo', 4, 'Ortofotomapa okolicy (GUGiK)…');
  progress.add('h', 1, 'Model terenu…');
  progress.add('lake', 3, 'Jezioro Dąbie — brzeg i teren (OSM)…');
  progress.add('west', 6, 'Mariny LOK, AZS, YKP, Pogoń (GUGiK + OSM)…');
  progress.add('t3d', 4, 'Mapa 3D: Dąbie, Odra, port (NMPT + ortofoto GUGiK)…');
  progress.add('build', 3, 'Budowanie sceny…');

  const meta: WorldMeta = await fetchWithProgress(dataUrl('world.json'), 'json', (f) => progress.set('meta', f));
  const hp = [0, 0]; const hset = () => progress.set('h', (hp[0] + hp[1]) / 2);
  const [czImg, rgImg, czH, rgH] = await Promise.all([
    loadImage(dataUrl('cz_ortho.jpg'), (f) => progress.set('czo', f)),
    loadImage(dataUrl('region_ortho.jpg'), (f) => progress.set('rgo', f)),
    loadGray(dataUrl('cz_height.png'), (f) => { hp[0] = f; hset(); }),
    loadGray(dataUrl('region_height.png'), (f) => { hp[1] = f; hset(); }),
  ]);
  const czF: HeightField = { ...czH, layer: meta.cz }, rgF: HeightField = { ...rgH, layer: meta.region };
  // całe Dąbie z OSM (jeśli dane są w buildzie)
  let lakeF: HeightField | null = null, lakeImg: ImageBitmap | HTMLImageElement | null = null;
  if (meta.lake) {
    const lp = [0, 0]; const lset = () => progress.set('lake', (lp[0] * 3 + lp[1]) / 4);
    const [img, lh] = await Promise.all([
      loadImage(dataUrl('lake_land.jpg'), (f) => { lp[0] = f; lset(); }),
      loadGray(dataUrl('lake_height.png'), (f) => { lp[1] = f; lset(); }),
    ]);
    lakeImg = img; lakeF = { ...lh, layer: meta.lake };
  } else progress.set('lake', 1);
  // zachód: LOK, AZS, YKP, Pogoń — ostre ortofoto w kafelkach + OSM
  let westF: HeightField | null = null; let westTiles: (ImageBitmap | HTMLImageElement)[] = []; let westOsm: any = null;
  if (meta.west) {
    const T = meta.west.tiles; const fr = new Array(T * T + 2).fill(0);
    const wset = () => progress.set('west', fr.reduce((a, b) => a + b, 0) / fr.length);
    const tileUrls: string[] = []; for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) tileUrls.push(`west_ortho_${i}_${j}.jpg`);
    const [wh, wo, ...imgs] = await Promise.all([
      loadGray(dataUrl('west_height.png'), (f) => { fr[0] = f; wset(); }),
      fetchWithProgress(dataUrl('west_osm.json'), 'json', (f) => { fr[1] = f; wset(); }),
      ...tileUrls.map((u, k) => loadImage(dataUrl(u), (f) => { fr[k + 2] = f; wset(); })),
    ]);
    westF = { ...(wh as any), layer: meta.west }; westOsm = wo; westTiles = imgs as any;
  } else progress.set('west', 1);
  // mapa 3D (NMPT 1 m + ortofoto 0.25 m) — jeśli dane są w buildzie
  t3d = new Terrain3D(scene, renderer.capabilities.getMaxAnisotropy());
  // „kwadraty” przebudowane od zera (block.ts): ich obszar jest wycięty z terenu NMPT
  try {
    const bi: { name: string; bounds: [number, number, number, number] }[] = await fetch(dataUrl('blocks/index.json')).then((r) => (r.ok ? r.json() : []));
    // bloki doczytywane w pobliżu kamery (lazyBlocks); blok startowy (Centrum) od razu
    for (const b of bi) { const B = new Block(dataUrl('blocks/' + b.name)); blocks.push(B); blockState.set(B, { bounds: b.bounds, st: 'idle' }); }
    for (const B of blocks) { const st = blockState.get(B)!; if (st.bounds[0] <= 0 && st.bounds[2] >= 0 && st.bounds[1] <= 0 && st.bounds[3] >= 0) { t3d.holes.push(st.bounds); st.st = 'start'; } }
  } catch (e) { console.warn('kwadraty:', e); }
  try { await t3d.init((f) => progress.set('t3d', f)); } catch (e) { console.warn('mapa 3D niedostępna:', e); t3d = null; progress.set('t3d', 1); }
  const in3d = (x: number, z: number) => !!t3d && t3d.covers(x, z);
  SUPPRESS.at = in3d;
  const outer = meta.lake ?? meta.region;
  const oldHeight = (x: number, z: number) => sampleHeight(czF, x, z) ?? (westF ? sampleHeight(westF, x, z) : null) ?? areas?.heightAt(x, z) ?? sampleHeight(rgF, x, z) ?? (lakeF ? sampleHeight(lakeF, x, z) : null)
    ?? (z > outer.extent.z1 || x < outer.extent.x0 || x > outer.extent.x1 || z < outer.extent.z0 ? 0.6 : -3);
  const blockH = (x: number, z: number) => { for (const b of blocks) { if (!b.meta || blockState.get(b)?.st !== 'shown') continue; const h = b.heightAt(x, z); if (h != null) return h; } return null; };
  for (const b of blocks) {
    const st = blockState.get(b)!; if (st.st !== 'start') continue;
    try { await b.load(scene.environment, renderer.capabilities.getMaxAnisotropy()); scene.add(b.group); st.st = 'shown'; console.info('kwadrat', b.meta.name, b.meta.buildings.length, 'budynków'); }
    catch (e) { console.warn('kwadrat:', e); st.st = 'failed'; }
  }
  heightAt = (x, z) => blockH(x, z) ?? (in3d(x, z) ? t3d!.heightAt(x, z) : null) ?? oldHeight(x, z);

  const tex = (img: ImageBitmap | HTMLImageElement) => {
    const t = new THREE.Texture(img as any); t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = !(img instanceof ImageBitmap); t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t;
  };
  const rng = mulberry32(20261201);
  progress.set('build', 0.1); await nextFrame();
  envFromSky();
  const czE = meta.cz.extent;
  const holes = [czE, ...(meta.west ? [meta.west.extent] : [])];
  const regionMesh = buildTerrain(rgF, tex(rgImg), holes);
  scene.add(regionMesh);
  if (westF && meta.west) {
    const T = meta.west.tiles, gw = westF.w, gh = westF.h;
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const range = { i0: Math.floor(i * (gw - 1) / T), i1: Math.floor((i + 1) * (gw - 1) / T), j0: Math.floor(j * (gh - 1) / T), j1: Math.floor((j + 1) * (gh - 1) / T) };
      scene.add(buildTerrain(westF, tex(westTiles[j * T + i]), [], range));
    }
  }
  scene.add(buildTerrain(czF, tex(czImg)));
  let lakeMesh: THREE.Mesh | null = null;
  if (lakeF && lakeImg) { lakeMesh = buildTerrain(lakeF, tex(lakeImg), [meta.region.extent]); scene.add(lakeMesh); }
  if ((meta as any).city) {
    const cm = (meta as any).city;
    city = new City(scene, cm.tile, cm.tiles, (x, z) => heightAt(x, z), in3d);
  }
  const farLand = buildFarLand(outer);
  const farPunch: THREE.Mesh[] = farLand.userData.punchable;
  if (meta.areas?.length) {
    areas = new AreaManager(scene, meta.areas, { rng, uTime, aniso: renderer.capabilities.getMaxAnisotropy(), tex, heightAt: (x, z) => heightAt(x, z) },
      (e) => [regionMesh, ...(lakeMesh ? [lakeMesh] : []), ...farPunch].map((m) => punchHole(m, e)),
      (name, loaded) => city?.setZoneHidden(name, loaded), in3d);
  }
  scene.add(farLand);
  if (t3d) {
    const old: THREE.Mesh[] = [regionMesh, ...(lakeMesh ? [lakeMesh] : []), ...farPunch];
    scene.traverse((o: any) => { if (o.isMesh && o.geometry?.attributes?.uv && o !== regionMesh && o !== lakeMesh && !farPunch.includes(o) && o.parent === scene && o.material?.map) old.push(o); });
    for (const m of old) punchCovered(m, in3d);
  }
  reeds = new Reeds(scene, uTime, (x, z) => heightAt(x, z));
  progress.set('build', 0.35); await nextFrame();

  centrum = buildCentrum({ uTime, aniso: renderer.capabilities.getMaxAnisotropy(), rng, heightAt });
  scene.add(centrum.group);
  progress.set('build', 0.5); await nextFrame();
  try {
    const br = await fetchWithProgress(dataUrl('bridges.json'), 'json', () => {});
    scene.add(buildBridges(br.filter((b: any) => !replacedByManualBridge(b.pts) && !b.pts.some(([x, z]: [number, number]) => in3d(x, z))), (x, z) => heightAt(x, z)));
    if (t3d) {
      const b3 = await fetchWithProgress(dataUrl('t3d/bridges.json'), 'json', () => {});
      const bg = buildBridges3D(b3.filter((b: any) => !replacedByManualBridge(b.p.map((q: number[]) => [q[0], q[1]]))));
      scene.add(bg); const ms: THREE.Mesh[] = []; bg.traverse((o) => { if ((o as THREE.Mesh).isMesh) ms.push(o as THREE.Mesh); }); for (const m of ms) splitCells(m, 400, 3500);
    }
  } catch (e) { console.warn('mosty:', e); }
  scene.add(buildShips(SHIPS, uTime));
  const anc = t3d?.index.anchors;
  const craneGround = (x: number, z: number) => { const k = `${x.toFixed(0)},${z.toFixed(0)}`; const v = anc?.cranes?.[k] ?? anc?.gantries?.[k]; return v != null ? v : in3d(x, z) ? Math.max(0.6, heightAt(x, z)) : 1.0; };
  scene.add(buildHarborCranes(craneGround));
  scene.add(buildWaly(renderer.capabilities.getMaxAnisotropy(), { terraces: !in3d(-4621, -3697), amRoof: anc?.akademia }));
  // gmachy nad Odrą: szczegółowe modele (teren pod nimi spłaszczony w danych 3D)
  if (t3d) {
    try {
      const hd = await fetchWithProgress(dataUrl('hero.json'), 'json', () => {});
      heroes = await buildHeroes(hd, scene.environment);
      scene.add(heroes.group);
      console.info('bohaterowie:', hd.buildings.length);
    } catch (e) { console.warn('bohaterowie:', e); }
    try { scene.add(buildWalyDetail(await fetchWithProgress(dataUrl('waly.json'), 'json', () => {}), scene.environment)); } catch (e) { console.warn('wały — detale:', e); }
    try { scene.add(buildNEM((x, z) => heightAt(x, z), uTime, mulberry32(4471), scene.environment)); } catch (e) { console.warn('North East Marina:', e); }
  }
  try {
    const st = await fetchWithProgress(dataUrl('structures.json'), 'json', () => {});
    if (st.length) scene.add(buildStructures(st, (x, z) => heightAt(x, z), rng, in3d, (x, z) => { const v = anc?.cranes?.[`${x.toFixed(0)},${z.toFixed(0)}`]; return v ?? null; }));
  } catch (e) { console.warn('struktury:', e); }
  progress.set('build', 0.55); await nextFrame();
  let westBuildings: [number, number][][] = [];
  if (westOsm) {
    const wp = buildOsmPort(westOsm, { uTime, aniso: renderer.capabilities.getMaxAnisotropy(), rng, heightAt, motorShare: 0.35, noBuildingsAt: in3d }, undefined, OSM_OVERRIDES, OSM_REPLACED);
    scene.add(wp.group);
    westBuildings = westOsm.buildings.map((b: any) => b.outer);
    console.info('west:', wp.piers, 'odcinków pomostów,', wp.yachts, 'jachtów,', wp.buildings, 'budynków');
  }
  // obiekty charakterystyczne: hala YKP, zimowisko LOK, niebieska hala, kopuła…
  {
    const lm = buildLandmarks(rng, uTime, renderer.capabilities.getMaxAnisotropy(),
      (x, z) => heightAt(x, z) > 0.5 && !westBuildings.some((pg) => pointInPoly(x, z, pg)));
    // napisy na dachach w „kwadratach” robi block.ts (na nowych dachach)
    const drop: THREE.Object3D[] = [];
    lm.traverse((o) => { if ((o as THREE.Mesh).geometry?.type === 'PlaneGeometry' && blocks.some((b) => b.meta && b.covers(o.position.x, o.position.z))) drop.push(o); });
    for (const o of drop) o.parent?.remove(o);
    scene.add(lm);
  }
  progress.set('build', 0.7); await nextFrame();

  const fps = [...footprints(), ...LANDMARK_RECTS];
  const czTrees = meta.cz.trees.filter(([x, z]) => heightAt(x, z) > 0.3 && !fps.some((r) => insideRect(x, z, r)));
  const inCz = (x: number, z: number) => x > czE.x0 && x < czE.x1 && z > czE.z0 && z < czE.z1;
  const wE = meta.west?.extent;
  const inWest = (x: number, z: number) => !!wE && x > wE.x0 && x < wE.x1 && z > wE.z0 && z < wE.z1;
  const rgTrees = meta.region.trees.filter(([x, z]) => !inCz(x, z) && !inWest(x, z) && heightAt(x, z) > 0.3 && !LANDMARK_RECTS.some((r) => insideRect(x, z, r))).slice(0, QUALITY.regionTrees);
  const westTrees = (meta.west?.trees ?? []).filter(([x, z]) => heightAt(x, z) > 0.3 && !westBuildings.some((pg) => pointInPoly(x, z, pg)) && !LANDMARK_RECTS.some((r) => insideRect(x, z, r)));
  buildTrees([...czTrees, ...westTrees, ...rgTrees].filter(([x, z]) => !in3d(x, z)), (x, z) => Math.max(heightAt(x, z), 0.5), rng);
  $('attrib').textContent = [meta.osmAttribution, meta.attribution].filter(Boolean).join(' · ');
  if (meta.marinas?.length) {
    const osmPorts = portsFromOsm(meta.marinas);
    PORTS = [...FIXED, ...osmPorts.filter((p) => p.group === 'Mariny i przystanie'), ...osmPorts.filter((p) => p.group !== 'Mariny i przystanie')];
    pins = buildPins(meta.marinas, heightAt);
    scene.add(pins.group);
  }
  progress.set('build', 1);
  sun.position.copy(sunDir).multiplyScalar(600); sun.target.position.set(0, 0, 0);
  initForest(renderer, sun, hemi, scene.environment, scene.environmentIntensity);
  await nextFrame();

  renderer.compile(scene, camera);
  $('loader').classList.add('done');
  $('hud').hidden = false;
  setTimeout(() => ($('hint').style.opacity = '0'), 9000);
  setupPorts();
  sail = new Sailing(scene, camera, controls, (x, z) => heightAt(x, z), water, () => { flight = null; $('ports').hidden = true; });
  (window as any).__world.sail = sail; (window as any).__world.t3d = t3d;
  setupModes();
  const hp2 = new URLSearchParams(location.hash.slice(1)).get('port') ?? location.hash.slice(1);
  const start = PORTS.find((p) => p.id === hp2);
  if (start) { flyTo(start); if (flight) flight.dur = 1; }
  else showStart(sail, () => $('btn-sail').click());
  quality.buttons($('set-gfx'));
  $('set-diag').onclick = () => { diag.toggle(); $('set-diag').classList.toggle('on', diag.on); };
  if (gpuInfo(renderer).software) toast('Przeglądarka rysuje bez karty graficznej — włącz akcelerację sprzętową w jej ustawieniach');
}

// ---------- szybka podróż między portami ----------
let flight: { t0: number; dur: number; fromP: THREE.Vector3; fromT: THREE.Vector3; toP: THREE.Vector3; toT: THREE.Vector3; arc: number } | null = null;

let PORTS: Port[] = FIXED;
function flyTo(p: Port) {
  const [tx, tz] = p.target;
  const toT = new THREE.Vector3(tx, Math.max(0.5, heightAt(tx, tz)), tz);
  const toP = toT.clone().add(new THREE.Vector3(...p.view));
  const dist = toT.distanceTo(controls.target);
  flight = { t0: performance.now(), dur: Math.min(5200, 1600 + dist * 1.4), fromP: camera.position.clone(), fromT: controls.target.clone(), toP, toT, arc: Math.min(900, dist * 0.35) };
  $('place-name').textContent = p.name; $('place-sub').textContent = p.sub;
  const a = areas?.find(tx, tz, 300); if (a) areas!.ensure(a.name);
}

function setupPorts() {
  const panel = $('ports');
  panel.innerHTML = '';
  let group = '';
  for (const p of PORTS) {
    if (p.group !== group) {
      group = p.group; const h = document.createElement('div'); h.className = 'port-group'; h.textContent = group; panel.appendChild(h);
    }
    const btn = document.createElement('button'); btn.className = 'port';
    const t = document.createElement('span'); t.textContent = p.name;
    const sm = document.createElement('small'); sm.textContent = p.sub;
    btn.append(t, sm);
    btn.onclick = () => { panel.hidden = true; sail?.exit(); flyTo(p); };
    panel.appendChild(btn);
  }
  $('btn-ports').onclick = () => (panel.hidden = !panel.hidden);
}

// ---------- tryby: żeglowanie / spacer / przenoszenie (testy) ----------
function toast(t: string) {
  let el = document.getElementById('mode-toast');
  if (!el) { el = document.createElement('div'); el.id = 'mode-toast'; el.className = 'toast'; $('hud').appendChild(el); }
  el.textContent = t; el.hidden = false; clearTimeout((el as any)._t); (el as any)._t = setTimeout(() => (el!.hidden = true), 2600);
}
/** Najbliższy punkt spełniający warunek (spirala), do r m. */
function nearest(x: number, z: number, ok: (x: number, z: number) => boolean, r = 300) {
  if (ok(x, z)) return { x, z };
  for (let d = 2; d <= r; d += 2) for (let k = 0; k < Math.max(8, d); k++) {
    const a = (k / Math.max(8, d)) * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    if (ok(px, pz)) return { x: px, z: pz };
  }
  return null;
}
let picking = false;
function setupModes() {
  crowd = new Crowd(scene, import.meta.env.BASE_URL);
  walker = new Walker(scene, camera, controls, (x, z) => heroes?.inside(x, z) ?? heightAt(x, z), toast);
  (window as any).__world.walker = walker;
  const grp = document.querySelector('.top-btns')!;
  const mk = (id: string, label: string, title: string) => { const b = document.createElement('button'); b.id = id; b.className = 'btn'; b.textContent = label; b.title = title; grp.insertBefore(b, $('btn-ports')); return b; };
  const bEng = mk('btn-engine', '⚙ Silnik', 'Silnik / żagle (M)');
  const bWalk = mk('btn-walk', '🚶 Spacer', 'Zejdź postacią na ląd');
  const bMove = mk('btn-move', '📍 Przenieś', 'Kliknij na mapie: przenieś jacht (woda) albo postać (ląd)');
  const bSail = $('btn-sail');
  if (!matchMedia('(pointer: coarse)').matches) {   // tryb ducha: tylko komputer
    ghost = new Ghost(camera, controls, renderer.domElement, (x, z) => Math.max(0, heightAt(x, z)), toast);
    (window as any).__world.ghost = ghost;
    const bGhost = mk('btn-ghost', '👻 Duch', 'Swobodny lot nad mapą (H)');
    const toggleGhost = () => {
      flight = null;
      if (ghost!.active) { ghost!.exit(); bGhost.classList.remove('on'); return; }
      if (sail?.active) sail.exit(true);
      if (walker?.active) walker.exit();
      ghost!.enter(); bGhost.classList.add('on'); refresh();
    };
    bGhost.onclick = toggleGhost;
    addEventListener('keydown', (e) => { if ((e.key === 'h' || e.key === 'H') && !(e.target instanceof HTMLInputElement)) toggleGhost(); });
  }
  const refresh = () => {
    const s = !!sail?.active, w = !!walker?.active;
    bSail.textContent = s ? 'Wyjdź' : w ? '⛵ Na jacht' : '⛵ Płyń';
    bEng.hidden = !s;
    bWalk.textContent = w ? 'Wyjdź' : s ? '🚶 Na ląd' : '🚶 Spacer';
    bMove.classList.toggle('on', picking);
  };
  const boardBoat = () => {
    if (!sail) return;
    const walking = !!walker?.active;
    walker?.exit();
    if (sail.parked) sail.enter({ x: sail.pos.x, z: sail.pos.z });
    else {
      // brak zaparkowanego jachtu: najbliższa woda przy postaci albo oglądanym miejscu, a przy Centrum — otwarta woda
      const from = walking ? { x: walker!.x, z: walker!.z } : { x: controls.target.x, z: controls.target.z };
      const p = walking || Math.hypot(from.x, from.z) > 700 ? nearest(from.x, from.z, (x, z) => heightAt(x, z) < -0.8, 400) : null;
      sail.enter(p ?? undefined);
    }
    refresh();
  };
  bSail.onclick = () => { flight = null; ghost?.exit(); document.getElementById('btn-ghost')?.classList.remove('on'); if (sail?.active) sail.exit(); else boardBoat(); refresh(); };
  sail!.onEnterKey = () => bSail.click();
  bEng.onclick = () => { sail?.setEngine(!sail.engine); };
  bWalk.onclick = () => {
    flight = null; ghost?.exit(); document.getElementById('btn-ghost')?.classList.remove('on');
    if (walker!.active) { walker!.exit(); refresh(); return; }
    let from = { x: controls.target.x, z: controls.target.z };
    if (sail?.active) { from = sail.pos; }
    const p = nearest(from.x, from.z, (x, z) => walker!.canStand(x, z), sail?.active ? 60 : 400);
    if (!p) { toast('Brak lądu w pobliżu — podpłyń bliżej brzegu albo pomostu'); return; }
    if (sail?.active) sail.exit(true);
    walker!.enter(p.x, p.z);
    refresh();
  };
  bMove.onclick = () => { picking = !picking; renderer.domElement.style.cursor = picking ? 'crosshair' : ''; if (picking) toast('Kliknij miejsce na mapie: woda — jacht, ląd — postać'); refresh(); };
  // klik (bez przeciągania) w trybie przenoszenia
  let down: { x: number; y: number } | null = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!picking || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const hit = pickPoint(e.clientX, e.clientY);
    picking = false; renderer.domElement.style.cursor = '';
    if (!hit) { toast('Nie trafiono w mapę'); refresh(); return; }
    const water = heightAt(hit.x, hit.z) < -0.6 && !walker!.canStand(hit.x, hit.z);
    if (water) {
      walker!.exit();
      if (!sail!.placeAt(hit.x, hit.z)) toast('Tu jest za płytko');
    } else {
      if (sail?.active) sail.exit(true);
      if (!walker!.active) { if (!walker!.enter(hit.x, hit.z)) toast('Tu nie da się stanąć'); }
      else { walker!.exit(); walker!.enter(hit.x, hit.z); }
    }
    refresh();
  });
  addEventListener('keydown', (e) => { if ((e.key === 'p' || e.key === 'P') && !(e.target instanceof HTMLInputElement)) bMove.click(); });
  setInterval(refresh, 500);
  refresh();
}
/** Punkt na mapie pod kursorem: teren 3D (raycast) albo powierzchnia wody. */
function pickPoint(cx: number, cy: number) {
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1), camera);
  // marsz po promieniu do mapy wysokości (siatki terenu nie trzymają już kopii w pamięci komputera)
  const o = rc.ray.origin, d = rc.ray.direction, at = (t: number) => o.y + d.y * t - Math.max(0, heightAt(o.x + d.x * t, o.z + d.z * t));
  let a = 0, b = 0.5;
  while (b < 9000 && at(b) > 0) { a = b; b += Math.max(0.5, b * 0.02); }
  if (b >= 9000) return null;
  for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (at(m) > 0) a = m; else b = m; }
  return new THREE.Vector3(o.x + d.x * b, Math.max(0, heightAt(o.x + d.x * b, o.z + d.z * b)), o.z + d.z * b);
}

// ---------- pętla ----------
let last = performance.now();
const tmp = new THREE.Vector3();
function frame() {
  const now = performance.now(); const dt = Math.min((now - last) / 1000, 0.1); last = now;
  diag.begin();
  if (flight) {
    const k = Math.min(1, (performance.now() - flight.t0) / flight.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(flight.fromP, flight.toP, e); camera.position.y += Math.sin(Math.PI * e) * flight.arc;
    controls.target.lerpVectors(flight.fromT, flight.toT, e);
    if (k >= 1) flight = null;
  }
  sail?.update(dt, uTime.value);
  walker?.update(dt);
  ghost?.update(dt);
  if (sail?.active) { water.setWind(sail.wind.from, sail.wind.tws); }
  if (!sail?.ownsCamera) controls.update();
  // kamera nie wchodzi pod wodę/teren
  const g = Math.max(0, heightAt(camera.position.x, camera.position.z));
  if (camera.position.y < g + 1.6) camera.position.y = g + 1.6;
  sky.mesh.position.copy(camera.position);
  // precyzja głębi: bliska płaszczyzna rośnie z wysokością (z lotu ptaka woda i ląd się nie „gryzą”)
  const near = THREE.MathUtils.clamp((camera.position.y - g) * 0.02, 0.3, 60);
  if (Math.abs(near - camera.near) > 0.05) { camera.near = near; camera.updateProjectionMatrix(); }
  // mgła rzednie z wysokością — z góry widać całe jezioro
  fog.density = 0.00022 / (1 + Math.max(0, camera.position.y - 40) / 300);
  water.uniforms.uFogDensity.value = fog.density;
  // cień podąża za punktem obserwacji (skok co 8 m — bez migotania)
  tmp.copy(controls.target); tmp.x = Math.round(tmp.x / 8) * 8; tmp.z = Math.round(tmp.z / 8) * 8; tmp.y = 0;
  sun.target.position.copy(tmp); sun.position.copy(tmp).addScaledVector(sunDir, 600);
  const d = camera.position.distanceTo(controls.target);
  const Sz = QUALITY.mobile ? THREE.MathUtils.clamp(d * 1.2, 34, 160) : THREE.MathUtils.clamp(d * 1.6, 80, 420);
  if (Math.abs(sun.shadow.camera.right - Sz) > Sz * 0.12) { Object.assign(sun.shadow.camera, { left: -Sz, right: Sz, top: Sz, bottom: -Sz }); sun.shadow.camera.updateProjectionMatrix(); }
  centrum?.update(uTime.value);
  pins?.update(camera);
  areas?.update(controls.target, camera.position.y);
  t3d?.update(camera);
  lazyBlocks();
  for (const b of blocks) if (b.meta && blockState.get(b)?.st === 'shown') b.update(camera.position);
  crowd?.update(dt, camera.position);
  city?.update(controls.target, camera.position.y);
  reeds?.update(controls.target, camera.position.y);
  updateTerrain(camera.position); updateCells(camera.position, lodK); tidyShadows();
  updateFields(camera, Math.min(Sz, 120), lodK);
  water.update(dt, camera, controls.target);
  water.renderMirror(renderer, scene, camera);
  pipeline.render();
  diag.end(now);
  quality.tick(now);
  requestAnimationFrame(frame);
}

/** Cień rzucają tylko rzeczy, które mieszczą się w zasięgu mapy cieni; wielkie zbiorcze siatki odpadają zawsze (rysowały się w całości drugi raz). */
let shT = 0; const shOn = new WeakSet<THREE.Object3D>();
function tidyShadows() {
  const now = performance.now(); if (now - shT < 700) return; shT = now; const c = controls.target, R = sun.shadow.camera.right * 1.3;
  const walk = (o: THREE.Object3D) => {
    if (!o.visible || o === fieldRoot || o === t3d?.group || o.name === 'moj-jacht') return; const m = o as THREE.Mesh;
    if (m.isMesh && (m.castShadow || shOn.has(m))) {
      shOn.add(m); const im = m as THREE.InstancedMesh; if (im.isInstancedMesh && !im.boundingSphere) im.computeBoundingSphere(); const s = im.isInstancedMesh ? im.boundingSphere! : m.geometry.boundingSphere;
      if (s) { sphere.copy(s).applyMatrix4(m.matrixWorld); m.castShadow = sphere.radius < 450 && Math.hypot(sphere.center.x - c.x, sphere.center.z - c.z) < R + sphere.radius; }
    }
    for (const k of o.children) walk(k);
  };
  walk(scene);
}
const sphere = new THREE.Sphere();

function fit() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 0.8 ? 68 : 52;   // pion na telefonie — szerszy kadr
  camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); pipeline.setSize(innerWidth, innerHeight);
}
addEventListener('resize', fit); fit();

(import.meta.env.VITE_PACKED ? import('./core/pack').then((m) => m.initPacks(import.meta.env.BASE_URL)) : Promise.resolve()).then(boot).then(() => requestAnimationFrame(frame)).catch((e) => { txt.textContent = 'Błąd ładowania: ' + (e?.message ?? e); console.error(e); });
// pierwsza klatka nieba za ekranem ładowania
renderer.render(scene, camera);
