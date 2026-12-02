#!/usr/bin/env python3
"""Wały Chrobrego — detale tarasów z NMPT 0.5 m: krawędź tarasu z fontanną (balustrada), krawędzie bastionów,
schody z górnej promenady, latarnie, dwie wieże oświetleniowe przy Odrze, fontanna.
Układ obrócony wzdłuż osi Wałów (θ = 29.8°, środek -4621, -3697): u → ku Odrze, v → na południe.
Wyjście: public/data/waly.json (współrzędne świata x, z, y gry)."""
import json, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import prep3d as P

CX, CZ, TH = -4621.0, -3697.0, math.radians(29.8)
cs, sn = math.cos(TH), math.sin(TH)
W = lambda u, v: (CX + u * cs - v * sn, CZ + u * sn + v * cs)
d5 = P.DSM('dsm05', 500, 0.5)


def H(u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    x = CX + u * cs - v * sn; z = CZ + u * sn + v * cs
    E, N = P.to92.transform(P.LON0 + x / P.MLON, P.LAT0 - z / P.MLAT)
    return d5.sample(np.atleast_1d(E), np.atleast_1d(N)) - P.WL


def edge(vs, u_from, u_to, hi, lo, step=0.25):
    """Dla każdego v: pierwsze u (od u_from do u_to), gdzie teren spada z > hi do < lo — krawędź muru."""
    us = np.arange(u_from, u_to, step)
    out = []
    for v in vs:
        h = H(us, np.full_like(us, v))
        ok = None
        for i in range(len(us) - 8):
            if h[i] > hi and h[i + 8] < lo:
                j = i + int(np.argmax(np.diff(-h[i:i + 9])))     # najbardziej strome miejsce
                ok = (float(us[j]), float(np.median(h[max(0, i - 6):i + 1])))
                break
        out.append((v, ok))
    return out


def polylines(samples, maxgap=1.5):
    lines, cur = [], []
    for v, ok in samples:
        if ok is None:
            if len(cur) > 3: lines.append(cur)
            cur = []; continue
        if cur and abs(ok[0] - cur[-1][0]) > maxgap:
            if len(cur) > 3: lines.append(cur)
            cur = []
        cur.append((ok[0], v, ok[1]))
    if len(cur) > 3: lines.append(cur)
    out = []
    for L in lines:
        arr = np.array(L)
        # wygładzenie u i y wzdłuż linii
        from scipy.ndimage import uniform_filter1d
        arr[:, 0] = uniform_filter1d(arr[:, 0], 5, mode='nearest'); arr[:, 2] = uniform_filter1d(arr[:, 2], 7, mode='nearest')
        out.append([[round(W(u, v)[0], 2), round(W(u, v)[1], 2), round(float(y), 2)] for u, v, y in arr[::2]])
    return out


def main():
    rails = []
    # taras z fontanną (13 m) nad placem (4 m): łuk
    rails += polylines(edge(np.arange(-36, 36.1, 0.5), -12, 32, 11.5, 8.5))
    # bastiony z pawilonami (~16.7 m)
    for rng in (np.arange(-74, -43, 0.5), np.arange(44, 74.1, 0.5)):
        rails += polylines(edge(rng, -26, 0, 15.5, 12.5))
    # górna promenada: krawędź nad schodami (18.2 m) — balustrada tylko przy bastionach, schody na całej szerokości
    vs = np.arange(-46, 46.1, 1.0)
    us = np.arange(-40, -20, 0.5)
    prof = np.median(np.stack([H(us, np.full_like(us, v)) for v in vs]), 0)
    top, bot = float(prof[:4].mean()), float(prof[-4:].mean())
    i0 = int(np.argmax(prof < top - 0.25)); i1 = int(np.argmax(prof < bot + 0.25))
    u_top, u_bot = float(us[max(0, i0 - 1)]), float(us[i1])
    nsteps = max(3, int(round((top - bot) / 0.16)))
    stairs = {'a': [round(c, 2) for c in W(u_top, -46)], 'b': [round(c, 2) for c in W(u_top, 46)],
              'dir': [round(cs, 5), round(sn, 5)], 'run': round(u_bot - u_top, 2), 'top': round(top, 2), 'bot': round(bot, 2), 'n': nsteps}
    print(f'schody: u {u_top:.1f}..{u_bot:.1f}, {top:.2f} → {bot:.2f} m, {nsteps} stopni')
    # wieże oświetleniowe (w NMPT ich nie ma — położenie z ortofoto i cieni)
    towers = []
    for (u, v) in ((39.5, -31.5), (39.5, 23.0)):
        x, z = W(u, v); towers.append([round(x, 2), round(z, 2), round(float(H([u], [v])[0]), 2)])
    # fontanna: misa przy murze tarasu (trzy łuki), poziom placu
    plaza = float(np.median(H(np.full(9, 24.0), np.linspace(-10, 6, 9))))
    lobes = []
    for (u, v, r) in ((20.6, -10.5, 6.2), (25.2, -2.8, 3.6), (20.6, 5.0, 6.2)):
        x, z = W(u, v); lobes.append([round(x, 2), round(z, 2), r])
    wall_u = 19.6
    fountain = {'lobes': lobes, 'y': round(plaza, 2), 'wall': [[round(c, 2) for c in W(wall_u, -17.5)], [round(c, 2) for c in W(wall_u, 12)]],
                'jets': [[round(c, 2) for c in W(wall_u, v)] for v in (-12, -7.5, -2.8, 2, 6.5)], 'dirU': [round(cs, 5), round(sn, 5)]}
    out = {'rails': rails, 'stairs': stairs, 'towers': towers, 'fountain': fountain, 'frame': {'cx': CX, 'cz': CZ, 'th': TH}}
    p = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'waly.json')
    json.dump(out, open(p, 'w'), separators=(',', ':'))
    print('balustrady:', len(rails), [len(r) for r in rails], 'wieże', towers, 'plac', plaza)


if __name__ == '__main__':
    main()
