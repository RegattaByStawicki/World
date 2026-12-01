#!/usr/bin/env python3
"""Obszar portu ładowany na żądanie: ostre ortofoto GUGiK (2x2 kafelki 2048 px), heightmapa 2 m
(woda z ortofoto + OSM), drzewa z ortofoto, pomosty i budynki z OSM.
Uruchom: python3 scripts/prep_area.py [nazwa ...] [--refetch]   (konfiguracja: scripts/areas.json, dane OSM: .cache/osm.json.gz)
Wyjście: public/data/areas/<nazwa>/* + wpis w public/data/world.json -> areas."""
import gzip, io, json, os, sys, time, urllib.request
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
sys.path.insert(0, os.path.dirname(__file__))
from prep_showcase import LAT0, LON0, MLAT, MLON, WMS, water_auto, heights_from_mask, trees, OUT, RAW

TILES, TPX, GRID = 2, 2048, 2.0
ROOT_DIR = os.path.join(os.path.dirname(__file__), '..')
latlon = lambda x, z: (LAT0 - z / MLAT, LON0 + x / MLON)

def build(cfg, osm):
    name = cfg['name']; X0, X1, Z0, Z1 = cfg['x0'], cfg['x1'], cfg['z0'], cfg['z1']
    out = os.path.join(OUT, 'areas', name); os.makedirs(out, exist_ok=True)
    W = H = TPX * TILES; mosaic = Image.new('RGB', (W, H))
    for i in range(TILES):
        for j in range(TILES):
            f = os.path.join(RAW, f'{name}_{i}_{j}.jpg')
            if not os.path.exists(f) or '--refetch' in sys.argv:
                tx0 = X0 + (X1 - X0) * i / TILES; tx1 = X0 + (X1 - X0) * (i + 1) / TILES
                tz0 = Z0 + (Z1 - Z0) * j / TILES; tz1 = Z0 + (Z1 - Z0) * (j + 1) / TILES
                la1, lo0 = latlon(tx0, tz0); la0, lo1 = latlon(tx1, tz1)
                url = f"{WMS}&WIDTH={TPX}&HEIGHT={TPX}&BBOX={la0},{lo0},{la1},{lo1}"
                for k in range(8):
                    try:
                        data = urllib.request.urlopen(url, timeout=180).read()
                        if Image.open(io.BytesIO(data)).getextrema()[0][0] < 200: open(f, 'wb').write(data); break
                    except Exception as e: print(name, i, j, 'ponawiam:', e)
                    time.sleep(4 * (k + 1))
                else: raise SystemExit(f'{name}: kafelek {i},{j} nie pobrany')
            im = Image.open(f).convert('RGB'); mosaic.paste(im, (i * TPX, j * TPX))
            im.save(os.path.join(out, f'ortho_{i}_{j}.jpg'), quality=80)
    a = np.asarray(mosaic).astype(np.float32)
    sx, sz = (X1 - X0) / W, (Z1 - Z0) / H
    px = lambda q: ((q[0] - X0) / sx, (q[1] - Z0) / sz)
    auto = water_auto(a, 9, 20000, 8000)
    R = 48
    D = nd.distance_transform_edt(~auto) <= R; closed = (nd.distance_transform_edt(D) > R) | auto
    lab, n = nd.label(~closed); s = nd.sum(~closed, lab, range(1, n + 1)); keep = np.zeros(n + 1, bool); keep[1:] = s > 150000
    closed = ~keep[lab]
    om = Image.new('L', (W, H), 0); d = ImageDraw.Draw(om)
    for pg in osm['water']:
        if len(pg['outer']) > 2: d.polygon([px(q) for q in pg['outer']], fill=255)
        for inn in pg.get('inner', []):
            if len(inn) > 2: d.polygon([px(q) for q in inn], fill=0)
    for pg in osm['islands']:
        if len(pg['outer']) > 2: d.polygon([px(q) for q in pg['outer']], fill=0)
    osm_w = np.asarray(om) > 127
    bm = Image.new('L', (W, H), 0); db = ImageDraw.Draw(bm)
    for b in osm['buildings']:
        if len(b['outer']) > 2: db.polygon([px(q) for q in b['outer']], fill=255)
    bld = nd.binary_dilation(np.asarray(bm) > 127, iterations=8)
    # ortofoto bywa mylone przez cienie lasu: woda z ortofoto liczy się tylko blisko wody z OSM
    near_osm = nd.distance_transform_edt(~osm_w) * sx < 120
    # poza zasięgiem pobranych danych OSM (bbox) nie ma czym potwierdzić wody — tam ufamy samemu ortofoto
    bS, bW, bN, bE = osm['bbox']
    xs_ = X0 + (np.arange(W) + 0.5) * sx; zs_ = Z0 + (np.arange(H) + 0.5) * sz
    lon_ = LON0 + xs_ / MLON; lat_ = LAT0 - zs_ / MLAT
    no_osm = ~(((lat_ > bS) & (lat_ < bN))[:, None] & ((lon_ > bW) & (lon_ < bE))[None, :])
    water = ((closed & (near_osm | no_osm)) | osm_w) & ~bld
    if no_osm.any():   # bez OSM: małe, odcięte „wody” z ortofoto to cienie dróg i dachów
        lab, n = nd.label(water); sz_ = nd.sum(water, lab, range(1, n + 1)); small = np.zeros(n + 1, bool); small[1:] = sz_ * sx * sz < 5000
        water &= ~(small[lab] & no_osm)
    # pod statkami z listy (src/data/ships.json) zawsze woda — na ortofoto kadłub wygląda jak ląd
    shp = Image.new('L', (W, H), 0); ds = ImageDraw.Draw(shp)
    for sh in json.load(open(os.path.join(ROOT_DIR, 'src', 'data', 'ships.json'))):
        (ax, az), (bx, bz) = sh['a'], sh['b']; L = ((bx - ax) ** 2 + (bz - az) ** 2) ** 0.5 or 1
        B = L * 0.2 + 6; nx, nz = -(bz - az) / L * B / 2, (bx - ax) / L * B / 2
        ds.polygon([px((ax + nx, az + nz)), px((bx + nx, bz + nz)), px((bx - nx, bz - nz)), px((ax - nx, az - nz))], fill=255)
    water |= np.asarray(shp) > 127
    gw, gh = int(round((X1 - X0) / GRID)), int(round((Z1 - Z0) / GRID))
    wm = np.asarray(Image.fromarray((water * 255).astype(np.uint8)).resize((gw, gh), Image.BILINEAR)) > 127
    h = heights_from_mask(wm, 0.9, -2.5, 1); lo, hi = -4.0, 4.0
    Image.fromarray(np.clip((h - lo) / (hi - lo) * 255, 0, 255).astype(np.uint8)).save(os.path.join(out, 'height.png'), optimize=True)
    E = dict(x0=X0, x1=X1, z0=Z0, z1=Z1)
    inb = lambda q: X0 < q[0] < X1 and Z0 < q[1] < Z1
    piers = [{'pts': p['pts'], 'floating': bool(p.get('floating')), 'width': p.get('width'), 'name': p.get('name')}
             for p in osm['piers'] if p['kind'] == 'pier' and not p['area'] and any(inb(q) for q in p['pts'])]
    # pomosty odrysowane ręcznie (scripts/manual_piers.json)
    import math as _m
    manual = json.load(open(os.path.join(os.path.dirname(__file__), 'manual_piers.json'))).get(name, [])
    for mp in manual:
        if 'canal' in mp:
            c = mp['canal']
            for side in (1, -1):
                pts = []
                for i, (x, z) in enumerate(c):
                    pa, pb = c[max(0, i - 1)], c[min(len(c) - 1, i + 1)]
                    dx, dz = pb[0] - pa[0], pb[1] - pa[1]; L = _m.hypot(dx, dz) or 1
                    pts.append([round(x - dz / L * mp['offset'] * side, 1), round(z + dx / L * mp['offset'] * side, 1)])
                piers.append({'pts': pts, 'floating': False, 'width': mp['width'], 'name': mp['name'], 'spacing': mp.get('spacing')})
        else: piers.append({'pts': mp['pts'], 'floating': mp.get('floating', False), 'width': mp.get('width'), 'name': mp.get('name')})
    blds = [{'outer': b['outer'], 'levels': b.get('levels'), 'height': b.get('height'), 'type': b['type'], 'roof': b.get('roof'),
             'colour': b.get('colour'), 'roofColour': b.get('roofColour')} for b in osm['buildings'] if inb(b['outer'][0])]
    tr = trees(a, water, E, 26, 3000)
    dens = cfg.get('trees', 1.0)
    tr = tr[:int(len(tr) * dens)]
    # miejsca przy nabrzeżach wewnątrz obrysów marin z OSM (dziobem do kei), gdy brakuje pomostów
    quay = []
    gx = lambda q: ((q[0] - X0) / GRID, (q[1] - Z0) / GRID)
    dist_land = nd.distance_transform_edt(wm)            # komórki wody: odległość do lądu
    gzz, gxx = np.gradient(nd.gaussian_filter(dist_land.astype(np.float32), 1.0))
    has_canal = any('canal' in mp for mp in manual)
    for m in osm['marinas']:
        if not inb(m['at']) or has_canal: continue
        mm = Image.new('L', (gw, gh), 0); dm = ImageDraw.Draw(mm)
        if not (m.get('outline') and len(m['outline']) > 2): continue   # bez obrysu nie zgadujemy (łodzie stałyby na dzikim brzegu)
        dm.polygon([gx(q) for q in m['outline']], fill=255)
        inside = np.asarray(mm) > 127
        basin = nd.maximum_filter(dist_land, size=61) < 25   # w promieniu ~60 m woda nie szersza niż ~100 m (basen, nie rzeka)
        edge = wm & inside & (dist_land <= 1.01) & basin
        ys, xs = np.nonzero(edge); taken = []
        for k in np.argsort(xs * 7919 + ys):
            x, z = X0 + (xs[k] + .5) * GRID, Z0 + (ys[k] + .5) * GRID
            if any((x - tx) ** 2 + (z - tz) ** 2 < 4.0 ** 2 for tx, tz in taken[-60:]): continue
            hx, hz = -gxx[ys[k], xs[k]], -gzz[ys[k], xs[k]]; n = (hx * hx + hz * hz) ** 0.5
            if n < 1e-4: continue
            hx, hz = hx / n, hz / n
            taken.append((x, z)); quay.append([round(x + hx * 0.3, 1), round(z + hz * 0.3, 1), round(float(np.arctan2(-hx, -hz)), 3)])
    json.dump({'piers': piers, 'buildings': blds, 'trees': tr, 'quay': quay}, open(os.path.join(out, 'osm.json'), 'w'), separators=(',', ':'))
    Image.fromarray(((~water) * 255).astype(np.uint8)).resize((512, 512)).save(f'/tmp/area_{name}.png')
    print(f"{name}: pomosty {len(piers)}, nabrzeża {len(quay)} miejsc, budynki {len(blds)}, drzewa {len(tr)}, woda {water.mean()*100:.0f}%")
    return {'name': name, 'title': cfg['title'], 'motorShare': cfg.get('motorShare', 0.15), 'extent': E, 'grid': [gw, gh], 'hmin': lo, 'hmax': hi, 'tiles': TILES, 'trees': []}

def main():
    cfgs = json.load(open(os.path.join(os.path.dirname(__file__), 'areas.json')))
    only = [a for a in sys.argv[1:] if not a.startswith('--')]
    osm = json.load(gzip.open(os.path.join(RAW, 'osm.json.gz'), 'rt', encoding='utf-8'))
    meta_f = os.path.join(OUT, 'world.json'); meta = json.load(open(meta_f))
    areas = {a['name']: a for a in meta.get('areas', [])}
    for c in cfgs:
        if only and c['name'] not in only: continue
        areas[c['name']] = build(c, osm)
    meta['areas'] = [areas[c['name']] for c in cfgs if c['name'] in areas]
    json.dump(meta, open(meta_f, 'w'), separators=(',', ':'))

if __name__ == '__main__': main()
