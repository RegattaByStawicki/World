#!/usr/bin/env python3
"""Całe Dąbie z OSM: maska wody (linia brzegu + wyspy) -> heightmapa, oraz tekstura pokrycia terenu.
Wejście: .cache/osm.json.gz (gałąź osm-data) albo public/data/osm.json. Wyjście: public/data/lake_*.
Dane © OpenStreetMap contributors (ODbL)."""
import gzip, json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'public', 'data')
SRC = [os.path.join(ROOT, '.cache', 'osm.json.gz'), os.path.join(OUT, 'osm.json')]

LAT0, LON0 = 53.3965, 14.63525
p = math.radians(LAT0)
MLAT = 111132.92 - 559.82*math.cos(2*p) + 1.175*math.cos(4*p)
MLON = 111412.84*math.cos(p) - 93.5*math.cos(3*p) + 0.118*math.cos(5*p)

TEX_M = 8.0     # m/px tekstury pokrycia
H_M = 24.0      # m/px heightmapy (siatka dalekiego terenu)

LANDUSE = {   # kolor bazowy (sRGB)
    'forest': (63, 84, 46), 'wood': (60, 82, 44), 'scrub': (98, 112, 64), 'wetland': (108, 118, 78),
    'meadow': (128, 140, 86), 'grass': (122, 138, 84), 'allotments': (112, 126, 76), 'beach': (204, 190, 150),
    'residential': (150, 146, 136), 'industrial': (138, 134, 128),
}
ORDER = ['meadow', 'grass', 'allotments', 'scrub', 'wetland', 'residential', 'industrial', 'forest', 'wood', 'beach']
BASE = (116, 128, 80)
ROAD_W = {'motorway': 22, 'trunk': 18, 'primary': 14, 'secondary': 11, 'tertiary': 9, 'unclassified': 6, 'residential': 6,
          'service': 4, 'track': 3, 'path': 1.6, 'footway': 1.6, 'cycleway': 2}

def load():
    for f in SRC:
        if os.path.exists(f):
            op = gzip.open if f.endswith('.gz') else open
            with op(f, 'rt', encoding='utf-8') as fh: return json.load(fh)
    sys.exit('Brak osm.json — uruchom workflow "Dane OSM -> gałąź osm-data"')

def main():
    osm = load()
    S, W, N, E = osm['bbox']
    ext = dict(x0=(W-LON0)*MLON, x1=(E-LON0)*MLON, z0=-(N-LAT0)*MLAT, z1=-(S-LAT0)*MLAT)
    tw, th = int((ext['x1']-ext['x0'])/TEX_M), int((ext['z1']-ext['z0'])/TEX_M)
    px = lambda pt: ((pt[0]-ext['x0'])/TEX_M, (pt[1]-ext['z0'])/TEX_M)

    # --- woda ---
    wm = Image.new('L', (tw, th), 0); dw = ImageDraw.Draw(wm)
    def fill(poly, val):
        if len(poly['outer']) > 2: dw.polygon([px(q) for q in poly['outer']], fill=val)
        for inn in poly.get('inner', []):
            if len(inn) > 2: dw.polygon([px(q) for q in inn], fill=255 - val)
    for pg in sorted(osm['water'], key=lambda g: -area(g['outer'])): fill(pg, 255)
    for pg in osm['islands']: dw.polygon([px(q) for q in pg['outer']], fill=0) if len(pg['outer']) > 2 else None
    # pomosty-obszary to nie ląd (zostają wodą); falochrony tak
    for pr in osm['piers']:
        if pr.get('kind') == 'breakwater' and pr.get('area'): dw.polygon([px(q) for q in pr['pts']], fill=0)
    water = np.asarray(wm) > 127

    # --- pokrycie terenu ---
    tex = Image.new('RGB', (tw, th), BASE); dt = ImageDraw.Draw(tex)
    by = {k: [] for k in ORDER}
    for lu in osm['landuse']:
        if lu['kind'] in by: by[lu['kind']].append(lu)
    for k in ORDER:
        for lu in sorted(by[k], key=lambda g: -area(g['outer'])):
            if len(lu['outer']) > 2: dt.polygon([px(q) for q in lu['outer']], fill=LANDUSE[k])
            for inn in lu.get('inner', []):
                if len(inn) > 2: dt.polygon([px(q) for q in inn], fill=BASE)
    for r in osm['roads']:
        w = ROAD_W.get(r['kind'], 0)
        if w and len(r['pts']) > 1: dt.line([px(q) for q in r['pts']], fill=(120, 116, 106) if w > 3 else (150, 138, 112), width=max(1, round(w / TEX_M)))
    for r in osm['rail']:
        if len(r['pts']) > 1: dt.line([px(q) for q in r['pts']], fill=(96, 88, 80), width=1)
    for b in osm['buildings']:
        if len(b['outer']) > 2: dt.polygon([px(q) for q in b['outer']], fill=(168, 150, 140))
    # szum (żeby nie wyglądało jak płaska mapa)
    a = np.asarray(tex).astype(np.float32)
    rng = np.random.default_rng(7)
    n = nd.gaussian_filter(rng.standard_normal((th, tw)), 1.0) * 14 + nd.gaussian_filter(rng.standard_normal((th, tw)), 8) * 60
    a = a * (1 + n[..., None] / 255)
    # pas brzegowy: trzciny/piasek przy wodzie
    d = nd.distance_transform_edt(~water) * TEX_M
    reed = np.clip(1 - d / 20, 0, 1)[..., None] * (~water)[..., None]
    a = a * (1 - reed * 0.45) + np.array([142, 140, 90]) * reed * 0.45
    a[water] = (40, 62, 66)   # dno pod wodą (niewidoczne)
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'lake_land.jpg'), quality=80)

    # --- heightmapa ---
    gw, gh = int((ext['x1']-ext['x0'])/H_M), int((ext['z1']-ext['z0'])/H_M)
    wsmall = np.asarray(Image.fromarray((water*255).astype(np.uint8)).resize((gw, gh), Image.BILINEAR)).astype(np.float32) / 255
    h = 1.0 + (-3.0 - 1.0) * np.clip((wsmall - 0.35) / 0.3, 0, 1)
    lo, hi = -4.0, 4.0
    Image.fromarray(np.clip((h - lo) / (hi - lo) * 255, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'lake_height.png'), optimize=True)

    # --- mosty nad wodą (drogi i tory z bridge=yes) ---
    BW = {'motorway': 13, 'trunk': 12, 'primary': 12, 'secondary': 10, 'tertiary': 8, 'unclassified': 7, 'residential': 7, 'service': 5,
          'footway': 3, 'cycleway': 3.5, 'path': 2.5, 'pedestrian': 4, 'track': 4}
    BH = {'motorway': 11, 'trunk': 10, 'primary': 7, 'secondary': 6.5, 'tertiary': 6}
    bridges = []
    def wet_frac(pts):
        n = w = 0
        for i in range(len(pts) - 1):
            for k in range(6):
                x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k / 6; z = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k / 6
                c, r = int((x - ext['x0']) / TEX_M), int((z - ext['z0']) / TEX_M); n += 1
                if 0 <= c < tw and 0 <= r < th and water[r, c]: w += 1
        return w / max(n, 1)
    for r in osm['roads']:
        if r.get('bridge') and len(r['pts']) > 1 and r['kind'] in BW and wet_frac(r['pts']) > 0.2:
            bridges.append({'pts': r['pts'], 'kind': r['kind'], 'width': r.get('width') or BW[r['kind']], 'deck': BH.get(r['kind'], 4.0), 'name': r.get('name')})
    for r in osm['rail']:
        if r.get('bridge') and len(r['pts']) > 1 and wet_frac(r['pts']) > 0.2:
            bridges.append({'pts': r['pts'], 'kind': 'rail', 'width': 6, 'deck': 6.5})
    json.dump(bridges, open(os.path.join(OUT, 'bridges.json'), 'w'), separators=(',', ':'))
    print('mosty nad wodą:', len(bridges), sorted({b.get('name') or b['kind'] for b in bridges})[:20])

    meta_f = os.path.join(OUT, 'world.json'); meta = json.load(open(meta_f))
    # --- poprawka heightmapy okolicy (ortofoto 8 m): baseny marin z OSM to woda ---
    R = meta['region']; re = R['extent']; rw, rh = R['grid']
    rf = os.path.join(OUT, 'region_height.png')
    orig = os.path.join(ROOT, '.cache', 'region_height_auto.png')
    if not os.path.exists(orig): Image.open(rf).save(orig)
    rq = np.asarray(Image.open(orig)).astype(np.float32)
    rhgt = R['hmin'] + rq / 255 * (R['hmax'] - R['hmin'])
    xs = re['x0'] + np.arange(rw) / (rw - 1) * (re['x1'] - re['x0'])
    zs = re['z0'] + np.arange(rh) / (rh - 1) * (re['z1'] - re['z0'])
    ix = np.clip(((xs - ext['x0']) / TEX_M).astype(int), 0, tw - 1); iz = np.clip(((zs - ext['z0']) / TEX_M).astype(int), 0, th - 1)
    osm_w = water[np.ix_(iz, ix)]
    osm_land = ~nd.binary_dilation(water, iterations=1)[np.ix_(iz, ix)]
    rhgt = np.where(osm_w, np.minimum(rhgt, -3.0), rhgt)            # OSM: woda -> woda
    rhgt = np.where(osm_land & (rhgt < 0), 1.0, rhgt)               # OSM: pewny ląd -> ląd (np. łąki źle uznane za wodę)
    Image.fromarray(np.clip((rhgt - R['hmin']) / (R['hmax'] - R['hmin']) * 255, 0, 255).astype(np.uint8)).save(rf, optimize=True)
    meta['lake'] = {'extent': ext, 'grid': [gw, gh], 'hmin': lo, 'hmax': hi, 'trees': []}
    # mariny: kierunek do otwartej wody (kamera przy szybkiej podróży staje nad wodą i patrzy na port)
    open_water = nd.binary_erosion(water, iterations=4)
    marinas = []
    for m in osm['marinas']:
        if not m.get('name'): continue
        cx, cz = px(m['at'])
        best, vec = None, (0.0, -1.0)
        for r in (12, 20, 30, 45, 65):
            hits = []
            for k in range(48):
                a = k / 48 * 2 * math.pi; x, z = int(cx + math.cos(a) * r), int(cz + math.sin(a) * r)
                if 0 <= x < tw and 0 <= z < th and open_water[z, x]: hits.append(a)
            if hits:
                sx, sz = sum(math.cos(a) for a in hits), sum(math.sin(a) for a in hits)
                n = math.hypot(sx, sz) or 1; vec = (sx / n, sz / n); best = r * TEX_M; break
        kind = 'zakatek' if m['name'].startswith('Zakątek wodny') else 'marina'
        marinas.append({'name': m['name'], 'at': m['at'], 'water': [round(vec[0], 3), round(vec[1], 3)], 'dist': best, 'kind': kind, 'operator': m.get('operator')})
    meta['marinas'] = marinas
    meta['osmAttribution'] = '© OpenStreetMap contributors'
    json.dump(meta, open(meta_f, 'w'), separators=(',', ':'))
    print('lake', tw, th, 'grid', gw, gh, 'water %.1f%%' % (water.mean() * 100), 'marinas', len(meta['marinas']))

def area(r):
    if len(r) < 3: return 0
    return abs(sum(r[i][0]*r[i-1][1] - r[i-1][0]*r[i][1] for i in range(len(r)))) / 2

if __name__ == '__main__': main()
