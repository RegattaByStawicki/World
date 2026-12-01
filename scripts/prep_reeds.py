#!/usr/bin/env python3
"""Trzciny i szuwary: kępy wzdłuż brzegów Dąbia, Odry i Regalicy.

Źródła: ortofoto GUGiK (~2 m/px, cache w .cache/reeds_ortho/ — pobiera scripts/fetch_reeds_ortho.sh)
+ OSM (.cache/osm.json.gz): maska wody, pomosty, slipy, budynki, drogi, plaże, las/zabudowa.

Kępa trzciny powstaje tam, gdzie:
  - piksel jest w pasie 0–25 m od brzegu (po stronie wody) albo 0–12 m (po stronie lądu),
  - ortofoto pokazuje roślinność (zielono-oliwkowy, nie ciemna woda, nie beton, nie piasek),
  - w pobliżu nie ma pomostu, slipu, nabrzeża, budynku, drogi ani plaży,
  - szum niskiej częstotliwości tworzy kępy i przerwy (a nie równy „płot”).

Wyjście: public/data/reeds/r_<i>_<j>.bin (kafelki 1 km, jak miasto) + index.json.
Rekord 6 B: int16 x, int16 z (decymetry względem narożnika kafelka), uint8 wysokość (dm), uint8 odcień/strona.
Kolejność rekordów w kafelku jest losowa — telefon bierze pierwszą 1/3 i dostaje równomiernie rzadszy szuwar.
Dane © OpenStreetMap contributors (ODbL), ortofoto: GUGiK."""
import gzip, json, math, os, struct
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'public', 'data', 'reeds')
CACHE = os.path.join(ROOT, '.cache', 'reeds_ortho')

LAT0, LON0 = 53.3965, 14.63525
p = math.radians(LAT0)
MLAT = 111132.92 - 559.82*math.cos(2*p) + 1.175*math.cos(4*p)
MLON = 111412.84*math.cos(p) - 93.5*math.cos(3*p) + 0.118*math.cos(5*p)
# zasięg pobranego ortofoto (4×4 kafelki 2000×1950 px)
S, N, W, E = 53.37, 53.51, 14.56, 14.80
TX, TY, TW, TH = 4, 4, 2000, 1950
TILE = 1000.0

# ręczne pomosty Centrum Żeglarskiego (src/scenes/centrum.ts → PIERS) + nabrzeże
CZ_PIERS = [[(-36.5, -165.4), (100.4, -135.4)], [(-51.4, -120.2), (85.8, -91.9)], [(30.6, -31.0), (50.5, -146.6)],
            [(-31.4, -48.5), (-28.7, -93.4)], [(-36.0, -94.4), (-21.4, -94.4)], [(104.1, -25.0), (104.1, -66.3)],
            [(96.6, -67.6), (136.7, -67.6)], [(-233.5, -208.3), (-59.0, -171.8)], [(-238.5, -168.0), (-95.0, -145.9)],
            [(-246.8, -136.0), (-233.5, -208.3)],
            [(-128, -112), (-100, -92), (-60, -69), (-20, -43), (20, -31), (55, -28), (100, -24), (200, -33), (282, -40)]]


def main():
    x0, x1 = (W - LON0) * MLON, (E - LON0) * MLON
    z0, z1 = -(N - LAT0) * MLAT, -(S - LAT0) * MLAT
    w, h = TX * TW, TY * TH
    mx, mz = (x1 - x0) / w, (z1 - z0) / h            # m/px (~2.0)
    print(f'siatka {w}×{h}, {mx:.2f}×{mz:.2f} m/px')
    img = np.zeros((h, w, 3), np.uint8)
    for j in range(TY):
        for i in range(TX):
            t = Image.open(os.path.join(CACHE, f't_{i}_{j}.jpg')).convert('RGB').resize((TW, TH))
            img[j*TH:(j+1)*TH, i*TW:(i+1)*TW] = np.asarray(t)
    px = lambda q: ((q[0] - x0) / mx, (q[1] - z0) / mz)

    osm = json.load(gzip.open(os.path.join(ROOT, '.cache', 'osm.json.gz'), 'rt', encoding='utf-8'))
    # --- woda z OSM ---
    wm = Image.new('L', (w, h), 0); dw = ImageDraw.Draw(wm)
    area = lambda pts: abs(sum(a[0]*b[1] - b[0]*a[1] for a, b in zip(pts, pts[1:] + pts[:1]))) / 2
    for pg in sorted(osm['water'], key=lambda g: -area(g['outer'])):
        if len(pg['outer']) > 2: dw.polygon([px(q) for q in pg['outer']], fill=255)
        for inn in pg.get('inner', []):
            if len(inn) > 2: dw.polygon([px(q) for q in inn], fill=0)
    for pg in osm['islands']:
        if len(pg['outer']) > 2: dw.polygon([px(q) for q in pg['outer']], fill=0)
    water = np.asarray(wm) > 127

    # --- wykluczenia (pomosty, slipy, budynki, drogi, plaże, las, zabudowa) ---
    ex = Image.new('L', (w, h), 0); de = ImageDraw.Draw(ex)
    lw = lambda m: max(1, round(m / mx))
    for pr in osm['piers']:
        pts = [px(q) for q in pr['pts']]
        if len(pts) < 2: continue
        if pr.get('area') and len(pts) > 2: de.polygon(pts, fill=255)
        de.line(pts, fill=255, width=lw(16 if pr['kind'] == 'quay' else 12))
    for pl in CZ_PIERS: de.line([px(q) for q in pl], fill=255, width=lw(14))
    man = json.load(open(os.path.join(ROOT, 'scripts', 'manual_piers.json')))
    for k, v in man.items():
        if k.startswith('_'): continue
        for pr in v: de.line([px(q) for q in pr['pts']], fill=255, width=lw(14))
    for s in osm['slipways']:
        cx, cz = px(s['at']); r = 14 / mx; de.ellipse([cx - r, cz - r, cx + r, cz + r], fill=255)
    for b in osm['buildings']:
        if len(b['outer']) > 2: de.polygon([px(q) for q in b['outer']], fill=255, outline=255, width=lw(6))
    RW = {'motorway': 24, 'trunk': 20, 'primary': 16, 'secondary': 13, 'tertiary': 10, 'unclassified': 8, 'residential': 8,
          'service': 6, 'living_street': 6, 'track': 4, 'footway': 3, 'path': 2, 'cycleway': 3, 'steps': 3}
    for r in osm['roads']:
        wd = RW.get(r['kind'])
        if wd and len(r['pts']) > 1 and not r.get('bridge'): de.line([px(q) for q in r['pts']], fill=255, width=lw(wd))
    for lu in osm['landuse']:
        if lu['kind'] in ('beach', 'residential', 'industrial', 'cemetery') and len(lu['outer']) > 2:
            de.polygon([px(q) for q in lu['outer']], fill=255)
    excl = np.asarray(ex) > 127
    ind = Image.new('L', (w, h), 0); di = ImageDraw.Draw(ind)
    for lu in osm['landuse']:
        if lu['kind'] == 'industrial' and len(lu['outer']) > 2: di.polygon([px(q) for q in lu['outer']], fill=255)
    for pr in osm['piers']:
        if pr['kind'] == 'quay' and len(pr['pts']) > 1: di.line([px(q) for q in pr['pts']], fill=255, width=lw(6))
    # mariny z OSM: wokół punktu mariny szuwar rzadszy (tam zwykle beton i pomosty)
    marina_pts = [px(m['at']) for m in osm['marinas']]

    # --- klasyfikacja ortofoto ---
    r_, g_, b_ = (img[..., k].astype(np.float32) for k in range(3))
    luma = 0.3 * r_ + 0.59 * g_ + 0.11 * b_
    exg = nd.uniform_filter(2 * g_ - r_ - b_, 3)
    lum3 = nd.uniform_filter(luma, 3)
    del r_, g_, b_
    var = nd.uniform_filter(luma**2, 7) - nd.uniform_filter(luma, 7)**2
    # otwarta woda: ciemna i gładka (trzcinowisko na wodzie jest jaśniejsze i ma fakturę)
    open_w = (lum3 < 74) & (var < 35) & (exg < 14)
    # piasek/beton/łodzie: jasne i mało zielone
    bare = (lum3 > 135) | ((exg < 5) & (lum3 > 110))
    # zieleń na lądzie (pas przy wodzie) — bez ciemnych, szorstkich koron drzew i łąk w pełnym słońcu
    veg = (exg > 9) & (lum3 > 45) & (lum3 < 140)
    trees = (lum3 < 70) & (var > 90) & ~water

    dist_land = (nd.distance_transform_edt(water) * mx).astype(np.float32)       # w wodzie: odległość do brzegu
    dist_water = (nd.distance_transform_edt(~water) * mx).astype(np.float32)     # na lądzie: odległość do wody
    # w wodzie: wszystko, co nie jest otwartą wodą, do 70 m od brzegu (trzcinowiska wchodzą daleko w jezioro)
    # (łodzie i pomosty są jasne — odsuwamy się od nich; trzcinowisko to zwarty płat, nie pojedyncze plamki)
    bare_d = nd.binary_dilation(bare, iterations=3)
    solid = nd.uniform_filter((~open_w).astype(np.float32), 9) > 0.7
    # lokalny poziom jasności otwartej wody (w mieście rzeka bywa jaśniejsza/mętna) — trzcinowisko musi być wyraźnie jaśniejsze
    ref_m = (water & (dist_land > 35)).astype(np.float32)
    small = lambda a: np.asarray(Image.fromarray(a).resize((w // 8, h // 8), Image.BILINEAR))
    big = lambda a: np.asarray(Image.fromarray(a.astype(np.float32)).resize((w, h), Image.BILINEAR))
    num = nd.gaussian_filter(small((lum3 * ref_m).astype(np.float32)), 12); den = nd.gaussian_filter(small(ref_m), 12)
    ref = big(num / np.maximum(den, 1e-3)); ref = np.where(big(den) > 0.02, ref, 60)
    lighter = (lum3 > ref + 16) & ((var > 25) | (exg > 10))
    in_w = water & (dist_land < 70) & ~open_w & ~bare_d & solid & lighter
    # na lądzie: zieleń do 12 m od wody
    on_l = ~water & (dist_water < 12) & veg & ~trees & ~bare
    ind_s = np.asarray(ind.resize((w // 4, h // 4), Image.NEAREST)) > 127                 # nabrzeża portu i stoczni: 60 m wolne
    industrial = np.asarray(Image.fromarray((nd.distance_transform_edt(~ind_s) * mx * 4 < 60).astype(np.uint8) * 255).resize((w, h), Image.NEAREST)) > 127
    del ind, ind_s
    cand = (in_w | on_l) & ~nd.binary_dilation(excl, iterations=3) & ~industrial
    cand = nd.binary_opening(cand, iterations=1)
    # trzcina zawsze rośnie przy wodzie: ląd tylko gdy w zasięgu 14 m jest otwarta woda
    near_wet = nd.binary_dilation(open_w & water, iterations=int(14 / mx))
    cand &= near_wet | water

    # --- kępy: szum niskiej częstotliwości + losowanie ---
    rng = np.random.default_rng(20261202)
    def noise(sigma):
        n = nd.gaussian_filter(rng.standard_normal((h // 4, w // 4)).astype(np.float32), sigma / 4)
        n = (n - n.mean()) / (n.std() + 1e-6)
        return np.asarray(Image.fromarray(n).resize((w, h), Image.BILINEAR))
    clump = noise(10) * 0.7 + noise(3) * 0.5                   # kępy ~10–30 m z przerwami
    keep = clump > -0.35
    # gęstość: najgęściej przy linii brzegu i w płytkiej wodzie
    dens = np.where(water, np.clip(1.2 - dist_land / 60, 0.35, 1), np.clip(1 - dist_water / 14, 0.15, 1))
    dens *= np.clip(0.55 + 0.45 * clump, 0.25, 1.4)
    # przy marinach rzadziej
    yy, xx = np.nonzero(cand & keep)
    pr = dens[yy, xx] * 0.9                                     # ≈ jedna kępa na 6–7 m²
    for (mcx, mcz) in marina_pts:
        d = np.hypot(xx - mcx, yy - mcz) * mx
        pr *= np.where(d < 200, 0.08 + 0.92 * (d / 200) ** 2, 1)
    sel = rng.random(len(pr)) < pr
    yy, xx = yy[sel], xx[sel]
    X = x0 + (xx + rng.random(len(xx))) * mx
    Z = z0 + (yy + rng.random(len(yy))) * mz
    inw = water[yy, xx]
    hgt = 1.5 + np.clip(0.55 + 0.35 * clump[yy, xx] + rng.normal(0, 0.18, len(xx)), 0, 1) * 1.0   # 1.5–2.5 m
    tint = (rng.random(len(xx)) * 127).astype(np.uint8) | np.where(inw, 128, 0).astype(np.uint8)
    print('kępy trzciny:', len(X), f'(w wodzie {inw.mean()*100:.0f}%)')

    # --- zapis kafelków ---
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT): os.remove(os.path.join(OUT, f))
    ti, tj = np.floor(X / TILE).astype(int), np.floor(Z / TILE).astype(int)
    index = []
    order = np.lexsort((rng.random(len(X)), tj, ti))
    keys = np.stack([ti[order], tj[order]], 1)
    bounds = np.nonzero(np.any(np.diff(keys, axis=0) != 0, axis=1))[0] + 1
    for grp in np.split(order, bounds):
        if not len(grp): continue
        i, j = int(ti[grp[0]]), int(tj[grp[0]])
        lx = np.round((X[grp] - i * TILE) * 10).astype(np.int16); lz = np.round((Z[grp] - j * TILE) * 10).astype(np.int16)
        hh = np.round(hgt[grp] * 10).astype(np.uint8)
        rec = np.zeros(len(grp), dtype=[('x', '<i2'), ('z', '<i2'), ('h', 'u1'), ('t', 'u1')])
        rec['x'], rec['z'], rec['h'], rec['t'] = lx, lz, hh, tint[grp]
        rec.tofile(os.path.join(OUT, f'r_{i}_{j}.bin'))
        index.append([i, j, len(grp)])
    json.dump({'tile': TILE, 'tiles': index, 'attribution': 'GUGiK ortofoto + © OpenStreetMap contributors'},
              open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':'))
    print('kafelki:', len(index), 'max w kafelku:', max(t[2] for t in index))

    # podgląd kontrolny (nie trafia do repo)
    if os.environ.get('PREVIEW'):
        for name, (cx, cz, half) in {'dabie': (1950, -800, 700), 'lubczyna': (4380, -11900, 650), 'cz': (0, -60, 400),
                                     'regalica': (-1900, 200, 700), 'wyspy': (500, -2500, 900), 'port': (-3500, -4300, 900)}.items():
            c0, c1 = int((cx - half - x0) / mx), int((cx + half - x0) / mx)
            r0, r1 = max(0, int((cz - half - z0) / mz)), int((cz + half - z0) / mz)
            c0 = max(0, c0)
            crop = img[r0:r1, c0:c1].copy()
            m = (X > cx - half) & (X < cx + half) & (Z > cz - half) & (Z < cz + half)
            for x, z in zip(X[m], Z[m]):
                c, r = int((x - x0) / mx) - c0, int((z - z0) / mz) - r0
                crop[max(0, r):r + 1, max(0, c):c + 1] = (255, 220, 0)
            Image.fromarray(crop).save(f'/tmp/reeds_{name}.png')


if __name__ == '__main__':
    main()
