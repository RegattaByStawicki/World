#!/usr/bin/env python3
"""Mapa 3D „piksel po pikselu”: kafelki terenu z NMPT (GUGiK, 1 m, z dachami i koronami drzew) + ortofoto 0.25 m.

Wejście (.cache/, pobiera scripts/fetch3d.py): dsm/E_N.npy (bloki 1 km EPSG:2180), orto3d/i_j.jpg (bloki 512 m),
osm.json.gz (woda), src/objects/cranes.ts + public/data/structures.json (strefy dźwigów do wygładzenia).

Wyjście: public/data/t3d/
  index.json            — poziomy, listy kafelków (ląd / sama woda), kotwice (wysokości dla ręcznych obiektów)
  L<l>/<i>_<j>.bin      — wysokości 257×257 (int16, cm, różnice w wierszu, zlib); wiersz 0 = północ (z0)
  L<l>/<i>_<j>.jpg      — ortofoto 1024×1024 (L0: 0.25 m/px, L1: 0.5 m/px …)
Kafelek poziomu l ma bok 256·2^l m, wierzchołki co 2^l m. y gry = NMPT(EVRF2007) − poziom wody (0.25 m).

Woda: z OSM + NMPT. Obiekty nad wodą, które nie są zielone (mosty, statki, łodzie, pomosty), są usuwane —
w grze są osobne modele. Zielone (trzcinowiska, wyspy) zostają. Przy brzegu dno opada łagodnie.
Dźwigi i suwnice (ażurowe — w NMPT dają „ściany”) są wygładzane do poziomu terenu; modele stoją w grze."""
import gzip, json, math, os, re, sys, zlib, time
import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage as nd
sys.path.insert(0, os.path.dirname(__file__))
from region3d import tiles, TILE, LAT0, LON0, MLAT, MLON

ROOT = os.path.join(os.path.dirname(__file__), '..')
CACHE = os.path.join(ROOT, '.cache')
OUT = os.path.join(ROOT, 'public', 'data', 't3d')
WL = 0.25                 # poziom wody na Dąbiu/Odrze w NMPT (EVRF2007), z histogramu
LEVELS = 5
N = 257                   # wierzchołków na bok
OSZ = 1024                # ortofoto na kafelek
to92 = Transformer.from_crs(4326, 2180, always_xy=True)
WATER_FILL, OUT_FILL = -2.2, -50.0


class DSM:
    """NMPT w blokach `block` m (EPSG:2180) o oczku `res` m: .cache/<sub>/E_N.npy, wiersz 0 = północ."""
    def __init__(self, sub='dsm', block=1000, res=1.0):
        self.cache = {}; self.sub = sub; self.block_m = block; self.res = res; self.B = int(round(block / res))
    def block(self, E, Nn):
        k = (E, Nn)
        if k not in self.cache:
            p = os.path.join(CACHE, self.sub, f'{E}_{Nn}.npy')
            self.cache[k] = np.load(p).astype(np.float32) if os.path.exists(p) else None
            if len(self.cache) > 24: self.cache.pop(next(iter(self.cache)))
        return self.cache[k]

    def sample(self, Ee, Nn):
        """Dwuliniowo w punktach (E, N); NaN, gdzie brak danych."""
        bm, B, res = self.block_m, self.B, self.res
        e0, e1 = int(Ee.min() // bm), int(Ee.max() // bm); n0, n1 = int(Nn.min() // bm), int(Nn.max() // bm)
        W, H = (e1 - e0 + 1) * B, (n1 - n0 + 1) * B
        mos = np.full((H, W), np.nan, np.float32)
        for be in range(e0, e1 + 1):
            for bn in range(n0, n1 + 1):
                b = self.block(be, bn)
                if b is None: continue
                r = (n1 - bn) * B; c = (be - e0) * B
                mos[r:r + B, c:c + B] = b
        col = (Ee - e0 * bm) / res - 0.5; row = ((n1 + 1) * bm - Nn) / res - 0.5
        c0 = np.clip(np.floor(col).astype(int), 0, W - 2); r0 = np.clip(np.floor(row).astype(int), 0, H - 2)
        fc = np.clip(col - c0, 0, 1); fr = np.clip(row - r0, 0, 1)
        v = (mos[r0, c0] * (1 - fc) + mos[r0, c0 + 1] * fc) * (1 - fr) + (mos[r0 + 1, c0] * (1 - fc) + mos[r0 + 1, c0 + 1] * fc) * fr
        return v


TREE_DT = np.dtype([('x', '<u2'), ('z', '<u2'), ('h', 'u1'), ('r', 'u1'), ('t', 'u1'), ('c', 'u1', 3)])   # x,z: cm w kafelku; h: 0.25 m; r: 0.1 m


def enc_heights(h, cls, trees=None):
    """[u32 la][zlib: int16 cm, różnice w wierszu][u32 lb][zlib: uint8 klasa 0 grunt / 1 budynek / 2 roślinność / 3 woda][zlib: drzewa]"""
    q = np.clip(np.round(h * 100), -32000, 32000).astype(np.int32)
    d = q.copy(); d[:, 1:] = q[:, 1:] - q[:, :-1]
    a = zlib.compress(d.astype('<i2').tobytes(), 9); b = zlib.compress(cls.astype(np.uint8).tobytes(), 9)
    c = zlib.compress((trees if trees is not None else np.zeros(0, TREE_DT)).tobytes(), 9)
    return len(a).to_bytes(4, 'little') + a + len(b).to_bytes(4, 'little') + b + c


def find_trees(h, ground, veg, rgb, size, n=None):
    """Korony drzew z NMPT: lokalne maksima wysokości koron (CHM) w roślinności. Zwraca rekordy TREE_DT
    (x, z w cm od narożnika kafelka) i maskę pikseli koron (do spłaszczenia — drzewa są w grze modelami)."""
    n = n or N
    step = size / (n - 1)
    chm = np.where(veg, h - ground, 0).astype(np.float32)
    sm = nd.gaussian_filter(chm, 1.0 / step)
    peaks = (sm == nd.maximum_filter(sm, size=max(3, int(round(5 / step))))) & veg & (chm > 2.5)
    ys, xs = np.nonzero(peaks)
    tall = veg & (chm > 1.8)
    if not len(xs): return np.zeros(0, TREE_DT), tall
    rad = nd.distance_transform_edt(tall)
    out = np.zeros(len(xs), TREE_DT)
    out['x'] = np.clip(np.round(xs * step * 100), 0, 65535); out['z'] = np.clip(np.round(ys * step * 100), 0, 65535)
    hh = chm[ys, xs] + 0.3
    out['h'] = np.clip(np.round(hh * 4), 0, 255)
    r = np.clip(np.maximum(rad[ys, xs] * step, 0.22 * hh), 1.2, 7.5)
    out['r'] = np.clip(np.round(r * 10), 0, 255)
    col = nd.uniform_filter(rgb, (max(3, int(round(3 / step))),) * 2 + (1,))[ys, xs]
    out['c'] = np.clip(col, 0, 255).astype(np.uint8)
    lum = col @ np.array([0.3, 0.59, 0.11])
    out['t'] = ((lum < 52) & (hh > 9)).astype(np.uint8)      # ciemne, wysokie — iglaste
    return out, tall


def crane_zones():
    """Strefy wygładzania: koła wokół dźwigów (ręcznych + OSM) i prostokąty suwnic."""
    src = open(os.path.join(ROOT, 'src', 'objects', 'cranes.ts'), encoding='utf-8').read()
    circ = [(float(a), float(b), 16.0) for a, b in re.findall(r"at: \[(-?[\d.]+), (-?[\d.]+)\]", src)]
    gant = [((float(a), float(b)), (float(c), float(d))) for a, b, c, d in re.findall(r"a: \[(-?[\d.]+), (-?[\d.]+)\], b: \[(-?[\d.]+), (-?[\d.]+)\], h:", src)]
    try:
        for s in json.load(open(os.path.join(ROOT, 'public', 'data', 'structures.json'))):
            if s['k'] == 'crane': circ.append((s['at'][0], s['at'][1], 14.0))
    except Exception: pass
    return circ, gant


BW = {'motorway': 12, 'trunk': 11, 'primary': 9, 'secondary': 8, 'tertiary': 7, 'unclassified': 6, 'residential': 6,
      'service': 4.5, 'living_street': 5, 'pedestrian': 5, 'footway': 3, 'cycleway': 3, 'path': 2.5, 'construction': 8}


def bridges3d(osm, dsm, covered):
    """Mosty i estakady z OSM w obszarze: profil pomostu z NMPT (mediana w przekroju i wzdłuż), grunt pod spodem
    (minimum NMPT w oknie ±20 m). Zwraca listę mostów i odcinków do wycięcia z terenu (tam, gdzie pomost jest wysoko)."""
    ways = []
    for r in osm['roads']:
        if r.get('bridge') and len(r['pts']) > 1 and r['kind'] in BW:
            w = r.get('width') or (r['lanes'] * 3.4 + 2.5 if r.get('lanes') else BW[r['kind']])
            ways.append((r['kind'], float(w), r.get('name'), r['pts']))
    for r in osm['rail']:
        if r.get('bridge') and len(r['pts']) > 1: ways.append(('rail', 6.0, None, r['pts']))
    out, carve = [], []
    for kind, w, name, pts in ways:
        if not any(covered(x, z) for x, z in pts): continue
        # próbki co 2 m wzdłuż osi
        P = np.array(pts, float); seg = np.hypot(*np.diff(P, axis=0).T); L = seg.sum()
        if L < 6: continue
        s = np.linspace(0, L, max(2, int(L / 2) + 1)); cum = np.concatenate([[0], np.cumsum(seg)])
        x = np.interp(s, cum, P[:, 0]); z = np.interp(s, cum, P[:, 1])
        dx = np.gradient(x); dz = np.gradient(z); dl = np.hypot(dx, dz) + 1e-9; nx, nz = -dz / dl, dx / dl
        offs = np.linspace(-w / 4, w / 4, 5)
        XS = x[:, None] + nx[:, None] * offs[None, :]; ZS = z[:, None] + nz[:, None] * offs[None, :]
        E, Nn = to92.transform(LON0 + XS / MLON, LAT0 - ZS / MLAT)
        top = np.nanmedian(dsm.sample(E.ravel(), Nn.ravel()).reshape(XS.shape), axis=1) - WL
        if np.all(np.isnan(top)): continue
        top = nd.median_filter(np.nan_to_num(top, nan=np.nanmedian(top)), 7, mode='nearest')
        top = nd.uniform_filter1d(top, 5, mode='nearest')
        # grunt: minimum w kwadracie ±20 m (obok estakady jest ziemia albo woda)
        gx = x[:, None] + np.array([-20, -10, 0, 10, 20])[None, :]; ground = np.full(len(x), np.inf)
        for oz in (-20, -10, 0, 10, 20):
            gz = np.broadcast_to(z[:, None] + oz, gx.shape)
            E2, N2 = to92.transform(LON0 + gx / MLON, LAT0 - gz / MLAT)
            v = dsm.sample(E2.ravel(), N2.ravel()).reshape(gx.shape) - WL
            ground = np.minimum(ground, np.nanmin(np.where(np.isnan(v), np.inf, v), axis=1))
        ground = np.where(np.isfinite(ground), ground, 0.0)
        ground = np.maximum(ground, -0.2)
        k = max(1, int(round(4 / 2)))   # zapis co 4 m
        idx = list(range(0, len(x), k)); idx[-1] = len(x) - 1
        out.append({'k': kind, 'w': round(w, 1), 'n': name, 'p': [[round(float(x[i]), 1), round(float(z[i]), 1), round(float(top[i]), 2), round(float(ground[i]), 2)] for i in idx]})
        el = (top - ground) > 2.2
        if el.any(): carve.append((x, z, top, ground, el, w / 2 + 1.8))
    return out, carve


def process(x0, z0, X, Z, h, a, ctx, step):
    """Jeden kafelek (siatka n×n co `step` m od (x0, z0)): woda, wygładzenie dźwigów, klasy (budynek/roślinność/woda),
    proste ściany, wycięcie pod estakadami, bohaterowie (ręczne modele — teren pod nimi spłaszczony), dno.
    h — NMPT − WL (NaN = brak), a — ortofoto n×n (float RGB). Zwraca (h, klasy, grunt, woda)."""
    n = h.shape[0]; size = (n - 1) * step; x1, z1 = x0 + size, z0 + size
    px = lambda m: max(1, int(round(m / step)))
    wpolys, isl, circ, gant, bpolys, CV, hero = ctx['wpolys'], ctx['isl'], ctx['circ'], ctx['gant'], ctx['bpolys'], ctx['CV'], ctx['hero']
    nodata = np.isnan(h)
    exg = 2 * a[..., 1] - a[..., 0] - a[..., 2]
    # --- woda z OSM (piksel = wierzchołek, ±0.5 m) ---
    im = Image.new('L', (n, n), 0); d = ImageDraw.Draw(im)
    pxl = lambda pts: [((q[0] - x0) / step + 0.5, (q[1] - z0) / step + 0.5) for q in pts]
    for (ax, bx, az, bz, outer, inner) in wpolys:
        if bx < x0 - 2 or ax > x1 + 2 or bz < z0 - 2 or az > z1 + 2: continue
        d.polygon(pxl(outer), fill=255)
        for inn in inner:
            if len(inn) > 2: d.polygon(pxl(inn), fill=0)
    for (ax, bx, az, bz, outer) in isl:
        if bx < x0 - 2 or ax > x1 + 2 or bz < z0 - 2 or az > z1 + 2: continue
        d.polygon(pxl(outer), fill=0)
    osmw = np.asarray(im) > 127
    green = nd.uniform_filter(exg, px(3)) > 12
    # --- klasyfikacja wody ---
    near_w = nd.binary_dilation(osmw, iterations=px(30))
    # nad wodą zostają tylko wysokie zielone (drzewa na wyspach); niskie szuwary → płytka woda (w grze są modele trzcin)
    water = (osmw & ~((h > 3.0) & green)) | (near_w & (h < 0.05)) | (nodata & near_w)
    water = nd.binary_opening(water, iterations=px(1)) | (osmw & nodata)
    # brak danych poza wodą: wypełnij najbliższym
    if nodata.any() and not nodata.all():
        idx = nd.distance_transform_edt(nodata, return_distances=False, return_indices=True)
        h = h[tuple(idx)]
    elif nodata.all():
        h = np.full((n, n), 0.6, np.float32)
    # --- dźwigi i suwnice: wygładzenie do terenu ---
    ground_ref = None
    for (cx, cz, r) in circ:
        if cx < x0 - r or cx > x1 + r or cz < z0 - r or cz > z1 + r: continue
        m = (X - cx) ** 2 + (Z - cz) ** 2 < r * r
        ring = ((X - cx) ** 2 + (Z - cz) ** 2 < (r + 12) ** 2) & ~m & ~water
        if m.any():
            g = np.percentile(h[ring], 20) if ring.sum() > 20 else np.percentile(h[m], 10)
            h[m] = np.minimum(h[m], g)
    for (A, B) in gant:
        ax_, az_ = A; bx_, bz_ = B
        L = math.hypot(bx_ - ax_, bz_ - az_); ux, uz = (bx_ - ax_) / L, (bz_ - az_) / L
        cx, cz = (ax_ + bx_) / 2, (az_ + bz_) / 2
        if abs(cx - (x0 + size / 2)) > size / 2 + L and abs(cz - (z0 + size / 2)) > size / 2 + L: continue
        s = (X - cx) * ux + (Z - cz) * uz; t = -(X - cx) * uz + (Z - cz) * ux
        m = (np.abs(s) < L / 2 + 12) & (np.abs(t) < 14)
        if m.any():
            ring = (np.abs(s) < L / 2 + 30) & (np.abs(t) < 40) & ~m & ~water
            g = np.percentile(h[ring], 20) if ring.sum() > 50 else np.percentile(h[m], 10)
            h[m] = np.minimum(h[m], g)
    # --- klasy: budynek (obrys OSM), roślinność, grunt; proste ściany wzdłuż obrysów ---
    bim = Image.new('L', (n, n), 0); bd_ = ImageDraw.Draw(bim)
    for (ax, bx, az, bz, outer) in bpolys:
        if bx < x0 - 2 or ax > x1 + 2 or bz < z0 - 2 or az > z1 + 2: continue
        bd_.polygon(pxl(outer), fill=255, outline=255)
    bfoot = np.asarray(bim) > 127
    ground = nd.minimum_filter(h, px(15))
    relief = h - ground
    # roślinność: zielona albo „chropowata” (korona drzewa ma nierówną powierzchnię; dachy i hałdy są gładkie)
    hp = h - nd.gaussian_filter(h, 1.0 / step)
    rough = np.sqrt(nd.uniform_filter(hp * hp, px(3))) > 0.28
    bnear = nd.binary_dilation(bfoot, iterations=px(2))
    veg = ((green & (relief > 0.8)) | (rough & (relief > 2.0))) & ~bnear
    bld = nd.binary_dilation(bfoot, iterations=px(1)) & (relief > 1.5) & ~water
    # pierścień 1–3 m za obrysem: okapy i „rozmycie” NMPT ścinamy do gruntu (pionowe ściany)
    ring = nd.binary_dilation(bfoot, iterations=px(3)) & ~nd.binary_dilation(bfoot, iterations=px(1)) & ~veg & ~water
    cut = ring & (relief > 2.0)
    h = np.where(cut, nd.minimum_filter(h, px(7)), h)
    # dachy: odszumienie wewnątrz obrysów (mediana 3×3) — proste krawędzie i równe połacie
    h = np.where(bld, nd.median_filter(h, 3), h)
    cls = np.zeros((n, n), np.uint8); cls[veg] = 2; cls[bld] = 1
    # --- pod estakadami i mostami: teren do gruntu (pomost jest osobnym modelem) ---
    sel = (CV[:, 0] > x0 - 20) & (CV[:, 0] < x1 + 20) & (CV[:, 1] > z0 - 20) & (CV[:, 1] < z1 + 20) if len(CV) else np.zeros(0, bool)
    if sel.any():
        from scipy.spatial import cKDTree
        pts_ = CV[sel]; tree = cKDTree(pts_[:, :2])
        dd, ii = tree.query(np.stack([X.ravel(), Z.ravel()], 1), distance_upper_bound=pts_[:, 3].max() + 1)
        ok = np.isfinite(dd); ok[ok] &= dd[ok] < pts_[ii[ok], 3]
        m = ok.reshape(n, n) & ~water
        gv = np.zeros(n * n); gv[ok] = pts_[ii[ok], 2]
        h = np.where(m, np.minimum(h, np.maximum(gv.reshape(n, n), 0.05)), h)
        cls[m & (cls == 1)] = 0
    # --- bohaterowie (ręczne modele budynków): teren pod obrysem do gruntu ---
    if hero:
        him = Image.new('L', (n, n), 0); hd = ImageDraw.Draw(him); anyh = False
        for (ax, bx, az, bz, outer, inner) in hero:
            if bx < x0 - 2 or ax > x1 + 2 or bz < z0 - 2 or az > z1 + 2: continue
            hd.polygon(pxl(outer), fill=255, outline=255); anyh = True
            for inn in inner:
                if len(inn) > 2: hd.polygon(pxl(inn), fill=0)
        if anyh:
            hm = nd.binary_dilation(np.asarray(him) > 127, iterations=px(1.5)) & ~water
            gl = nd.minimum_filter(np.where(hm, np.inf, h), px(6))
            gl = np.where(np.isfinite(gl), gl, ground)
            h = np.where(hm, np.maximum(np.minimum(h, gl), 0.05), h); cls[hm] = 0
    # --- dno przy brzegu: łagodnie od 0 w dół ---
    if water.any():
        dl = nd.distance_transform_edt(water) * step   # odległość (m) od lądu
        hw = -np.minimum(2.2, 0.15 + 0.3 * dl)
        h = np.where(water, hw, np.maximum(h, 0.05)).astype(np.float32)
    cls[water] = 3
    return h, cls, ground, water


def build_ctx(osm, dsm):
    """Wspólne dane dla kafelków: woda, wyspy, dźwigi, budynki OSM, mosty (+ wycięcia), bohaterowie."""
    dsm = dsm or DSM()
    T = tiles()
    wpolys = []
    parea = lambda P: abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(P, P[1:] + P[:1]))) / 2
    for pg in osm['water']:
        o = np.array(pg['outer']);
        if len(o) < 3: continue
        if parea(pg['outer']) < 40000: continue      # fontanny, stawy, rowy — nie są na poziomie rzeki
        wpolys.append((o[:, 0].min(), o[:, 0].max(), o[:, 1].min(), o[:, 1].max(), pg['outer'], pg.get('inner', [])))
    isl = []
    for pg in osm['islands']:
        o = np.array(pg['outer'])
        if len(o) >= 3: isl.append((o[:, 0].min(), o[:, 0].max(), o[:, 1].min(), o[:, 1].max(), pg['outer']))
    circ, gant = crane_zones()
    bpolys = []
    for b_ in osm['buildings']:
        o = np.array(b_['outer'])
        if len(o) >= 3: bpolys.append((o[:, 0].min(), o[:, 0].max(), o[:, 1].min(), o[:, 1].max(), b_['outer']))
    allT = {(i, j) for i, j, _, _ in T}
    covered = lambda x, z: (math.floor(x / TILE), math.floor(z / TILE)) in allT
    br, carve = bridges3d(osm, dsm, covered)
    print('mosty/estakady:', len(br), 'do wycięcia pod spodem:', len(carve), flush=True)
    # odcinki wycięcia jako punkty (x, z, grunt, promień) do szybkiego wyszukiwania w kafelku
    CV = np.concatenate([np.stack([c[0][c[4]], c[1][c[4]], c[3][c[4]], np.full(c[4].sum(), c[5])], 1) for c in carve]) if carve else np.zeros((0, 4))
    return dict(wpolys=wpolys, isl=isl, circ=circ, gant=gant, bpolys=bpolys, CV=CV, br=br, dsm=dsm, hero=hero_polys(osm))


def main():
    t_start = time.time()
    osm = json.load(gzip.open(os.path.join(CACHE, 'osm.json.gz'), 'rt', encoding='utf-8'))
    ctx = build_ctx(osm, None)
    wpolys, isl, circ, gant, bpolys = ctx['wpolys'], ctx['isl'], ctx['circ'], ctx['gant'], ctx['bpolys']
    print('budynków OSM:', len(bpolys), flush=True)
    T = tiles()
    land = [(i, j) for i, j, l, _ in T if l]
    water_only = [(i, j) for i, j, l, _ in T if not l]
    only = sys.argv[1:]   # opcjonalnie: lista "i_j" do szybkiego testu
    if only: land = [t for t in land if f'{t[0]}_{t[1]}' in only]
    dsm = ctx['dsm']
    os.makedirs(os.path.join(OUT, 'L0'), exist_ok=True)
    br, CV = ctx['br'], ctx['CV']
    print('kafelki L0 z lądem:', len(land), 'sama woda:', len(water_only), flush=True)
    anchors = {}
    k = np.arange(N, dtype=np.float64)
    missing_orto = 0
    CTX = ctx
    print('bohaterowie (ręczne modele):', len(CTX['hero']), flush=True)

    def orto_for(i, j):
        bi, bj = i // 2 * 2, j // 2 * 2
        op = os.path.join(CACHE, 'orto3d', f'{bi}_{bj}.jpg')
        if not os.path.exists(op): return None, None
        blk = Image.open(op).convert('RGB')
        ox, oy = (i - bi) * OSZ, (j - bj) * OSZ
        orto = blk.crop((ox, oy, ox + OSZ, oy + OSZ))
        return orto, np.asarray(orto.resize((N, N), Image.BOX)).astype(np.float32)
    for n_done, (i, j) in enumerate(land):
        x0, z0 = i * TILE, j * TILE
        X, Z = np.meshgrid(x0 + k, z0 + k)
        lon = LON0 + X / MLON; lat = LAT0 - Z / MLAT
        E, Nn = to92.transform(lon, lat)
        h = dsm.sample(E, Nn) - WL
        nodata = np.isnan(h)
        orto, a = orto_for(i, j)
        if orto is None:
            orto = Image.new('RGB', (OSZ, OSZ), (110, 120, 95)); missing_orto += 1
            a = np.asarray(orto.resize((N, N), Image.BOX)).astype(np.float32)
        h, cls, ground, water = process(x0, z0, X, Z, h, a, CTX, 1.0)
        # drzewa: modele w grze; w kafelkach L0/L1 korony spłaszczone do gruntu (L2+ zostawia bryły na dalekie widoki)
        tr, crowns = find_trees(h, ground, cls == 2, a, TILE)
        hf = np.where(crowns, np.maximum(ground + 0.15, 0.05), h).astype(np.float32)
        cf = cls.copy(); cf[crowns] = 0
        open(os.path.join(OUT, 'L0', f'{i}_{j}.bin'), 'wb').write(enc_heights(hf, cf, tr))
        orto.save(os.path.join(OUT, 'L0', f'{i}_{j}.jpg'), quality=80, optimize=True)
        # dalekie widoki (L2+): korony wygładzone w miękkie masy zamiast ostrych szpiców
        hs = np.where(cls == 2, np.maximum(nd.gaussian_filter(h, 3.0), ground), h).astype(np.float32)
        H0[(i, j)] = hf; C0[(i, j)] = cf; H0F[(i, j)] = hs; C0F[(i, j)] = cls; T0[(i, j)] = tr
        ntrees[0] += len(tr)
        if n_done % 50 == 0: print(f'L0 {n_done}/{len(land)} {time.time() - t_start:.0f}s', flush=True)
    print('brak ortofoto w', missing_orto, 'kafelkach', flush=True)

    # --- kotwice dla ręcznych obiektów (wysokość terenu/dachu z NMPT) ---
    def hsample(x, z):
        i, j = math.floor(x / TILE), math.floor(z / TILE)
        a = H0.get((i, j))
        if a is None: return None
        u, v = x - i * TILE, z - j * TILE
        return float(a[min(N - 1, int(round(v))), min(N - 1, int(round(u)))])
    def hmax(x, z, r):
        vals = [hsample(x + dx, z + dz) for dx in range(-r, r + 1, 1) for dz in range(-r, r + 1, 1)]
        vals = [v for v in vals if v is not None]; return max(vals) if vals else None
    def hground(x, z, r):
        vals = [hsample(x + dx, z + dz) for dx in range(-r, r + 1, 2) for dz in range(-r, r + 1, 2)]
        vals = [v for v in vals if v is not None and v > -0.5]; return float(np.percentile(vals, 15)) if vals else None
    anchors['cranes'] = {f'{x:.0f},{z:.0f}': hground(x, z, 20) for (x, z, _) in circ}
    anchors['gantries'] = {f'{(a[0]+b[0])/2:.0f},{(a[1]+b[1])/2:.0f}': hground((a[0]+b[0])/2, (a[1]+b[1])/2, 30) for a, b in gant}
    # Akademia Morska — kalenica wschodniego skrzydła
    anchors['akademia'] = hmax(-4741, -3605, 6)

    # --- wyższe poziomy (LOD) ---
    status = {0: {}}
    for t in land: status[0][t] = 'data'
    for t in water_only: status[0].setdefault(t, 'water')
    levels_out = {0: [list(t) for t in land]}
    prev = H0; prevc = C0; prevF = H0F; prevcF = C0F; prevT = T0
    FLAT = (1, 2)            # poziomy z drzewami-modelami (spłaszczone korony); wyżej bryły koron
    print('drzew (L0):', ntrees[0], flush=True)
    for l in range(1, LEVELS):
        os.makedirs(os.path.join(OUT, f'L{l}'), exist_ok=True)
        parents = {(i // 2, j // 2) for (i, j) in status[l - 1]}
        cur = {}; curc = {}; curF = {}; curcF = {}; curT = {}; status[l] = {}; out = []
        for (I, J) in sorted(parents):
            ch = [(2 * I + a, 2 * J + b) for b in (0, 1) for a in (0, 1)]
            st = [status[l - 1].get(c, 'out') for c in ch]
            if 'data' not in st:
                status[l][(I, J)] = 'water' if 'water' in st else 'out'; continue
            status[l][(I, J)] = 'data'
            h = np.empty((N, N), np.float32); cl = np.empty((N, N), np.uint8); mos = Image.new('RGB', (2 * OSZ, 2 * OSZ))
            hF = np.empty((N, N), np.float32); clF = np.empty((N, N), np.uint8); trs = []
            for c, s_ in zip(ch, st):
                a, b = c[0] - 2 * I, c[1] - 2 * J
                if s_ == 'data':
                    sub = prev[c][::2, ::2]; subc = prevc[c][::2, ::2]; subcF = prevcF[c][::2, ::2]
                    # pełny NMPT (dalekie poziomy): średnia zamiast próbki — bez szpiców z pojedynczych koron
                    subF = nd.uniform_filter(prevF[c], 3, mode='nearest')[::2, ::2] if l >= 2 else prevF[c][::2, ::2]
                    if l in FLAT and len(prevT.get(c, [])):   # drzewa dziecka w układzie rodzica; drobne pomijamy
                        src_ = prevT[c]; t2 = src_[src_['h'] >= (20 if l == 1 else 34)].copy()
                        if l == 2: t2 = t2[::2]
                        t2['x'] = np.clip(t2['x'].astype(int) + a * TILE * 100, 0, 65535) // 2; t2['z'] = np.clip(t2['z'].astype(int) + b * TILE * 100, 0, 65535) // 2
                        trs.append(t2)
                    img = Image.open(os.path.join(OUT, f'L{l - 1}', f'{c[0]}_{c[1]}.jpg')).convert('RGB')
                else:
                    sub = np.full((129, 129), WATER_FILL if s_ == 'water' else OUT_FILL, np.float32); subc = np.full((129, 129), 3, np.uint8); subF, subcF = sub, subc
                    img = Image.new('RGB', (OSZ, OSZ), (34, 52, 60) if s_ == 'water' else (118, 122, 104))
                h[b * 128:b * 128 + 129, a * 128:a * 128 + 129] = sub; cl[b * 128:b * 128 + 129, a * 128:a * 128 + 129] = subc
                hF[b * 128:b * 128 + 129, a * 128:a * 128 + 129] = subF; clF[b * 128:b * 128 + 129, a * 128:a * 128 + 129] = subcF
                mos.paste(img, (a * OSZ, b * OSZ))
            cur[(I, J)] = h; curc[(I, J)] = cl; curF[(I, J)] = hF; curcF[(I, J)] = clF
            if l in FLAT:   # spłaszczone korony + drzewa (x,z w jednostkach 2^l cm)
                tt = np.concatenate(trs) if trs else np.zeros(0, TREE_DT); ntrees[1] += len(tt); curT[(I, J)] = tt
                open(os.path.join(OUT, f'L{l}', f'{I}_{J}.bin'), 'wb').write(enc_heights(h, cl, tt))
            else:        # L2+: pełny NMPT (drzewa jako bryły — widok z daleka)
                open(os.path.join(OUT, f'L{l}', f'{I}_{J}.bin'), 'wb').write(enc_heights(hF, clF))
            mos.resize((OSZ, OSZ), Image.LANCZOS).save(os.path.join(OUT, f'L{l}', f'{I}_{J}.jpg'), quality=82, optimize=True)
            out.append([I, J])
        levels_out[l] = out
        if l + 1 in FLAT: prev, prevc, prevF, prevcF, prevT = cur, curc, curF, curcF, curT
        else: prev, prevc, prevF, prevcF = curF, curcF, curF, curcF
        print(f'drzew (L1+L2): {ntrees[1]}', flush=True)
        print(f'L{l}: {len(out)} kafelków', flush=True)

    json.dump(br, open(os.path.join(OUT, 'bridges.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
    if not only: levels_out[-1] = detail(CTX)
    index = {'tile': TILE, 'n': N, 'levels': LEVELS, 'minLevel': -1 if levels_out.get(-1) else 0, 'waterLevel': WL,
             'tiles': levels_out, 'water': [list(t) for t in water_only], 'anchors': anchors,
             'attribution': 'NMPT i ortofotomapa: GUGiK (geoportal.gov.pl)'}
    json.dump(index, open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':'))
    print('gotowe', time.time() - t_start, 's', flush=True)


HERO_FILE = os.path.join(os.path.dirname(__file__), 'hero.json')


def hero_polys(osm):
    """Obrysy budynków-bohaterów (ręczne modele w grze): budynki OSM zawierające punkty z scripts/hero.json."""
    if not os.path.exists(HERO_FILE): return []
    out = []
    for hdef in json.load(open(HERO_FILE, encoding='utf-8')):
        for pt in hdef['at']:
            for b_ in osm['buildings']:
                o = b_['outer']
                if len(o) < 3: continue
                xs = [p[0] for p in o]; zs = [p[1] for p in o]
                if not (min(xs) <= pt[0] <= max(xs) and min(zs) <= pt[1] <= max(zs)): continue
                c = False
                for (ax, az), (bx, bz) in zip(o, o[1:] + o[:1]):
                    if (az > pt[1]) != (bz > pt[1]) and pt[0] < ax + (pt[1] - az) * (bx - ax) / (bz - az): c = not c
                if c: out.append((min(xs), max(xs), min(zs), max(zs), o, b_.get('inner', [])))
    return out


def interp_ground(h, unknown, step):
    """Teren pod koronami/budynkami: na siatce ~2 m znane = odsłonięty grunt (minimum w komórce),
    nieznane wypełnione najbliższym i wygładzone iteracjami Jacobiego (rozwiązanie Laplace'a), potem powrót do pełnej siatki."""
    f = max(1, int(round(2 / step))); n, n2 = h.shape
    m, m2 = (n - 1) // f + 1, (n2 - 1) // f + 1
    hp = np.pad(np.where(unknown, np.inf, h), ((0, m * f - n), (0, m2 * f - n2)), constant_values=np.inf)
    kn = hp.reshape(m, f, m2, f).min(axis=(1, 3))
    known = np.isfinite(kn)
    if not known.any(): return h
    idx = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    g = kn[tuple(idx)].astype(np.float32)
    for _ in range(250):
        avg = 0.25 * (np.roll(g, 1, 0) + np.roll(g, -1, 0) + np.roll(g, 1, 1) + np.roll(g, -1, 1))
        avg[0, :] = g[1, :]; avg[-1, :] = g[-2, :]; avg[:, 0] = g[:, 1]; avg[:, -1] = g[:, -2]
        g = np.where(known, kn, avg)
    up = nd.zoom(g, f, order=1)[:n, :n2]
    return up.astype(np.float32)


# --- poziom L-1 (128 m, siatka 0.5 m, ortofoto 0.125 m) w strefie szczegółów ---
DETAIL = [(i, j) for i in range(-20, -16) for j in range(-16, -11)]


def detail(ctx):
    """Kafelki L-1 z NMPT 0.5 m (.cache/dsm05) i ortofoto 0.125 m (.cache/orto_det): każdy kafelek L0 strefy
    przetwarzany w siatce 513×513 i dzielony na 4 kafelki 257×257. Drzewa w jednostkach 0.5 cm."""
    if not os.path.isdir(os.path.join(CACHE, 'dsm05')): return []
    d5 = DSM('dsm05', 500, 0.5)
    os.makedirs(os.path.join(OUT, 'L-1'), exist_ok=True)
    n = 2 * N - 1; step = TILE / (n - 1); M = 64; nn = n + 2 * M     # margines 32 m: zgodne krawędzie sąsiednich kafelków
    k = (np.arange(nn) - M) * step
    out = []
    for (i, j) in DETAIL:
        op = os.path.join(CACHE, 'orto_det', f'{i}_{j}.jpg')
        if not os.path.exists(op): print('brak ortofoto szczegółowego', i, j); continue
        x0, z0 = i * TILE, j * TILE
        X, Z = np.meshgrid(x0 + k, z0 + k)
        E, Nn = to92.transform(LON0 + X / MLON, LAT0 - Z / MLAT)
        h = d5.sample(E, Nn) - WL
        nan = np.isnan(h[M:M + n, M:M + n]).mean()
        if nan > 0.5: print('mało NMPT 0.5 m', i, j, nan); continue
        mos = Image.new('RGB', (3 * 2048, 3 * 2048))
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                p_ = os.path.join(CACHE, 'orto_det', f'{i + di}_{j + dj}.jpg')
                if os.path.exists(p_): mos.paste(Image.open(p_).convert('RGB'), ((di + 1) * 2048, (dj + 1) * 2048))
        big = mos.crop((2048, 2048, 4096, 4096))
        pm = int(M * step * 8)
        a = np.asarray(mos.crop((2048 - pm, 2048 - pm, 4096 + pm, 4096 + pm)).resize((nn, nn), Image.BOX)).astype(np.float32)
        h, cls, ground, water = process(x0 - M * step, z0 - M * step, X, Z, h, a, ctx, step)
        tr, crowns = find_trees(h, ground, cls == 2, a, (nn - 1) * step, nn)
        # grunt pod koronami: interpolacja z odsłoniętego terenu (na skarpach minimum z okna dawało urwiska)
        gi = interp_ground(h, crowns | (cls == 1), step)
        crowns = nd.binary_dilation(crowns, iterations=3) & (cls != 1) & ~water     # bez „obwódek” koron
        hf = np.where(crowns, np.maximum(np.minimum(gi, h) + 0.1, 0.05), h).astype(np.float32)
        cf = cls.copy(); cf[crowns] = 0
        hf = hf[M:M + n, M:M + n]; cf = cf[M:M + n, M:M + n]
        off = int(round(M * step * 100))
        tr = tr[(tr['x'] >= off) & (tr['x'] < off + TILE * 100) & (tr['z'] >= off) & (tr['z'] < off + TILE * 100)].copy()
        tr['x'] -= off; tr['z'] -= off
        half = TILE // 2 * 100
        for b in (0, 1):
            for a_ in (0, 1):
                ci, cj = 2 * i + a_, 2 * j + b
                sub = hf[b * 256:b * 256 + 257, a_ * 256:a_ * 256 + 257]; subc = cf[b * 256:b * 256 + 257, a_ * 256:a_ * 256 + 257]
                m = (tr['x'] >= a_ * half) & (tr['x'] < (a_ + 1) * half) & (tr['z'] >= b * half) & (tr['z'] < (b + 1) * half)
                t2 = tr[m].copy()
                t2['x'] = (t2['x'].astype(int) - a_ * half) * 2; t2['z'] = (t2['z'].astype(int) - b * half) * 2
                open(os.path.join(OUT, 'L-1', f'{ci}_{cj}.bin'), 'wb').write(enc_heights(sub, subc, t2))
                big.crop((a_ * 1024, b * 1024, a_ * 1024 + 1024, b * 1024 + 1024)).save(os.path.join(OUT, 'L-1', f'{ci}_{cj}.jpg'), quality=82, optimize=True)
                out.append([ci, cj])
        print(f'L-1 z {i}_{j}: NaN {nan:.3f}, drzew {len(tr)}', flush=True)
    return out


def main_detail():
    """Tylko poziom L-1 (szybko): przelicza kafelki szczegółowe i dopisuje je do istniejącego index.json."""
    osm = json.load(gzip.open(os.path.join(CACHE, 'osm.json.gz'), 'rt', encoding='utf-8'))
    ctx = build_ctx(osm, DSM())
    lst = detail(ctx)
    ip = os.path.join(OUT, 'index.json'); index = json.load(open(ip))
    index['tiles']['-1'] = lst; index['minLevel'] = -1 if lst else 0
    json.dump(index, open(ip, 'w'), separators=(',', ':'))


H0 = {}; C0 = {}; H0F = {}; C0F = {}; T0 = {}; ntrees = [0, 0]
if __name__ == '__main__':
    if sys.argv[1:2] == ['detail']: main_detail()
    else: main()
