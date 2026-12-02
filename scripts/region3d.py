"""Obszar mapy 3D (z czerwonej linii użytkownika): woda Dąbia, Odry Zachodniej, Przekopu Mieleńskiego, Regalicy
z pasem lądu wokół, ucięty od południa linią Most Długi → tory → Most Cłowy → Przestrzenna → Małe Dąbie.
Zwraca listę kafelków 256 m (i, j) w metrach lokalnych."""
import gzip, json, math, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

ROOT = os.path.join(os.path.dirname(__file__), '..')
LAT0, LON0 = 53.3965, 14.63525
p = math.radians(LAT0)
MLAT = 111132.92 - 559.82 * math.cos(2 * p) + 1.175 * math.cos(4 * p)
MLON = 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p) + 0.118 * math.cos(5 * p)
TILE = 256
# zasięg (lokalnie): lon 14.545…14.80, lat 53.385…53.51
X0, X1 = (14.545 - LON0) * MLON, (14.80 - LON0) * MLON
Z0, Z1 = -(53.51 - LAT0) * MLAT, -(53.385 - LAT0) * MLAT
BUF_W, BUF_E = 450, 700          # pas lądu wokół wody: zachód (miasto) / wschód (wsie nad jeziorem)
# linia południowa (lokalnie x, z): na południe od niej nie budujemy
SOUTH = [(-5600, -2650), (-4950, -2700), (-4200, -2300), (-3000, -1500), (-1900, -500), (-1300, 250), (0, 330),
         (1500, 380), (2400, 500), (3300, 380), (4200, -300), (6000, -900), (9000, -900)]


def region_mask(step=8):
    W, H = int((X1 - X0) / step), int((Z1 - Z0) / step)
    osm = json.load(gzip.open(os.path.join(ROOT, '.cache', 'osm.json.gz'), 'rt', encoding='utf-8'))
    px = lambda q: ((q[0] - X0) / step, (q[1] - Z0) / step)
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    for pg in osm['water']:
        if len(pg['outer']) > 2: d.polygon([px(q) for q in pg['outer']], fill=255)
    water = np.asarray(im) > 127
    # pas lądu liczony tylko od dużych wód (jezioro, rzeki, kanały portowe) — nie od stawów i rowów
    lab, n = nd.label(water); sizes = nd.sum(water, lab, range(1, n + 1)) * step * step
    big = np.zeros(n + 1, bool); big[1:] = sizes > 400_000
    dist = nd.distance_transform_edt(~big[lab]) * step
    xs = X0 + (np.arange(W) + 0.5) * step
    buf = np.where(xs[None, :] < -2500, BUF_W, BUF_E)
    m = dist < buf
    # ucięcie od południa
    sx = np.array([q[0] for q in SOUTH]); sz = np.array([q[1] for q in SOUTH])
    zlim = np.interp(xs, sx, sz)
    zs = Z0 + (np.arange(H) + 0.5) * step
    m &= zs[:, None] < zlim[None, :]
    return m, water, step, W, H


def tiles():
    m, water, step, W, H = region_mask()
    k = TILE // step
    out = []
    for j in range(math.floor(Z0 / TILE), math.ceil(Z1 / TILE)):
        for i in range(math.floor(X0 / TILE), math.ceil(X1 / TILE)):
            c0, r0 = int((i * TILE - X0) / step), int((j * TILE - Z0) / step)
            sub = m[max(0, r0):max(0, r0 + k), max(0, c0):max(0, c0 + k)]
            if sub.size and sub.any():
                w = water[max(0, r0):r0 + k, max(0, c0):c0 + k]
                land = sub & ~w
                out.append((i, j, bool(land.any()), float(w.mean()) if w.size else 0))
    return out


if __name__ == '__main__':
    m, water, step, W, H = region_mask()
    t = tiles()
    land = [x for x in t if x[2]]
    print('kafelki:', len(t), 'z lądem:', len(land), 'km² obszaru', m.sum() * step * step / 1e6, 'lądu', (m & ~water).sum() * step * step / 1e6)
    v = np.zeros((H, W, 3), np.uint8); v[water] = (40, 70, 110); v[m & ~water] = (90, 160, 80); v[~m & ~water] = (200, 200, 200)
    Image.fromarray(v).resize((W // 2, H // 2)).save('/tmp/region3d.png')
