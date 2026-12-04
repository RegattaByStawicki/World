"""Strefa „GTA” (Centrum Żeglarskie od nowa, docs/centrum-gta.md):
1) tekstury kafelkowe materiałów (proceduralne, bezszwowe) -> public/data/tex/gta_*.jpg
2) czysta mapa materiałów strefy (z mat.png bloku, wygładzona) + linia brzegu -> public/data/blocks/<blok>/gta.png, gta.json
Użycie: python3 scripts/prep_gta.py [dabie-centrum]"""
import json, sys, zlib, math
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ZONE = None  # cały blok (x0, x1, z0, z1 z meta.bounds); można zawęzić np. (-256, 128, -150, 128)
N = 1024
rng = np.random.default_rng(7)

def pnoise(scale, n=N, seed=None):
    """bezszwowy szum: filtrowany biały szum w dziedzinie częstotliwości (okresowy z definicji)"""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((n, n)))
    k = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.fftfreq(n)[None, :] ** 2
    f *= np.exp(-k * (n / scale) ** 2 * 2)
    a = np.real(np.fft.ifft2(f)); a -= a.mean(); return a / (a.std() + 1e-9)

def save(name, rgb):
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(f'public/data/tex/gta_{name}.jpg', quality=88)

def col(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)

def wrap_lines(img, pts_list, width, val):
    """rysuje łamane z zawijaniem (pęknięcia bezszwowe)"""
    from PIL import ImageDraw
    big = Image.fromarray(np.zeros((N * 3, N * 3), np.uint8)); d = ImageDraw.Draw(big)
    for pts in pts_list:
        for ox in (0, N, 2 * N):
            for oy in (0, N, 2 * N):
                d.line([(x + ox, y + oy) for x, y in pts], fill=255, width=width)
    a = np.array(big, np.float32) / 255
    m = np.zeros((N, N), np.float32)
    for i in range(3):
        for j in range(3): m = np.maximum(m, a[i * N:(i + 1) * N, j * N:(j + 1) * N])
    return m

def crack_paths(n, steps, step):
    out = []
    for _ in range(n):
        x, y, a = rng.uniform(0, N), rng.uniform(0, N), rng.uniform(0, 6.28)
        pts = [(x, y)]
        for _ in range(steps):
            a += rng.normal(0, 0.5); x += math.cos(a) * step; y += math.sin(a) * step; pts.append((x, y))
        out.append(pts)
    return out

def textures():
    # asfalt (kafel 4 m): ziarno, kruszywo, łaty, pęknięcia
    g = pnoise(300, seed=1) * 6 + pnoise(40, seed=2) * 4 + rng.standard_normal((N, N)) * 7
    base = col('#626467')[None, None] + g[..., None]
    sp = (rng.random((N, N)) > 0.985); base[sp] += 28
    patch = (pnoise(90, seed=3) > 1.1); base[patch] *= 0.82
    cr = nd.gaussian_filter(wrap_lines(None, crack_paths(5, 40, 9), 2, 1), 0.6)
    base *= (1 - 0.55 * np.clip(cr * 2, 0, 1))[..., None]
    save('asfalt', base)
    # kostka betonowa (kafel 2 m): cegiełki 20x10 cm na przemian, fugi, bevel
    px = N / 2.0 / 100  # px na cm
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) / px  # cm
    row = np.floor(y / 10); xx = x + (row % 2) * 10
    cid = row * 37 + np.floor(xx / 20)
    fx = np.mod(xx, 20) / 20; fy = np.mod(y, 10) / 10
    edge = np.minimum(np.minimum(fx, 1 - fx) * 20, np.minimum(fy, 1 - fy) * 10)  # cm do krawędzi
    rnd = np.vectorize(lambda c: (math.sin(c * 12.9898) * 43758.5453) % 1)(cid % 4096 + 0.5)
    shade = 0.86 + 0.22 * rnd
    bevel = np.clip(edge / 1.2, 0, 1) ** 0.6
    gap = np.clip((edge - 0.25) / 0.35, 0, 1)
    c = col('#8d8a84')[None, None] * (shade * (0.55 + 0.45 * bevel))[..., None] + pnoise(30, seed=4)[..., None] * 5 + rng.standard_normal((N, N, 1)) * 4
    c = c * gap[..., None] + col('#3b3a36')[None, None] * (1 - gap[..., None])
    c *= (1 + 0.06 * pnoise(200, seed=5))[..., None]
    save('kostka', c)
    # trawa (kafel 6 m): źdźbła (szum anizotropowy), kępy żółte
    b1 = nd.gaussian_filter(rng.standard_normal((N, N)), (3, 0.7), mode='wrap')
    b2 = nd.gaussian_filter(rng.standard_normal((N, N)), (0.7, 3), mode='wrap')
    bl = (b1 + b2) * 3
    dry = np.clip(pnoise(150, seed=6) * 0.5 + 0.2, 0, 1)[..., None]
    gcol = col('#4f6b2c')[None, None] * (1 - dry) + col('#8a8446')[None, None] * dry
    gcol = gcol * (1 + 0.1 * pnoise(60, seed=7))[..., None] + bl[..., None] * 9
    save('trawa', gcol)
    # beton (kafel 4 m): płyty 2x2 m, fugi, zacieki
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) / (N / 4.0)
    j = np.minimum(np.abs(np.mod(x, 2) - 0), np.abs(np.mod(x, 2) - 2)); j = np.minimum(j, np.minimum(np.mod(y, 2), 2 - np.mod(y, 2)))
    jm = np.clip(j / 0.012, 0, 1)
    c = col('#a8a49b')[None, None] + (pnoise(120, seed=8) * 7 + pnoise(20, seed=9) * 4 + rng.standard_normal((N, N)) * 3)[..., None]
    c *= (1 - 0.12 * np.clip(pnoise(260, seed=10) - 0.6, 0, 1))[..., None]
    c *= (0.55 + 0.45 * jm)[..., None]
    save('beton', c)
    # piasek (kafel 4 m)
    c = col('#c9b48a')[None, None] + (pnoise(80, seed=11) * 9 + rng.standard_normal((N, N)) * 6)[..., None]
    c += (np.sin(np.mgrid[0:N, 0:N][0] / N * 2 * math.pi * 9 + pnoise(200, seed=12) * 2) * 4)[..., None]
    save('piasek', c)
    # ziemia/żwir (kafel 4 m)
    c = col('#7a6a52')[None, None] + (pnoise(60, seed=13) * 10 + rng.standard_normal((N, N)) * 9)[..., None]
    peb = (rng.random((N, N)) > 0.975); c[nd.binary_dilation(peb)] += 25
    save('ziemia', c)

# klasy strefy -> warstwy tekstur: 0 trawa, 1 asfalt, 2 kostka, 3 beton, 4 piasek, 5 ziemia, 255 woda
REMAP = {0: 0, 1: 0, 2: 1, 3: 2, 4: 4, 5: 5, 6: 0, 7: 255, 8: 3, 9: 0}

def zone(name):
    d = f'public/data/blocks/{name}/'
    meta = json.load(open(d + 'meta.json'))
    x0, z0 = meta['bounds'][0], meta['bounds'][1]
    S = meta['matStep']; gs = meta['groundStep']; gn = meta['gn']
    mat = np.array(Image.open(d + 'mat.png'))
    assert gs == 1
    H = np.frombuffer(zlib.decompress(open(d + 'ground.bin', 'rb').read()), np.int16).reshape(gn, gn) / 100
    X0, X1, Z0, Z1 = ZONE or (meta['bounds'][0], meta['bounds'][2], meta['bounds'][1], meta['bounds'][3])
    r0, r1, c0, c1 = int((Z0 - z0) / S), int((Z1 - z0) / S), int((X0 - x0) / S), int((X1 - x0) / S)
    m = np.vectorize(REMAP.get)(mat[r0:r1, c0:c1]).astype(np.uint8)
    # woda z wysokości (pewniejsza niż klasa)
    hz = H[int(Z0 - z0):int(Z1 - z0), int(X0 - x0):int(X1 - x0)]
    hz = np.kron(hz, np.ones((2, 2)))[:m.shape[0], :m.shape[1]]
    water = (hz < -0.3) | ((mat[r0:r1, c0:c1] == 7) & (hz < 0.15))
    water = nd.binary_opening(water, iterations=2)
    # uproszczenie jak w grze: beton -> asfalt (klasyfikacja betonu z ortofoto jest zaszumiona), ziemia -> trawa
    m[m == 3] = 1; m[m == 5] = 0
    land = ~water
    def mode(m, k):
        best, bc = np.zeros(m.shape, np.uint8), np.full(m.shape, -1.0)
        for c in (0, 1, 2, 4):
            cnt = nd.uniform_filter(((m == c) & land).astype(np.float32), k)
            if c == 0: cnt *= 1.08
            upd = cnt > bc; best[upd] = c; bc[upd] = cnt[upd]
        return best
    best = mode(mode(m, 11), 7)
    # małe wyspy klas -> tło trawy
    for c in (1, 2, 4):
        lab, nl = nd.label(best == c)
        if nl:
            sz = nd.sum(np.ones_like(lab), lab, range(1, nl + 1)) * S * S
            small = np.isin(lab, np.nonzero(sz < 60)[0] + 1); best[small] = 0
    lab, nl = nd.label(best == 0)
    if nl:
        sz = nd.sum(np.ones_like(lab), lab, range(1, nl + 1)) * S * S
        small = np.isin(lab, np.nonzero(sz < 25)[0] + 1)
        filled = mode(np.where(small, 9, best).astype(np.uint8), 15); best[small] = filled[small]
    # drogi z OSM: service -> asfalt 5 m, chodniki -> kostka 2 m
    import gzip
    from PIL import ImageDraw
    osm = json.load(gzip.open('.cache/osm.json.gz', 'rt'))
    im = Image.fromarray(best); dr = ImageDraw.Draw(im)
    for r in osm['roads']:
        pts = r.get('pts') or r.get('line') or []
        if not any(X0 - 20 < p[0] < X1 + 20 and Z0 - 20 < p[1] < Z1 + 20 for p in pts): continue
        if r.get('bridge'): continue
        w, c = {'service': (5.0, 1), 'footway': (2.2, 2), 'pedestrian': (4.0, 2), 'cycleway': (2.5, 1), 'path': (1.8, 2), 'track': (3.0, 5), 'living_street': (5.0, 2),
                'residential': (6.5, 1), 'unclassified': (6.0, 1), 'tertiary': (8.0, 1), 'secondary': (10.0, 1), 'primary': (12.0, 1), 'trunk': (14.0, 1)}.get(r['kind'], (0, 0))
        if not w: continue
        dr.line([((p[0] - X0) / S, (p[1] - Z0) / S) for p in pts], fill=c, width=int(w / S), joint='curve')
    best = np.array(im)
    # promenada: pas 6 m od brzegu, tam gdzie utwardzone -> kostka
    dw = nd.distance_transform_edt(~water) * S
    paved = nd.binary_dilation(best == 1, iterations=4) | (best == 2)
    best[(dw < 6) & paved & land] = 2
    best[(best == 4) & (dw > 25)] = 0   # piasek tylko przy wodzie (dalej to suche łąki źle sklasyfikowane)
    best[water] = 255
    Image.fromarray(best).save(d + 'gta.png')
    # linia brzegu: kontur wody (H=0.15) jako łamane, uproszczone
    from skimage import measure
    cs = measure.find_contours(nd.gaussian_filter(hz.astype(np.float32), 2), 0.15)
    shore = []
    for c in cs:
        if len(c) < 40: continue
        pts = [[round(X0 + (q[1] + 0.5) * S, 2), round(Z0 + (q[0] + 0.5) * S, 2)] for q in c[::4]]
        shore.append(pts)
    # krawężniki: granica nawierzchni utwardzonej z trawą (wygładzona)
    pav = nd.gaussian_filter(((best == 1) | (best == 2)).astype(np.float32), 1.5)
    curbs = []
    for c in measure.find_contours(pav, 0.5):
        if len(c) < 12: continue
        pts = [[round(X0 + (q[1] + 0.5) * S, 2), round(Z0 + (q[0] + 0.5) * S, 2)] for q in c[::3]]
        # pomijamy odcinki przy wodzie (tam nabrzeże)
        cur = []
        for p in pts:
            i, j = int((p[1] - Z0) / S), int((p[0] - X0) / S)
            if 0 <= i < dw.shape[0] and 0 <= j < dw.shape[1] and dw[i, j] > 3: cur.append(p)
            else:
                if len(cur) > 3: curbs.append(cur)
                cur = []
        if len(cur) > 3: curbs.append(cur)
    json.dump({'zone': [X0, X1, Z0, Z1], 'step': S, 'shore': shore, 'curbs': curbs,
               'layers': ['trawa', 'asfalt', 'kostka', 'beton', 'piasek', 'ziemia'], 'tile': [6, 4, 2, 4, 4, 4]},
              open(d + 'gta.json', 'w'))
    print('strefa', m.shape, 'brzeg', [len(s) for s in shore], 'klasy', np.unique(best, return_counts=True))

if __name__ == '__main__':
    if '--no-tex' not in sys.argv:
        import os; os.makedirs('public/data/tex', exist_ok=True); textures()
    zone(next((a for a in sys.argv[1:] if not a.startswith('--')), 'dabie-centrum'))
