#!/usr/bin/env python3
"""„Fabryka kwadratów”: blok 2×2 km przebudowany od zera w stylu gry (czyste modele zamiast siatki z NMPT).

python3 scripts/prep_block.py [nazwa]   (bloki: scripts/blocks.json)

Wejście (.cache): NMT 1 m (grunt bez budynków i drzew, nmt05), NMPT 0.5 m (dsm05), ortofoto 0.125 m (orto_det), OSM.
Wyjście: public/data/blocks/<nazwa>/
  ground.bin  — wysokości gruntu co 1 m (int16 cm, zlib), woda = dno
  mat.png     — mapa materiałów co 0.5 m (0 trawa, 1 łąka, 2 asfalt, 3 kostka/płyty, 4 piasek, 5 ziemia/szuter,
                6 ściółka leśna, 7 dno, 8 beton, 9 mokradło)
  tint.jpg    — kolor z ortofoto co 1 m (rozmyty) do zabarwienia materiałów
  meta.json   — budynki (obrys, wysokości, dach, kolory), drogi, drzewa, nabrzeża
"""
import gzip, json, math, os, sys, zlib, base64
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
sys.path.insert(0, os.path.dirname(__file__))
import prep3d as P
from prep_hero import regularize, axis_angle

ROOT = os.path.join(os.path.dirname(__file__), '..')
S = 0.5          # krok siatki analizy
M = 24           # margines (m)

ROAD_W = {'motorway': 14, 'trunk': 12, 'primary': 10, 'primary_link': 7, 'secondary': 9, 'secondary_link': 6, 'tertiary': 7.5,
          'unclassified': 6, 'residential': 6, 'living_street': 5, 'service': 4.2, 'track': 3.2, 'footway': 2.2, 'cycleway': 2.4,
          'path': 1.6, 'steps': 2.2, 'pedestrian': 4}
MAT = dict(grass=0, meadow=1, asphalt=2, paving=3, sand=4, dirt=5, forest=6, bed=7, concrete=8, wet=9)


def sample(dsm, X, Z):
    out = np.empty(X.shape, np.float32)
    for r0 in range(0, X.shape[0], 256):
        x = X[r0:r0 + 256]; z = Z[r0:r0 + 256]
        E, N = P.to92.transform(P.LON0 + x / P.MLON, P.LAT0 - z / P.MLAT)
        out[r0:r0 + 256] = dsm.sample(E, N)
    return out


def ortho_mosaic(x0, z0, n, step):
    """Ortofoto (z kafelków 0.125 m) przeskalowane do siatki n×n o kroku step."""
    px = int(round(1 / step * 0 + 8 * step))  # pikseli ortofoto na komórkę
    big = Image.new('RGB', (n, n))
    for i in range(math.floor(x0 / 256), math.floor((x0 + n * step - 1e-6) / 256) + 1):
        for j in range(math.floor(z0 / 256), math.floor((z0 + n * step - 1e-6) / 256) + 1):
            p = os.path.join(P.CACHE, 'orto_det', f'{i}_{j}.jpg')
            if not os.path.exists(p): continue
            try: t = Image.open(p).convert('RGB').resize((int(256 / step), int(256 / step)), Image.BOX)
            except Exception: print('uszkodzony kafel ortofoto', p, flush=True); continue   # odpowiedź błędu GUGiK zamiast JPG
            big.paste(t, (int(round((i * 256 - x0) / step)), int(round((j * 256 - z0) / step))))
    return np.asarray(big).astype(np.float32)


def raster(polys, x0, z0, n, step, holes=True):
    im = Image.new('L', (n, n), 0); d = ImageDraw.Draw(im)
    g = lambda pts: [((p[0] - x0) / step, (p[1] - z0) / step) for p in pts]
    for o in polys:
        outer, inner = (o, []) if isinstance(o[0][0], (int, float)) else o
        if len(outer) > 2: d.polygon(g(outer), fill=255)
        if holes:
            for r in inner:
                if len(r) > 2: d.polygon(g(r), fill=0)
    return np.asarray(im) > 127


def ribbon(d, pts, w, x0, z0, step, fill=255):
    g = [((p[0] - x0) / step, (p[1] - z0) / step) for p in pts]
    d.line(g, fill=fill, width=max(1, int(round(w / step))), joint='curve')
    r = w / step / 2
    for q in g: d.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=fill)


def main(name):
    blk = next(b for b in json.load(open(os.path.join(os.path.dirname(__file__), 'blocks.json'))) if b['name'] == name)
    i0, j0, i1, j1 = blk['tiles']
    BX0, BZ0, BX1, BZ1 = i0 * 256, j0 * 256, (i1 + 1) * 256, (j1 + 1) * 256
    x0, z0 = BX0 - M, BZ0 - M
    n = int(round((BX1 - BX0 + 2 * M) / S)) + 1
    k = np.arange(n) * S
    X, Z = np.meshgrid(x0 + k, z0 + k)
    print('siatka', n, 'x', n, flush=True)
    nmt = sample(P.DSM('nmt05', 500, 0.5), X, Z) - P.WL
    dsm = sample(P.DSM('dsm05', 500, 0.5), X, Z) - P.WL
    print('NMT brak', float(np.isnan(nmt).mean()), 'NMPT brak', float(np.isnan(dsm).mean()), flush=True)
    nmt = np.where(np.isnan(nmt), nd.grey_dilation(np.nan_to_num(nmt, nan=-9), 5), nmt)
    dsm = np.where(np.isnan(dsm), nmt, dsm)
    rgb = ortho_mosaic(x0, z0, n, S)
    exg = 2 * rgb[..., 1] - rgb[..., 0] - rgb[..., 2]
    lum = rgb @ np.array([0.3, 0.59, 0.11], np.float32)
    sat = rgb.max(-1) - rgb.min(-1)
    osm = json.load(gzip.open(os.path.join(P.CACHE, 'osm.json.gz'), 'rt', encoding='utf-8'))
    inb = lambda pts: any(x0 - 50 < p[0] < x0 + n * S + 50 and z0 - 50 < p[1] < z0 + n * S + 50 for p in pts)

    # --- woda: OSM (wszystkie akweny) bez wysp + nisko i ciemno przy akwenach ---
    water = raster([(w['outer'], w.get('inner', [])) for w in osm['water'] if inb(w['outer'])], x0, z0, n, S)
    water &= ~raster([(w['outer'], w.get('inner', [])) for w in osm['islands'] if inb(w['outer'])], x0, z0, n, S)
    near = nd.binary_dilation(water, iterations=int(20 / S))
    water |= near & (nmt < 0.08) & (dsm - nmt < 0.3) & (exg < 10)
    water |= near & (nmt < 0.5) & (dsm - nmt < 0.3) & (nd.uniform_filter(lum, 9) < 62) & (nd.uniform_filter(exg, 9) < 14)   # płytkie rozlewiska (ciemne na zdjęciu)
    water = nd.binary_opening(water, iterations=2)
    chm = np.maximum(dsm - nmt, 0)

    # --- budynki: OSM + bryły z NMPT, których nie ma w OSM ---
    bl = [b for b in osm['buildings'] if len(b['outer']) > 2 and inb(b['outer'])]
    bmask = raster([(b['outer'], b.get('inner', [])) for b in bl], x0, z0, n, S)
    green = nd.uniform_filter(exg, 3) > 10
    cand = (chm > 2.3) & ~green & ~water & ~nd.binary_dilation(bmask, iterations=4)
    hp = dsm - nd.gaussian_filter(dsm, 2)
    rough = np.sqrt(nd.uniform_filter(hp * hp, 5)) > 0.35
    cand &= ~rough
    cand = nd.binary_opening(cand, iterations=2)
    lab, nl = nd.label(cand)
    auto = []
    for sl, li in zip(nd.find_objects(lab), range(1, nl + 1)):
        m = lab[sl] == li
        if m.sum() * S * S < 22: continue
        ys, xs = np.nonzero(m)
        pts = np.c_[x0 + (xs + sl[1].start) * S, z0 + (ys + sl[0].start) * S]
        # najmniejszy prostokąt (po kątach co 2°)
        best = None
        for a in np.radians(np.arange(0, 90, 2)):
            c, s_ = math.cos(a), math.sin(a)
            u = pts[:, 0] * c + pts[:, 1] * s_; v = -pts[:, 0] * s_ + pts[:, 1] * c
            area = (np.ptp(u) + S) * (np.ptp(v) + S)
            if best is None or area < best[0]: best = (area, a, u.min() - S / 2, u.max() + S / 2, v.min() - S / 2, v.max() + S / 2)
        area, a, u0, u1, v0, v1 = best
        if m.sum() * S * S / area < 0.62: continue
        c, s_ = math.cos(a), math.sin(a)
        corners = [[u * c - v * s_, u * s_ + v * c] for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]
        auto.append({'outer': corners, 'inner': [], 'type': 'auto'})
    print('budynki OSM', len(bl), '+ z NMPT', len(auto), flush=True)
    allb = bl + auto
    bmask = raster([(b['outer'], b.get('inner', [])) for b in allb], x0, z0, n, S)

    def bil(A, x, z):
        c = (x - x0) / S; r = (z - z0) / S
        c0 = int(np.clip(math.floor(c), 0, n - 2)); r0 = int(np.clip(math.floor(r), 0, n - 2))
        fc = min(max(c - c0, 0), 1); fr = min(max(r - r0, 0), 1)
        return float((A[r0, c0] * (1 - fc) + A[r0, c0 + 1] * fc) * (1 - fr) + (A[r0 + 1, c0] * (1 - fc) + A[r0 + 1, c0 + 1] * fc) * fr)

    rng = np.random.default_rng(7)
    WALLS_RES = ['#efe9dc', '#e8e1cf', '#f2efe8', '#dcd6c8', '#e6dcc6', '#d9d2c3', '#f0e4cc', '#c9c4ba']
    WALLS_IND = ['#c8ccce', '#b9c0c4', '#d5d3cc', '#a9b4ba', '#9aa8b0', '#c7c1b4', '#8f9a9e', '#d9d6cf']
    buildings = []
    for b in allb:
        o = b['outer']
        xs = [p[0] for p in o]; zs = [p[1] for p in o]
        cx, cz = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2
        if not (BX0 - 5 < cx < BX1 + 5 and BZ0 - 5 < cz < BZ1 + 5): continue
        th = axis_angle(o); cs_, sn_ = math.cos(th), math.sin(th)
        uv = [((p[0] - cx) * cs_ + (p[1] - cz) * sn_, -(p[0] - cx) * sn_ + (p[1] - cz) * cs_) for p in o]
        try: ring = regularize(uv)
        except Exception: ring = [[round(u, 2), round(v, 2)] for u, v in uv]
        if len(ring) < 3: continue
        ru = np.array(ring)
        pa = 0.5 * abs(np.dot(ru[:, 0], np.roll(ru[:, 1], 1)) - np.dot(ru[:, 1], np.roll(ru[:, 0], 1)))
        if pa < 6: continue
        U0, U1, V0, V1 = ru[:, 0].min(), ru[:, 0].max(), ru[:, 1].min(), ru[:, 1].max()
        rect = pa / max(1e-6, (U1 - U0) * (V1 - V0))
        # próbki NMPT i NMT w obrysie (siatka 0.5 m w układzie budynku)
        us = np.arange(U0 + 0.25, U1, 0.5); vs = np.arange(V0 + 0.25, V1, 0.5)
        if len(us) < 2 or len(vs) < 2: continue
        UU, VV = np.meshgrid(us, vs)
        XX = cx + UU * cs_ - VV * sn_; ZZ = cz + UU * sn_ + VV * cs_
        im = Image.new('L', (len(us), len(vs)), 0)
        ImageDraw.Draw(im).polygon([((p[0] - U0) / 0.5 - 0.5, (p[1] - V0) / 0.5 - 0.5) for p in ring], fill=255)
        inside = np.asarray(im) > 127
        if inside.sum() < 4: continue
        cc = np.clip(((XX - x0) / S).round().astype(int), 0, n - 1); rr = np.clip(((ZZ - z0) / S).round().astype(int), 0, n - 1)
        D = dsm[rr, cc]; G = nmt[rr, cc]
        # grunt: NMT na zewnątrz obrysu (pierścień 1–4 m)
        ring_g = []
        for (pu, pv) in ring:
            for du in (-3, 3):
                for dv in (-3, 3):
                    x, z = cx + (pu + du) * cs_ - (pv + dv) * sn_, cz + (pu + du) * sn_ + (pv + dv) * cs_
                    ring_g.append(bil(nmt, x, z))
        g0 = float(np.median(ring_g))
        rel = (D - g0)[inside]
        er = nd.binary_erosion(inside, iterations=2)
        edge = inside & ~er
        top = float(np.percentile(rel, 97))
        eave = float(np.percentile((D - g0)[edge], 25)) if edge.any() else top
        eave = max(2.3, min(eave, top))
        if top < 2.0 and b['type'] != 'auto':
            top = eave = 2.6 if pa < 60 else 3.5          # NMPT „nie widzi” budynku (np. nowy) — niski
        roof = {'type': 'flat'}
        pitch = top - eave
        if pitch > 1.0 and er.any():
            Din = np.where(er, D - g0, np.nan)
            pu_ = np.nanmean(Din, 0); pv_ = np.nanmean(Din, 1)       # profil wzdłuż u (kolumny) i v (wiersze)
            vu = np.nanstd(pu_); vv_ = np.nanstd(pv_)
            ridge_u = vv_ > vu        # wysokość zmienia się w poprzek (v) → kalenica wzdłuż u
            prof_end = pu_ if ridge_u else pv_
            prof_end = prof_end[~np.isnan(prof_end)]
            hip = False
            if len(prof_end) > 6:
                endh = float(np.mean([prof_end[:2].mean(), prof_end[-2:].mean()])); mid = float(np.percentile(prof_end, 80))
                hip = (mid - endh) > 0.35 * pitch
            # kopuła/łuk (hale): profil w poprzek gładki i zaokrąglony → „łuk”
            cross = (pv_ if ridge_u else pu_); cross = cross[~np.isnan(cross)]
            arch = False
            if len(cross) > 8 and pitch > 1.5:
                xx = np.linspace(-1, 1, len(cross)); fit_t = np.polyfit(xx, cross, 2); res_par = np.std(np.polyval(fit_t, xx) - cross)
                lin = np.abs(xx); fit_g = np.polyfit(lin, cross, 1); res_g = np.std(np.polyval(fit_g, lin) - cross)
                arch = res_par < 0.45 * res_g and (U1 - U0) * (V1 - V0) > 250
            # drzewa nad dachem zawyżają kalenicę — ograniczenie spadku do rozsądnego
            pitch = min(pitch, 0.6 * min(U1 - U0, V1 - V0), 9.0 if pa > 120 else 3.2)
            if rect > 0.86:
                roof = {'type': 'arch' if arch else ('hip' if hip else 'gable'), 'ridge': 'u' if ridge_u else 'v', 'h': round(pitch, 2)}
            else:
                roof = {'type': 'hipcx', 'h': round(pitch, 2)}      # złożony obrys: dach czterospadowy po szkielecie
        rgb_in = rgb[rr[er if er.any() else inside], cc[er if er.any() else inside]]
        rc = np.median(rgb_in, 0) if len(rgb_in) else np.array([120, 110, 100])
        typ = b.get('type') or 'yes'
        ind = typ in ('warehouse', 'manufacture', 'industrial', 'hangar', 'service', 'transportation', 'retail', 'commercial', 'auto', 'roof', 'garage')
        res_ = typ in ('residential', 'apartments', 'detached', 'house', 'office', 'public')
        if pa < 40 and typ in ('service', 'yes', 'auto', 'outbuilding'): ind = False
        floors = max(1, int(round(eave / (3.0 if res_ else 4.2))))
        wall = (WALLS_RES if (res_ or not ind) else WALLS_IND)[int(rng.integers(0, 8))]
        if float(rc @ np.array([0.3, 0.59, 0.11])) > 190 and not res_: wall = '#eef0f0'      # jasne hale (białe dachy → białe ściany)
        buildings.append({'c': [round(cx, 2), round(cz, 2)], 'th': round(th, 5), 'ring': ring, 'g': round(g0, 2), 'eave': round(eave, 2),
                          'roof': roof, 'roofC': '#%02x%02x%02x' % tuple(int(v) for v in np.clip(rc, 0, 255)), 'wall': wall,
                          'kind': 'res' if res_ else ('ind' if ind else 'small'), 'fl': floors, 'type': typ})
    print('budynków w bloku', len(buildings), {t: sum(1 for b in buildings if b['roof']['type'] == t) for t in ('flat', 'gable', 'hip', 'arch', 'hipcx')}, flush=True)

    # --- drzewa: maksima koron na CHM z NMT (prawdziwy grunt) ---
    veg = (green & (chm > 1.2)) | (rough & (chm > 2.5) & ~bmask)
    veg &= ~nd.binary_dilation(bmask, iterations=2) & ~water
    # (jak prep3d.find_trees, ale współrzędne w metrach — blok jest większy niż zakres uint16 w cm)
    sm = nd.gaussian_filter(np.where(veg, chm, 0).astype(np.float32), 1.0 / S)
    peaks = (sm == nd.maximum_filter(sm, size=int(round(4 / S)))) & veg & (chm > 1.6)
    tall = veg & (chm > 1.8)
    crowns = tall
    ys, xs = np.nonzero(peaks)
    rad = nd.distance_transform_edt(tall)
    colr = nd.uniform_filter(rgb, (int(3 / S), int(3 / S), 1))
    trees = []
    for y_, x_ in zip(ys, xs):
        x = x0 + x_ * S; z = z0 + y_ * S
        if not (BX0 <= x < BX1 and BZ0 <= z < BZ1): continue
        hh = float(chm[y_, x_]) + 0.3
        r = min(7.5, max(0.9, rad[y_, x_] * S, 0.22 * hh))
        c = colr[y_, x_]; l_ = float(c @ np.array([0.3, 0.59, 0.11]))
        if l_ > 150 or (l_ > 105 and 2 * c[1] - c[0] - c[2] < 14): continue        # jasne „drzewa” = dachy, namioty
        if hh < 3.8 and l_ > 72: continue          # niskie i jasne = trzcina/łąka, nie krzew
        trees.append([round(x, 2), round(z, 2), round(hh, 2), round(r, 2), int(l_ < 52 and hh > 9), int(c[0]), int(c[1]), int(c[2])])
    print('drzew', len(trees), flush=True)

    # --- auta i łodzie na lądzie (bryły z NMPT, kolor z ortofoto) ---
    nogo = water | nd.binary_dilation(bmask, iterations=3) | (nd.uniform_filter(green.astype(np.float32), 3) > 0.3)
    whiteh = (lum > 165) & (sat < 40)
    if os.environ.get('DBG'):
        r0, c0_ = int((60 - z0) / S), int((0 - x0) / S)
        np.savez('/tmp/dbg.npz', chm=chm[r0:r0+140, c0_:c0_+140], rgb=rgb[r0:r0+140, c0_:c0_+140], nogo=nogo[r0:r0+140, c0_:c0_+140])
        sys.exit(0)
    cars, boats = [], []
    def blobs(mask, amin, amax):
        lab, nl = nd.label(mask)
        for sl, li in zip(nd.find_objects(lab), range(1, nl + 1)):
            m = lab[sl] == li
            a_ = m.sum() * S * S
            if a_ < amin or a_ > amax: continue
            ys, xs = np.nonzero(m)
            pts = np.c_[xs, ys].astype(np.float32) * S
            c0 = pts.mean(0); cov = np.cov((pts - c0).T) if len(pts) > 2 else np.eye(2)
            ev, evec = np.linalg.eigh(cov); d = evec[:, 1]
            t = (pts - c0) @ d; w_ = (pts - c0) @ evec[:, 0]
            L = float(np.ptp(t)) + S; W = float(np.ptp(w_)) + S
            x = x0 + sl[1].start * S + c0[0]; z = z0 + sl[0].start * S + c0[1]
            if not (BX0 <= x < BX1 and BZ0 <= z < BZ1): continue
            yield sl, m, float(x), float(z), math.atan2(d[1], d[0]), L, W
    # NMPT nie zawiera aut ani łodzi na placach (inny termin nalotu) → tylko ortofoto
    loc = nd.median_filter(lum, 15)
    bm = nd.binary_opening(whiteh & (lum > loc + 25) & ~nogo, iterations=1)
    for sl, m, x, z, ang, L, W in blobs(bm, 3, 70):
        if L / W < 1.5 or W < 1.2 or W > 5: continue
        cc = np.median(rgb[sl][m], 0)
        if 5.4 < L <= 16:
            boats.append([round(x, 2), round(z, 2), round(ang, 3), round(L, 2), round(W, 2), round(min(3.5, 0.9 + 0.28 * L), 2), int(cc[0]), int(cc[1]), int(cc[2])])
        elif 3.6 <= L <= 5.4 and W <= 2.4:
            cars.append([round(x, 2), round(z, 2), round(ang, 3), round(L, 2), int(cc[0]), int(cc[1]), int(cc[2])])
    bluem = nd.binary_opening((rgb[..., 2].astype(np.int16) - rgb[..., 0] > 40) & (rgb[..., 2] > 110) & ~nogo, iterations=1)
    for sl, m, x, z, ang, L, W in blobs(bluem, 4, 70):
        if 4 <= L <= 16 and 1.5 <= W <= 5 and L / W > 1.4:
            boats.append([round(x, 2), round(z, 2), round(ang, 3), round(L, 2), round(W, 2), round(min(3.5, 0.9 + 0.28 * L), 2), 40, 90, 200])
    # kolorowe auta (czerwone, żółte, zielone…) na utwardzonym
    colm = nd.binary_opening((sat > 55) & (lum > 60) & ~nogo & ~(rgb[..., 2].astype(np.int16) - rgb[..., 0] > 40), iterations=1)
    for sl, m, x, z, ang, L, W in blobs(colm, 3, 12):
        if 3.4 <= L <= 5.6 and 1.3 <= W <= 2.5:
            cc = np.median(rgb[sl][m], 0)
            cars.append([round(x, 2), round(z, 2), round(ang, 3), round(L, 2), int(cc[0]), int(cc[1]), int(cc[2])])
    print('auta', len(cars), 'łodzie na lądzie', len(boats), flush=True)

    # --- mapa materiałów (0.5 m) ---
    mat = np.full((n, n), MAT['meadow'], np.uint8)
    bright = lum > 150; dark = lum < 70
    grey = sat < 28
    mat[green & (lum > 95)] = MAT['grass']
    mat[green & (lum <= 95)] = MAT['meadow']
    mat[~green & grey & bright] = MAT['concrete']
    mat[~green & grey & ~bright & ~dark] = MAT['paving']
    mat[~green & grey & dark] = MAT['asphalt']
    mat[~green & ~grey & (rgb[..., 0] > rgb[..., 2] + 18) & (lum > 120)] = MAT['sand']
    mat[~green & ~grey & (rgb[..., 0] > rgb[..., 2] + 18) & (lum <= 120)] = MAT['dirt']
    mat = nd.median_filter(mat, 5)
    lu = {k: [] for k in ('wood', 'forest', 'grass', 'scrub', 'wetland')}
    for l in osm['landuse']:
        if l['kind'] in lu and inb(l['outer']): lu[l['kind']].append((l['outer'], l.get('inner', [])))
    mat[raster(lu['wetland'], x0, z0, n, S) & ~bmask] = MAT['wet']
    mat[raster(lu['wood'] + lu['forest'], x0, z0, n, S)] = MAT['forest']
    mat[nd.binary_dilation(crowns, iterations=3) & (mat != MAT['asphalt']) & (mat != MAT['paving'])] = MAT['forest']
    # drogi z OSM (na wierzch)
    roads = []
    rim = Image.new('L', (n, n), 255); rd = ImageDraw.Draw(rim)
    order = ['track', 'path', 'footway', 'cycleway', 'steps', 'pedestrian', 'service', 'unclassified', 'residential', 'living_street', 'tertiary', 'secondary_link', 'secondary', 'primary_link', 'primary', 'trunk', 'motorway']
    rl = sorted([r for r in osm['roads'] if r['kind'] in ROAD_W and not r.get('bridge') and inb(r['pts'])], key=lambda r: order.index(r['kind']) if r['kind'] in order else 0)
    for r in rl:
        w = ROAD_W[r['kind']] * (1 + 0.6 * max(0, (r.get('lanes') or 2) - 2) / 2 if r['kind'] in ('primary', 'secondary', 'tertiary', 'trunk') else 1)
        m_ = {'track': MAT['dirt'], 'path': MAT['dirt'], 'footway': MAT['paving'], 'cycleway': MAT['asphalt'], 'steps': MAT['paving'], 'pedestrian': MAT['paving']}.get(r['kind'], MAT['asphalt'])
        ribbon(rd, r['pts'], w, x0, z0, S, fill=m_)
        if r['kind'] not in ('track', 'path') and any(BX0 - 30 < p[0] < BX1 + 30 and BZ0 - 30 < p[1] < BZ1 + 30 for p in r['pts']):
            roads.append({'k': r['kind'], 'w': round(w, 2), 'n': r.get('name') or '', 'lanes': r.get('lanes') or 0,
                          'pts': [[round(p[0], 2), round(p[1], 2)] for p in r['pts']]})
    ra = np.asarray(rim)
    mat = np.where(ra != 255, ra, mat).astype(np.uint8)
    mat[bmask] = MAT['concrete']
    mat[water] = MAT['bed']

    # --- wysokość gruntu: NMT; pod wodą dno; drogi wygładzone w poprzek ---
    H = nd.gaussian_filter(nmt, 1.0)
    H = np.where(ra != 255, nd.uniform_filter(H, 7), H)
    dl = nd.distance_transform_edt(water) * S
    H = np.where(water, -np.minimum(2.4, 0.2 + 0.25 * dl), np.maximum(H, 0.05))
    H = nd.gaussian_filter(H, 2.0)                  # gładka linia brzegu (bez schodków)
    # nabrzeża: ląd przy wodzie > 0.7 m nad wodą i stromo → pionowy mur (odcinki do modelu)
    edge = nd.binary_dilation(water, iterations=1) & ~water
    quay_px = edge & (nmt > 0.7) & ~nd.binary_dilation(green & (chm < 1.5), iterations=1)
    lab, nl = nd.label(nd.binary_dilation(quay_px, iterations=1))
    quays = []
    for sl, li in zip(nd.find_objects(lab), range(1, nl + 1)):
        m = (lab[sl] == li) & quay_px[sl]
        if m.sum() < 16: continue
        ys, xs = np.nonzero(m)
        pts = np.c_[x0 + (xs + sl[1].start) * S, z0 + (ys + sl[0].start) * S]
        # porządek punktów wzdłuż linii: rzut na główną oś + cięcie przy przerwach
        c0 = pts.mean(0); u_, s_, vt = np.linalg.svd(pts - c0, full_matrices=False)
        t = (pts - c0) @ vt[0]; o = np.argsort(t); pts = pts[o]
        seg = [pts[0]]
        for p in pts[1:]:
            if np.hypot(*(p - seg[-1])) >= 2.0: seg.append(p)
        if len(seg) >= 3:
            quays.append([[round(float(p[0]), 2), round(float(p[1]), 2), round(bil(nmt, p[0], p[1]), 2)] for p in seg])
    print('nabrzeża', len(quays), flush=True)

    out = os.path.join(ROOT, 'public', 'data', 'blocks', name); os.makedirs(out, exist_ok=True)
    # ground: co 1 m w granicach bloku (+1 wierzchołek)
    sub = H[int(M / S):int(M / S) + int((BX1 - BX0) / S) + 1:2, int(M / S):int(M / S) + int((BX1 - BX0) / S) + 1:2]
    q = np.clip(np.round(sub * 100), -32000, 32000).astype('<i2')
    open(os.path.join(out, 'ground.bin'), 'wb').write(zlib.compress(q.tobytes(), 9))
    ms = mat[int(M / S):int(M / S) + int((BX1 - BX0) / S), int(M / S):int(M / S) + int((BX1 - BX0) / S)]
    Image.fromarray(ms).save(os.path.join(out, 'mat.png'), optimize=True)
    tint = rgb[int(M / S):int(M / S) + int((BX1 - BX0) / S):2, int(M / S):int(M / S) + int((BX1 - BX0) / S):2]
    Image.fromarray(np.clip(nd.gaussian_filter(tint, (1.2, 1.2, 0)), 0, 255).astype(np.uint8)).save(os.path.join(out, 'tint.jpg'), quality=85)
    meta = {'name': name, 'squares': blk['squares'], 'bounds': [BX0, BZ0, BX1, BZ1], 'groundStep': 1.0, 'gn': int(sub.shape[0]),
            'matStep': S, 'buildings': buildings, 'roads': roads, 'quays': quays, 'cars': cars, 'boats': boats,
            'trees': base64.b64encode(zlib.compress(np.array(trees, np.float32).tobytes(), 9)).decode(), 'ntrees': len(trees),
            'attribution': 'NMT, NMPT, ortofoto: GUGiK; obrysy, drogi: © OpenStreetMap contributors'}
    json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
    for f in os.listdir(out): print(f, os.path.getsize(os.path.join(out, f)) // 1024, 'KB')
    ip = os.path.join(ROOT, 'public', 'data', 'blocks', 'index.json')
    idx = json.load(open(ip)) if os.path.exists(ip) else []
    idx = [e for e in idx if e['name'] != name] + [{'name': name, 'bounds': [BX0, BZ0, BX1, BZ1], 'squares': blk['squares']}]
    json.dump(idx, open(ip, 'w'), separators=(',', ':'))





# ======================= zdjęcie 1:1 (grunt i dachy z ortofoto 0.125 m) =======================
_TC = {}


def _tile(i, j):
    k = (i, j)
    if k not in _TC:
        p = os.path.join(P.CACHE, 'orto_det', f'{i}_{j}.jpg')
        try: _TC[k] = np.asarray(Image.open(p).convert('RGB')) if os.path.exists(p) else None
        except Exception: _TC[k] = None
        if len(_TC) > 16: _TC.pop(next(iter(_TC)))
    return _TC[k]


def crop(x0, z0, x1, z1):
    """Ortofoto 0.125 m dla prostokąta (współrzędne wielokrotności 0.125)."""
    W, H = int(round((x1 - x0) * 8)), int(round((z1 - z0) * 8))
    out = np.zeros((H, W, 3), np.uint8)
    for i in range(math.floor(x0 / 256), math.floor((x1 - 1e-6) / 256) + 1):
        for j in range(math.floor(z0 / 256), math.floor((z1 - 1e-6) / 256) + 1):
            t = _tile(i, j)
            if t is None: continue
            ax, az = max(x0, i * 256), max(z0, j * 256); bx, bz = min(x1, (i + 1) * 256), min(z1, (j + 1) * 256)
            if bx <= ax or bz <= az: continue
            sx, sz = int(round((ax - i * 256) * 8)), int(round((az - j * 256) * 8))
            dx, dz = int(round((ax - x0) * 8)), int(round((az - z0) * 8))
            w, h = int(round((bx - ax) * 8)), int(round((bz - az) * 8))
            out[dz:dz + h, dx:dx + w] = t[sz:sz + h, sx:sx + w]
    return out


def pullpush(img, unknown):
    """Domalowanie dziur (pull-push): średnie z piramidy, dziury wypełnione z poziomów zgrubnych."""
    w = (~unknown).astype(np.float32); c = img.astype(np.float32) * w[..., None]
    pyr = []
    while min(w.shape) > 4:
        pyr.append((c, w))
        h2, w2 = (w.shape[0] + 1) // 2 * 2, (w.shape[1] + 1) // 2 * 2
        cp = np.zeros((h2, w2, 3), np.float32); wp = np.zeros((h2, w2), np.float32)
        cp[:c.shape[0], :c.shape[1]] = c; wp[:w.shape[0], :w.shape[1]] = w
        c = cp.reshape(h2 // 2, 2, w2 // 2, 2, 3).sum((1, 3)); w = wp.reshape(h2 // 2, 2, w2 // 2, 2).sum((1, 3))
    fill = c / np.maximum(w, 1e-6)[..., None]
    for c_, w_ in reversed(pyr):
        up = np.repeat(np.repeat(fill, 2, 0), 2, 1)[:w_.shape[0], :w_.shape[1]]
        up = nd.uniform_filter(up, (3, 3, 1))
        a = np.clip(w_, 0, 1)[..., None]
        fill = np.where(w_[..., None] > 0, c_ / np.maximum(w_, 1e-6)[..., None], up) * a + up * (1 - a)
    return np.clip(fill, 0, 255).astype(np.uint8)


def photo(name):
    blk = next(b for b in json.load(open(os.path.join(os.path.dirname(__file__), 'blocks.json'))) if b['name'] == name)
    i0, j0, i1, j1 = blk['tiles']
    BX0, BZ0, BX1, BZ1 = i0 * 256, j0 * 256, (i1 + 1) * 256, (j1 + 1) * 256
    out = os.path.join(ROOT, 'public', 'data', 'blocks', name)
    meta = json.load(open(os.path.join(out, 'meta.json')))
    # obrysy budynków w świecie (z dachem 0.5 m za ścianę)
    polys = []
    for b in meta['buildings']:
        cs, sn = math.cos(b['th']), math.sin(b['th'])
        polys.append([(b['c'][0] + u * cs - v * sn, b['c'][1] + u * sn + v * cs) for u, v in b['ring']])
    C = 128; Mg = 16
    gn = meta['gn']; GR = np.frombuffer(zlib.decompress(open(os.path.join(out, 'ground.bin'), 'rb').read()), '<i2').reshape(gn, gn) / 100.0
    os.makedirs(os.path.join(out, 'hi'), exist_ok=True); os.makedirs(os.path.join(out, 'lo'), exist_ok=True)
    n = int((BX1 - BX0) / C)
    for cj in range(n):
        for ci in range(n):
            x0, z0 = BX0 + ci * C - Mg, BZ0 + cj * C - Mg
            img = crop(x0, z0, x0 + C + 2 * Mg, z0 + C + 2 * Mg)
            im = Image.new('L', (img.shape[1], img.shape[0]), 0); d = ImageDraw.Draw(im)
            for p in polys:
                if all(q[0] < x0 - 5 or q[0] > x0 + C + 2 * Mg + 5 for q in p) or all(q[1] < z0 - 5 or q[1] > z0 + C + 2 * Mg + 5 for q in p): continue
                d.polygon([((q[0] - x0) * 8, (q[1] - z0) * 8) for q in p], fill=255)
            mask = nd.binary_dilation(np.asarray(im) > 127, iterations=6)
            # woda: zdjęcie pod lustrem wody (łodzie, pomosty) zastąpione ciemnym dnem
            # tylko głębiej niż 0.5 m pod lustrem (brzegi zostają ze zdjęcia)
            r0 = int(z0 - BZ0); c0 = int(x0 - BX0); nn = C + 2 * Mg
            wm = np.zeros((nn, nn), bool)
            rs, cs_ = max(0, r0), max(0, c0); re, ce = min(gn, r0 + nn), min(gn, c0 + nn)
            if re > rs and ce > cs_: wm[rs - r0:re - r0, cs_ - c0:ce - c0] = GR[rs:re, cs_:ce] < -0.5
            wm = nd.binary_erosion(np.repeat(np.repeat(wm, 8, 0), 8, 1), iterations=8)
            if wm.any():
                rng_ = np.random.default_rng(ci * 97 + cj)
                bed = np.array([46, 52, 40], np.float32) * (0.85 + 0.3 * nd.gaussian_filter(rng_.random(wm.shape), 12)[..., None] * 1.5)
                img = np.where(wm[..., None], np.clip(bed, 0, 255).astype(np.uint8), img)
            nodata = img.sum(-1) < 6
            if mask.any() or nodata.any():
                img = np.where((mask | nodata)[..., None], pullpush(img, mask | nodata), img)
            core = Image.fromarray(img[Mg * 8:(Mg + C) * 8, Mg * 8:(Mg + C) * 8])
            if not os.environ.get('NOHI'): core.save(os.path.join(out, 'hi', f'{ci}_{cj}.jpg'), quality=80)   # NOHI: bloki w grafice GTA nie potrzebują zdjęcia gruntu
            core.resize((256, 256), Image.LANCZOS).save(os.path.join(out, 'lo', f'{ci}_{cj}.jpg'), quality=82)
        print('rząd', cj, flush=True)
    # dachy: atlas wycinków ortofoto (osiowe prostokąty w świecie), pakowanie półkowe
    AW = 4096; scale = 8
    rects, shelf_y, shelf_h, x = [], 0, 0, 0
    items = []
    for k, p in enumerate(polys):
        xs = [q[0] for q in p]; zs = [q[1] for q in p]
        bx0, bz0, bx1, bz1 = math.floor((min(xs) - 1) * 8) / 8, math.floor((min(zs) - 1) * 8) / 8, math.ceil((max(xs) + 1) * 8) / 8, math.ceil((max(zs) + 1) * 8) / 8
        items.append((k, bx0, bz0, bx1, bz1))
    total = sum((b[3] - b[1]) * (b[4] - b[2]) for b in items) * 64
    if total > AW * AW * 0.8: scale = 4                 # za duże → 0.25 m
    items.sort(key=lambda t: -(t[4] - t[2]))
    atlas = Image.new('RGB', (AW, AW), (128, 120, 110))
    for (k, bx0, bz0, bx1, bz1) in items:
        w, h = int(round((bx1 - bx0) * scale)), int(round((bz1 - bz0) * scale))
        if x + w > AW: shelf_y += shelf_h + 2; x = 0; shelf_h = 0
        if shelf_y + h > AW: print('atlas pełny'); break
        # przesunięcie dachu na ortofoto (pochylenie wysokich budynków): szukamy przesunięcia, przy którym
        # dach jest najbardziej jednolity i najbardziej różni się od otoczenia
        b_ = meta['buildings'][k]; sx = sz = 0.0
        if b_['eave'] > 5.5:
            big = crop(bx0 - 8, bz0 - 8, bx1 + 8, bz1 + 8).astype(np.float32)
            mi = Image.new('L', (int(round((bx1 - bx0) * 8)), int(round((bz1 - bz0) * 8))), 0)
            ImageDraw.Draw(mi).polygon([((q[0] - bx0) * 8, (q[1] - bz0) * 8) for q in polys[k]], fill=255)
            fm = np.asarray(mi) > 127; ring_ = nd.binary_dilation(fm, iterations=12) & ~nd.binary_dilation(fm, iterations=3)
            fe = nd.binary_erosion(fm, iterations=4)
            best = -1
            for dz_ in range(-48, 49, 4):
                for dx_ in range(-48, 49, 4):
                    win = big[64 + dz_:64 + dz_ + fm.shape[0], 64 + dx_:64 + dx_ + fm.shape[1]]
                    if win.shape[:2] != fm.shape or not fe.any(): continue
                    a_ = win[fe]; r_ = win[ring_]
                    sc_ = np.abs(a_.mean(0) - r_.mean(0)).sum() / (a_.std(0).sum() + 15)
                    if sc_ > best: best, sx, sz = sc_, dx_ / 8, dz_ / 8
        c = Image.fromarray(crop(bx0 + sx, bz0 + sz, bx1 + sx, bz1 + sz))
        if scale != 8: c = c.resize((w, h), Image.LANCZOS)
        atlas.paste(c, (x, shelf_y))
        meta['buildings'][k]['atl'] = [x / AW, shelf_y / AW, w / AW, h / AW, bx0, bz0, bx1 - bx0, bz1 - bz0]
        x += w + 2; shelf_h = max(shelf_h, h)
    atlas.save(os.path.join(out, 'roofs.jpg'), quality=84)
    meta['photo'] = {'chunk': C, 'n': n}
    json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
    print('atlas dachów: skala', scale, 'wysokość użyta', shelf_y + shelf_h)


if __name__ == '__main__':
    nm = sys.argv[1] if len(sys.argv) > 1 else 'dabie-centrum'
    if '--photo-only' not in sys.argv: main(nm)
    photo(nm)
