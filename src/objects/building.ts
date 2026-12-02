import * as THREE from 'three';

// Budynki: prawdziwy obrys (prostokąt lub wielokąt), dach (dwuspadowy / czterospadowy / płaski),
// elewacja z oknami z tekstury proceduralnej w skali metrycznej (okno co ~3 m, kondygnacja 3 m).

const texCache = new Map<string, THREE.CanvasTexture>();

export type Facade = 'house' | 'office' | 'hall' | 'cabin';

export function facadeTexture(wall: string, kind: Facade, aniso: number) {
  const key = wall + kind;
  if (texCache.has(key)) return texCache.get(key)!;
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = wall; g.fillRect(0, 0, 128, 128);
  // delikatna faktura tynku
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
  if (kind === 'cabin') {
    for (let y = 0; y < 128; y += 9) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, y, 128, 1.5); }
  }
  const glass = g.createLinearGradient(0, 0, 0, 128); glass.addColorStop(0, '#3d5566'); glass.addColorStop(1, '#1c2731');
  if (kind === 'hall') {
    g.fillStyle = glass; g.fillRect(8, 14, 112, 18);
    g.fillStyle = 'rgba(255,255,255,.7)'; for (let x = 8; x <= 120; x += 28) g.fillRect(x, 14, 2, 18);
    g.fillStyle = 'rgba(0,0,0,0.12)'; for (let x = 0; x < 128; x += 8) g.fillRect(x, 40, 1, 88);
  } else {
    const ww = kind === 'office' ? 56 : kind === 'cabin' ? 40 : 44, wh = kind === 'cabin' ? 44 : 58;
    const x0 = (128 - ww) / 2, y0 = kind === 'cabin' ? 40 : 30;
    g.fillStyle = '#f4f4f2'; g.fillRect(x0 - 4, y0 - 4, ww + 8, wh + 8);       // ościeżnica
    g.fillStyle = glass; g.fillRect(x0, y0, ww, wh);
    g.fillStyle = '#f4f4f2'; g.fillRect(x0 + ww / 2 - 1.5, y0, 3, wh); g.fillRect(x0, y0 + wh * 0.32, ww, 3);
    g.fillStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo(x0, y0 + wh); g.lineTo(x0 + ww * 0.5, y0); g.lineTo(x0 + ww * 0.7, y0); g.lineTo(x0 + ww * 0.2, y0 + wh); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x0 - 6, y0 + wh + 4, ww + 12, 4);   // parapet cień
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
  texCache.set(key, t); return t;
}

export function roofTexture(color: string, tiles: boolean, aniso: number) {
  const key = 'roof' + color + tiles;
  if (texCache.has(key)) return texCache.get(key)!;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d')!;
  g.fillStyle = color; g.fillRect(0, 0, 64, 64);
  if (tiles) { for (let y = 0; y < 64; y += 8) { g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, y, 64, 2); for (let x = (y / 8) % 2 ? 0 : 8; x < 64; x += 16) g.fillRect(x, y, 1.5, 8); } }
  else { for (let x = 0; x < 64; x += 8) { g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(x, 0, 2, 64); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
  texCache.set(key, t); return t;
}

export interface BuildingSpec {
  x: number; z: number; w: number; d: number; rot?: number;   // w wzdłuż lokalnego x, d wzdłuż z
  floors: number; floorH?: number; ground?: number;
  roof: 'gable' | 'hip' | 'flat' | 'mono';
  roofH?: number; ridgeAlongX?: boolean;
  wall: string; roofColor: string; tiles?: boolean; facade?: Facade;
}

/** Gdzie budynki są już w mapie 3D (NMPT) — ręczne bryły pomijamy. */
export const SUPPRESS: { at: ((x: number, z: number) => boolean) | null } = { at: null };

export function buildBuilding(s: BuildingSpec, aniso = 4): THREE.Group {
  const grp = new THREE.Group();
  if (SUPPRESS.at?.(s.x, s.z)) return grp;
  const fh = s.floorH ?? 3, H = s.floors * fh, y0 = s.ground ?? 0.9;
  const facade = s.facade ?? 'house';
  const wallMat = new THREE.MeshStandardMaterial({ map: facadeTexture(s.wall, facade, aniso), roughness: 0.9 });
  // ściany z UV w metrach (okno co 3.2 m)
  const geo = new THREE.BoxGeometry(s.w, H, s.d);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute, pos = geo.getAttribute('position');
  for (let i = 0; i < uv.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), nx = Math.abs(geo.getAttribute('normal').getX(i));
    const along = nx > 0.5 ? z : x;
    uv.setXY(i, (along + 50) / 3.2, (y + H / 2) / fh);
  }
  const walls = new THREE.Mesh(geo, wallMat); walls.position.y = y0 + H / 2; walls.castShadow = walls.receiveShadow = true;
  grp.add(walls);
  // cokół
  const base = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.1, 0.5, s.d + 0.1), new THREE.MeshStandardMaterial({ color: 0x77736b, roughness: 1 }));
  base.position.y = y0 + 0.2; grp.add(base);

  const roofMat = new THREE.MeshStandardMaterial({ map: roofTexture(s.roofColor, !!s.tiles, aniso), roughness: 0.8, side: THREE.DoubleSide });
  const rh = s.roofH ?? (s.roof === 'flat' ? 0 : Math.min(s.w, s.d) * 0.33);
  const over = 0.45;
  let roof: THREE.Mesh;
  if (s.roof === 'flat') {
    roof = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.3, 0.35, s.d + 0.3), new THREE.MeshStandardMaterial({ color: s.roofColor, roughness: 0.9 }));
    roof.position.y = y0 + H + 0.17;
  } else {
    const along = s.ridgeAlongX ?? s.w >= s.d;
    const Lr = (along ? s.w : s.d) + over * 2, Wr = (along ? s.d : s.w) + over * 2;
    const hw = Wr / 2, hl = Lr / 2;
    const inset = s.roof === 'hip' ? Math.min(hw, hl * 0.6) : s.roof === 'mono' ? 0 : 0;
    // wierzchołki w lokalnym (l = wzdłuż kalenicy, c = w poprzek)
    let v: number[][];
    let f: number[][];
    if (s.roof === 'mono') {
      v = [[-hl, -hw, rh], [hl, -hw, rh], [hl, hw, 0], [-hl, hw, 0]]; f = [[0, 1, 2], [0, 2, 3]];
    } else {
      v = [[-hl, -hw, 0], [hl, -hw, 0], [hl, hw, 0], [-hl, hw, 0], [-hl + inset, 0, rh], [hl - inset, 0, rh]];
      f = [[0, 1, 5], [0, 5, 4], [2, 3, 4], [2, 4, 5], [1, 2, 5], [3, 0, 4]];
    }
    const p: number[] = [], u: number[] = [];
    for (const tri of f) for (const k of tri) {
      const [l, c, h] = v[k];
      const X = along ? l : c, Z = along ? c : l;
      p.push(X, h, Z); u.push(l / 2.5, (Math.abs(c) + h) / 2.5);
    }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); rg.computeVertexNormals();
    roof = new THREE.Mesh(rg, roofMat); roof.position.y = y0 + H;
    if (s.roof === 'gable') {
      // szczyty (trójkąty ścian)
      const gp: number[] = [];
      for (const sgn of [-1, 1]) { const l = sgn * (hl - over); const a = [l, -hw + over, 0], b = [l, hw - over, 0], c = [l, 0, rh * (hw - over) / hw];
        for (const q of [a, b, c]) gp.push(along ? q[0] : q[1], q[2], along ? q[1] : q[0]); }
      const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gg.computeVertexNormals();
      const gable = new THREE.Mesh(gg, new THREE.MeshStandardMaterial({ color: s.wall, roughness: 0.9, side: THREE.DoubleSide }));
      gable.position.y = y0 + H; grp.add(gable); gable.castShadow = true;
    }
  }
  roof.castShadow = roof.receiveShadow = true; grp.add(roof);
  grp.position.set(s.x, 0, s.z); grp.rotation.y = s.rot ?? 0;
  return grp;
}
