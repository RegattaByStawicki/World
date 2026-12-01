#!/usr/bin/env python3
"""Warstwa 'west': LOK, AZS, YKP, Marina Pogoń (Przestrzenna / Dąbska Struga).
Ostre ortofoto GUGiK (~27 cm/px, 2x2 kafelki 2048 px), heightmapa 2 m z wody OSM + ortofoto,
drzewa z ortofoto, pomosty i budynki z OSM -> public/data/west*.
Uruchom: python3 scripts/prep_west.py [--refetch]   (wymaga .cache/osm.json.gz)"""
import gzip, io, json, math, os, sys, urllib.request
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
sys.path.insert(0, os.path.dirname(__file__))
from prep_showcase import LAT0, LON0, MLAT, MLON, WMS, water_auto, heights_from_mask, trees, OUT, RAW

NAME = 'west'
X0, X1, Z0, Z1 = -1350.0, -283.0, -650.0, 450.0          # metry lokalne; x1 = zachodnia krawędź wizytówki
TILES = 2                                                   # 2x2 kafelki
TPX = 2048
GRID = 2.0                                                  # m na komórkę heightmapy

def latlon(x, z): return LAT0 - z / MLAT, LON0 + x / MLON

def fetch_tile(i, j):
    f = os.path.join(RAW, f'{NAME}_{i}_{j}.jpg')
    if os.path.exists(f) and '--refetch' not in sys.argv: return f
    tx0 = X0 + (X1 - X0) * i / TILES; tx1 = X0 + (X1 - X0) * (i + 1) / TILES
    tz0 = Z0 + (Z1 - Z0) * j / TILES; tz1 = Z0 + (Z1 - Z0) * (j + 1) / TILES
    la1, lo0 = latlon(tx0, tz0); la0, lo1 = latlon(tx1, tz1)
    url = f"{WMS}&WIDTH={TPX}&HEIGHT={TPX}&BBOX={la0},{lo0},{la1},{lo1}"
    for _ in range(4):
        data = urllib.request.urlopen(url, timeout=180).read()
        if Image.open(io.BytesIO(data)).getextrema()[0][0] < 200: open(f, 'wb').write(data); return f
    raise SystemExit(f'ortho tile {i},{j} failed')

def main():
    osm = json.load(gzip.open(os.path.join(RAW, 'osm.json.gz'), 'rt', encoding='utf-8'))
    # mozaika ortofoto
    W = H = TPX * TILES
    mosaic = Image.new('RGB', (W, H))
    for i in range(TILES):
        for j in range(TILES):
            f = fetch_tile(i, j); im = Image.open(f).convert('RGB')
            mosaic.paste(im, (i * TPX, j * TPX))
            im.save(os.path.join(OUT, f'{NAME}_ortho_{i}_{j}.jpg'), quality=80)
    a = np.asarray(mosaic).astype(np.float32)
    sx, sz = (X1 - X0) / W, (Z1 - Z0) / H
    px = lambda q: ((q[0] - X0) / sx, (q[1] - Z0) / sz)

    # woda: ortofoto (domknięte, żeby jachty/pomosty nie były lądem) + OSM
    auto = water_auto(a, 9, 20000, 8000)
    R = 48
    D = nd.distance_transform_edt(~auto) <= R; closed = (nd.distance_transform_edt(D) > R) | auto
    lab, n = nd.label(~closed); szs = nd.sum(~closed, lab, range(1, n + 1)); keep = np.zeros(n + 1, bool); keep[1:] = szs > 150000
    closed = ~keep[lab]
    om = Image.new('L', (W, H), 0); d = ImageDraw.Draw(om)
    for pg in osm['water']:
        if len(pg['outer']) > 2: d.polygon([px(q) for q in pg['outer']], fill=255)
        for inn in pg.get('inner', []):
            if len(inn) > 2: d.polygon([px(q) for q in inn], fill=0)
    for pg in osm['islands']:
        if len(pg['outer']) > 2: d.polygon([px(q) for q in pg['outer']], fill=0)
    osm_w = np.asarray(om) > 127
    # budynki z OSM to zawsze ląd
    bm = Image.new('L', (W, H), 0); db = ImageDraw.Draw(bm)
    for b in osm['buildings']:
        if len(b['outer']) > 2: db.polygon([px(q) for q in b['outer']], fill=255)
    bld = nd.binary_dilation(np.asarray(bm) > 127, iterations=8)
    water = (closed | osm_w) & ~bld
    gw, gh = int(round((X1 - X0) / GRID)), int(round((Z1 - Z0) / GRID))
    wm = np.asarray(Image.fromarray((water * 255).astype(np.uint8)).resize((gw, gh), Image.BILINEAR)) > 127
    h = heights_from_mask(wm, 0.9, -2.5, 1)
    lo, hi = -4.0, 4.0
    Image.fromarray(np.clip((h - lo) / (hi - lo) * 255, 0, 255).astype(np.uint8)).save(os.path.join(OUT, f'{NAME}_height.png'), optimize=True)
    E = dict(x0=X0, x1=X1, z0=Z0, z1=Z1)

    inb = lambda q: X0 < q[0] < X1 and Z0 < q[1] < Z1
    piers = [{'pts': p['pts'], 'floating': bool(p.get('floating')), 'width': p.get('width'), 'name': p.get('name')}
             for p in osm['piers'] if p['kind'] == 'pier' and not p['area'] and any(inb(q) for q in p['pts'])]
    blds = [{'outer': b['outer'], 'levels': b.get('levels'), 'height': b.get('height'), 'type': b['type'], 'roof': b.get('roof'),
             'colour': b.get('colour'), 'roofColour': b.get('roofColour')}
            for b in osm['buildings'] if inb(b['outer'][0])]
    tr = trees(a, water, E, 26, 3500)
    meta_f = os.path.join(OUT, 'world.json'); meta = json.load(open(meta_f))
    meta[NAME] = {'extent': E, 'grid': [gw, gh], 'hmin': lo, 'hmax': hi, 'trees': tr, 'tiles': TILES}
    json.dump(meta, open(meta_f, 'w'), separators=(',', ':'))
    json.dump({'piers': piers, 'buildings': blds}, open(os.path.join(OUT, f'{NAME}_osm.json'), 'w'), separators=(',', ':'))
    Image.fromarray(((~water) * 255).astype(np.uint8)).resize((1024, 1056)).save('/tmp/west_land.png')
    print(NAME, 'grid', gw, gh, 'piers', len(piers), 'buildings', len(blds), 'trees', len(tr), 'water %.0f%%' % (water.mean() * 100))

if __name__ == '__main__': main()
