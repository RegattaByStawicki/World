#!/usr/bin/env python3
"""Budynki-bohaterowie (ręczne, szczegółowe modele): Urząd Wojewódzki, Muzeum Narodowe, Politechnika Morska.

Wejście: scripts/hero.json (punkty → budynki OSM, styl), .cache/osm.json.gz, NMPT 0.5 m (.cache/dsm05).
Wyjście: public/data/hero.json — dla każdego budynku: układ obrócony wzdłuż osi budynku (u, v), obrys
wyprostowany do osi, dach z NMPT (siatka 0.5 m, okap 0.5 m poza ścianą), ściany (góra = dach tuż przy ścianie,
dół = grunt na zewnątrz, co 0.5 m), wieże (prostokąt, wysokość trzonu, profil hełmu z NMPT, iglica).
Teren pod obrysami spłaszcza prep3d.py (ta sama lista)."""
import base64, gzip, json, math, os, sys, zlib
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
sys.path.insert(0, os.path.dirname(__file__))
import prep3d as P

ROOT = os.path.join(os.path.dirname(__file__), '..')
K = 0.5


def inside(o, x, z):
    c = False
    for (a, b), (cc, d) in zip(o, o[1:] + o[:1]):
        if (b > z) != (d > z) and x < a + (z - b) * (cc - a) / (d - b): c = not c
    return c


def axis_angle(o):
    o = np.array(o); e = np.diff(np.vstack([o, o[:1]]), axis=0)
    L = np.hypot(e[:, 0], e[:, 1]); ang = np.arctan2(e[:, 1], e[:, 0]) % (math.pi / 2)
    hist = np.zeros(180)
    for a_, l in zip(ang, L): hist[int(a_ / (math.pi / 2) * 180) % 180] += l
    hs = np.convolve(np.r_[hist, hist, hist], np.ones(5), 'same')[180:360]
    return (np.argmax(hs) + 0.5) / 180 * math.pi / 2


def regularize(pts, tol=6.0):
    """Krawędzie bliskie osiom (±tol°) prostowane do osi; wierzchołki = przecięcia kolejnych prostych."""
    P_ = [np.array(p, float) for p in pts]
    # usuń prawie współliniowe i bardzo krótkie
    changed = True
    while changed and len(P_) > 4:
        changed = False
        for i in range(len(P_)):
            a, b, c = P_[i - 1], P_[i], P_[(i + 1) % len(P_)]
            d1, d2 = b - a, c - b
            l1, l2 = np.hypot(*d1), np.hypot(*d2)
            if l1 < 0.4 or abs(math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1 @ d2)) < math.radians(4):
                P_.pop(i); changed = True; break
    n = len(P_)
    lines = []
    for i in range(n):
        a, b = P_[i], P_[(i + 1) % n]; d = b - a; L = np.hypot(*d); m = (a + b) / 2
        ang = math.degrees(math.atan2(d[1], d[0])) % 180
        if min(ang, 180 - ang) < tol: d = np.array([1.0, 0.0])
        elif abs(ang - 90) < tol: d = np.array([0.0, 1.0])
        else: d = d / L
        lines.append((m, d))
    out = []
    for i in range(n):
        (m1, d1), (m2, d2) = lines[i - 1], lines[i]
        det = d1[0] * d2[1] - d1[1] * d2[0]
        if abs(det) < 1e-6:     # równoległe (uskok): dwa wierzchołki
            p = P_[i]
            out.append(m1 + d1 * ((p - m1) @ d1)); out.append(m2 + d2 * ((p - m2) @ d2))
        else:
            t = ((m2 - m1)[0] * d2[1] - (m2 - m1)[1] * d2[0]) / det
            out.append(m1 + d1 * t)
    return [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in out]


def main():
    osm = json.load(gzip.open(os.path.join(P.CACHE, 'osm.json.gz'), 'rt', encoding='utf-8'))
    defs = json.load(open(os.path.join(os.path.dirname(__file__), 'hero.json'), encoding='utf-8'))
    d5 = P.DSM('dsm05', 500, 0.5)
    allb = [b for b in osm['buildings'] if len(b['outer']) > 2]
    res = []
    for hd in defs:
        for pt in hd['at']:
            B = next(b for b in allb if inside(b['outer'], *pt))
            outer = B['outer']; inner = [r for r in B.get('inner', []) if len(r) > 2]
            th = axis_angle(outer); c = np.array(outer).mean(0)
            cs, sn = math.cos(th), math.sin(th)
            to_uv = lambda x, z: ((x - c[0]) * cs + (z - c[1]) * sn, -(x - c[0]) * sn + (z - c[1]) * cs)
            to_xz = lambda u, v: (c[0] + u * cs - v * sn, c[1] + u * sn + v * cs)
            rings = [regularize([to_uv(*p) for p in outer])] + [regularize([to_uv(*p) for p in r]) for r in inner]
            ro = np.array(rings[0])
            u0 = math.floor(ro[:, 0].min() - 6); u1 = math.ceil(ro[:, 0].max() + 6)
            v0 = math.floor(ro[:, 1].min() - 6); v1 = math.ceil(ro[:, 1].max() + 6)
            nu, nv = int((u1 - u0) / K), int((v1 - v0) / K)
            uu = u0 + (np.arange(nu) + 0.5) * K; vv = v0 + (np.arange(nv) + 0.5) * K
            UU, VV = np.meshgrid(uu, vv)
            X = c[0] + UU * cs - VV * sn; Z = c[1] + UU * sn + VV * cs
            E, N = P.to92.transform(P.LON0 + X / P.MLON, P.LAT0 - Z / P.MLAT)
            h = d5.sample(E, N) - P.WL
            h = np.where(np.isnan(h), np.nanmedian(h), h)
            # maska obrysu (środki komórek)
            im = Image.new('L', (nu, nv), 0); d = ImageDraw.Draw(im)
            g2 = lambda r: [((p[0] - u0) / K, (p[1] - v0) / K) for p in r]
            d.polygon(g2(rings[0]), fill=255)
            for r in rings[1:]: d.polygon(g2(r), fill=0)
            mask = np.asarray(im) > 127
            # grunt: interpolacja z otoczenia (bez budynku, drzew i aut)
            other = Image.new('L', (nu, nv), 0); od = ImageDraw.Draw(other)
            for b in allb:
                o = b['outer']
                if not any(abs(p[0] - c[0]) < 150 and abs(p[1] - c[1]) < 150 for p in o): continue
                od.polygon(g2([to_uv(*p) for p in o]), fill=255)
            bmask = nd.binary_dilation(np.asarray(other) > 127, iterations=3)
            lowp = nd.minimum_filter(h, 25)
            unknown = bmask | (h - lowp > 1.2)
            G = P.interp_ground(h, unknown, K) if (~unknown).any() else lowp
            G = nd.gaussian_filter(G, 2)
            # dach: mediana 3×3 w obrysie
            R = nd.median_filter(h, 3)
            # pas 1.25 m przy ścianach: NMPT miesza dach z gruntem (rozmycie, przesunięcie obrysu) —
            # wartości ekstrapolowane z pierścieni 1.5 m i 2.5 m w głąb (zachowuje spadek połaci do okapu)
            dist = nd.distance_transform_edt(mask)
            r3 = mask & (dist >= 3) & (dist < 4); r5 = mask & (dist >= 5) & (dist < 6)
            if r3.any() and r5.any():
                i3 = nd.distance_transform_edt(~r3, return_distances=False, return_indices=True)
                i5 = nd.distance_transform_edt(~r5, return_distances=False, return_indices=True)
                v3 = R[tuple(i3)]; v5 = R[tuple(i5)]
                ex = v3 + np.clip(v3 - v5, -0.5, 2.0) * (3.5 - dist) / 2
                edge = mask & (dist < 3)
                R = np.where(edge, np.maximum(R, ex), R)
            roofmed = float(np.median(R[mask]))
            # wieże: wyraźnie ponad dachem, zwarte, ≥ 30 m²
            towers = []
            cand = mask & (R > roofmed + 9)
            lab, nl = nd.label(nd.binary_opening(cand, iterations=2))
            tmask = np.zeros_like(mask)
            for li in range(1, nl + 1):
                m = lab == li
                if m.sum() * K * K < 30: continue
                rows = np.nonzero(m.mean(1) > 0)[0]; cols = np.nonzero(m.mean(0) > 0)[0]
                sub = m[rows.min():rows.max() + 1, cols.min():cols.max() + 1]
                rr = rows.min() + np.nonzero(sub.mean(1) > 0.5)[0]; cc = cols.min() + np.nonzero(sub.mean(0) > 0.5)[0]
                r0, r1, c0_, c1 = rr.min(), rr.max() + 1, cc.min(), cc.max() + 1
                Rt = R[r0:r1, c0_:c1]
                ring = np.zeros_like(Rt, bool); ring[:2, :] = ring[-2:, :] = ring[:, :2] = ring[:, -2:] = True
                ring &= ~np.pad(np.ones((Rt.shape[0] - 4, Rt.shape[1] - 4), bool), 2) if min(Rt.shape) > 4 else ring
                shaft = float(np.percentile(Rt[ring], 40))
                tip = float(np.percentile(h[r0:r1, c0_:c1], 99.7))
                prof = []
                for y in np.linspace(shaft, tip, 16)[:-1]:
                    fr = float((Rt >= y).mean()); prof.append([round(float(y), 2), round(math.sqrt(fr), 3)])
                gb = float(np.percentile(G[max(0, r0 - 6):r1 + 6, max(0, c0_ - 6):c1 + 6], 30))
                towers.append({'u0': round(u0 + c0_ * K, 2), 'u1': round(u0 + c1 * K, 2), 'v0': round(v0 + r0 * K, 2), 'v1': round(v0 + r1 * K, 2),
                               'base': round(gb, 2), 'shaft': round(shaft, 2), 'tip': round(tip, 2), 'prof': prof})
                tmask[r0:r1, c0_:c1] = True
            # przy wieżach NMPT „wspina się” po ich ścianach — dach w pasie 1.5 m ograniczony do poziomu z okolicy
            if tmask.any():
                dt = nd.distance_transform_edt(~tmask)
                near = (dt <= 3) & ~tmask & mask
                Rlow = nd.minimum_filter(np.where(tmask | ~mask, np.inf, R), 7)
                R = np.where(near & np.isfinite(Rlow), np.minimum(R, Rlow + 0.6), R)
            # dach z okapem 0.5 m: komórki poza obrysem = najbliższa wewnętrzna − 0.25 m
            roofm = mask & ~tmask
            ext = nd.binary_dilation(mask, iterations=1) & ~tmask
            idx = nd.distance_transform_edt(~mask, return_distances=False, return_indices=True)
            Rx = np.where(mask, R, R[tuple(idx)] - 0.25)
            roof = np.where(ext | roofm, np.round(Rx * 100), -32768).astype('<i2')
            # ściany
            def bil(A, u, v):
                cu = (u - u0) / K - 0.5; cv = (v - v0) / K - 0.5
                i0 = int(np.clip(math.floor(cv), 0, nv - 2)); j0 = int(np.clip(math.floor(cu), 0, nu - 2))
                fu = min(max(cu - j0, 0), 1); fv = min(max(cv - i0, 0), 1)
                return (A[i0, j0] * (1 - fu) + A[i0, j0 + 1] * fu) * (1 - fv) + (A[i0 + 1, j0] * (1 - fu) + A[i0 + 1, j0 + 1] * fu) * fv
            in_bld = lambda u, v: inside(rings[0], u, v) and not any(inside(r, u, v) for r in rings[1:])
            others = [[to_uv(*p) for p in b['outer']] for b in allb if b is not B and any(abs(p[0] - c[0]) < 160 and abs(p[1] - c[1]) < 160 for p in b['outer'])]
            in_tower = lambda u, v: any(t['u0'] <= u <= t['u1'] and t['v0'] <= v <= t['v1'] for t in towers)
            walls = []
            for ri, r in enumerate(rings):
                for a, b in zip(r, r[1:] + r[:1]):
                    a = np.array(a); b = np.array(b); dvec = b - a; L = float(np.hypot(*dvec))
                    if L < 0.3: continue
                    t = dvec / L; nrm = np.array([-t[1], t[0]])
                    m = (a + b) / 2
                    if not in_bld(*(m + nrm * 0.4)): nrm = -nrm          # nrm: do środka budynku
                    ns = max(2, int(round(L / K)) + 1)
                    top, base, occ = [], [], []
                    for s in np.linspace(0, L, ns):
                        p = a + t * s
                        vals = [bil(R, *(p + nrm * dd)) for dd in (0.6, 0.9, 1.2)]
                        tp = float(np.median(vals))
                        if in_tower(*(p + nrm * 0.9)):
                            tp = min(tp, min(tw['shaft'] for tw in towers))
                        bs = float(min(bil(G, *(p - nrm * dd)) for dd in (0.8, 1.6)))
                        q = p - nrm * 1.2
                        oc = any(inside(o, q[0], q[1]) for o in others)
                        top.append(int(round(tp * 100))); base.append(int(round(bs * 100))); occ.append(1 if oc else 0)
                    # wygładzenie góry wzdłuż ściany (mediana 5)
                    top = [int(v) for v in nd.median_filter(np.array(top), 5, mode='nearest')]
                    walls.append({'a': [round(float(a[0]), 2), round(float(a[1]), 2)], 'b': [round(float(b[0]), 2), round(float(b[1]), 2)],
                                  'in': ri > 0, 'top': top, 'base': base, 'occ': ''.join(map(str, occ))})
            res.append({'id': hd['id'] + ('' if pt == hd['at'][0] else f'-{hd["at"].index(pt)}'), 'name': B.get('name') or hd['name'], 'style': hd['style'],
                        'cx': round(float(c[0]), 3), 'cz': round(float(c[1]), 3), 'th': round(th, 6), 'k': K, 'u0': u0, 'v0': v0, 'nu': nu, 'nv': nv,
                        'roof': base64.b64encode(zlib.compress(roof.tobytes(), 9)).decode(), 'rings': rings, 'walls': walls, 'towers': towers,
                        'roofmed': round(roofmed, 2)})
            print(f"{res[-1]['id']}: θ={math.degrees(th):.1f}°, ściany {len(walls)}, wieże {len(towers)} "
                  f"{[(t['shaft'], t['tip']) for t in towers]}, dach mediana {roofmed:.1f}, grunt {np.median(G[mask]):.1f}", flush=True)
    out = os.path.join(ROOT, 'public', 'data', 'hero.json')
    json.dump({'buildings': res, 'attribution': 'kształt: OSM + NMPT GUGiK'}, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
    print('zapisano', out, os.path.getsize(out) // 1024, 'KB')


if __name__ == '__main__':
    main()
