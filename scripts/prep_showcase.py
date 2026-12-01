#!/usr/bin/env python3
"""Przygotowanie danych sceny-wizytówki (Centrum Żeglarskie) i otoczenia z ortofotomapy GUGiK.
Wejście: ortofoto (WMS GUGiK HighResolution, EPSG:4326). Wyjście: public/data/*.
Uruchamiane lokalnie lub w GitHub Actions (python3 scripts/prep_showcase.py --fetch)."""
import json, math, sys, os, io, urllib.request
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data')
RAW = os.path.join(os.path.dirname(__file__), '..', '.cache')
os.makedirs(OUT, exist_ok=True); os.makedirs(RAW, exist_ok=True)

LAT0, LON0 = 53.3965, 14.63525          # origin świata = Centrum Żeglarskie
p = math.radians(LAT0)
MLAT = 111132.92 - 559.82*math.cos(2*p) + 1.175*math.cos(4*p)
MLON = 111412.84*math.cos(p) - 93.5*math.cos(3*p) + 0.118*math.cos(5*p)
def ext(lat0, lon0, lat1, lon1):
    return dict(x0=(lon0-LON0)*MLON, x1=(lon1-LON0)*MLON, z0=-(lat1-LAT0)*MLAT, z1=-(lat0-LAT0)*MLAT)

AREAS = {
  'cz':     dict(bbox=(53.3945, 14.6310, 53.3985, 14.6395), px=(2048, 1610)),
  'region': dict(bbox=(53.380, 14.585, 53.420, 14.652), px=(2048, 2048)),
}
WMS = ('https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/HighResolution?SERVICE=WMS&REQUEST=GetMap'
       '&LAYERS=Raster&STYLES=&FORMAT=image/jpeg&VERSION=1.3.0&CRS=EPSG:4326')

def fetch(name):
    a = AREAS[name]; f = os.path.join(RAW, f'{name}_ortho.jpg')
    if os.path.exists(f) and '--refetch' not in sys.argv: return f
    la0, lo0, la1, lo1 = a['bbox']
    url = f"{WMS}&WIDTH={a['px'][0]}&HEIGHT={a['px'][1]}&BBOX={la0},{lo0},{la1},{lo1}"
    for _ in range(4):
        data = urllib.request.urlopen(url, timeout=180).read()
        im = Image.open(io.BytesIO(data))
        if im.getextrema()[0][0] < 200: open(f, 'wb').write(data); return f
    raise SystemExit('ortho fetch failed: ' + name)

def water_auto(a, k, minwater, minhole):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; lum = a.mean(2)
    m = nd.uniform_filter(lum, k); s = np.sqrt(np.maximum(nd.uniform_filter(lum*lum, k) - m*m, 0))
    w = (lum < 110) & (b >= g-8) & (b >= r) & (s < 4.0)
    w = nd.binary_opening(w, iterations=2)
    lab, n = nd.label(w); sz = nd.sum(w, lab, range(1, n+1))
    keep = np.zeros(n+1, bool); keep[1:] = sz > minwater; w = keep[lab]
    w = nd.binary_closing(w, iterations=3)
    land = ~w; lab, n = nd.label(land); sz = nd.sum(land, lab, range(1, n+1))
    small = np.zeros(n+1, bool); small[1:] = sz < minhole
    return w | small[lab]

# Ręcznie odrysowana linia nabrzeża (metry lokalne, x=wschód, z=południe) — ląd na południe od linii
SHORE = [(-290,-230),(-132,-230),(-128,-112),(-125,-108),(-100,-92),(-80,-80),(-60,-69),
         (-40,-57),(-20,-43),(0,-35),(20,-31),(30,-30),(55,-28),(64,-26),(100,-24),(118,-26),(200,-33),(290,-40)]

def heights_from_mask(w, land_h=0.9, water_h=-2.5, edge_px=1):
    d_land = nd.distance_transform_edt(~w); d_water = nd.distance_transform_edt(w)
    h = np.where(w, water_h, land_h).astype(np.float32)
    # krótkie przejście, żeby brzeg nie był schodkiem
    t = np.clip(d_water / max(edge_px, 1), 0, 1)
    h = np.where(w, land_h + (water_h - land_h) * t, h)
    return h

def main():
    meta = {'origin': [LAT0, LON0], 'mlat': MLAT, 'mlon': MLON, 'attribution': 'Ortofotomapa: źródło GUGiK (geoportal.gov.pl)'}
    # --- CZ (wizytówka) ---
    f = fetch('cz'); im = Image.open(f).convert('RGB'); a = np.asarray(im).astype(np.float32)
    E = ext(*AREAS['cz']['bbox']); H, W = a.shape[:2]
    auto = water_auto(a, 9, 20000, 8000)
    # rasteryzacja linii brzegu -> polygon lądu
    def topx(x, z): return ((x-E['x0'])/(E['x1']-E['x0'])*W, (z-E['z0'])/(E['z1']-E['z0'])*H)
    poly = [topx(*q) for q in SHORE] + [topx(290, 400), topx(-290, 400)]
    lm = Image.new('L', (W, H), 0); ImageDraw.Draw(lm).polygon(poly, fill=255)
    land = np.asarray(lm) > 0
    dist_to_shore = nd.distance_transform_edt(land)
    # zachód (sąsiednia marina) z automatu + domknięcie, żeby pomosty/łodzie nie były lądem
    R = 48
    D = nd.distance_transform_edt(~auto) <= R; closed = (nd.distance_transform_edt(D) > R) | auto
    lab, n = nd.label(~closed); sz = nd.sum(~closed, lab, range(1, n+1)); keep = np.zeros(n+1, bool); keep[1:] = sz > 200000
    closed = ~keep[lab]
    xs = E['x0'] + (np.arange(W)+.5)/W*(E['x1']-E['x0'])
    west = np.broadcast_to(xs[None, :] < -127, (H, W))
    w = (~land) | (auto & (dist_to_shore > 110)) | (closed & west)
    # siatka 1 m
    gw, gh = int(round(E['x1']-E['x0'])), int(round(E['z1']-E['z0']))
    wm = np.asarray(Image.fromarray((w*255).astype(np.uint8)).resize((gw, gh), Image.BILINEAR)) > 127
    h = heights_from_mask(wm, 0.9, -2.5, 1)
    save_height('cz', h, E, meta)
    im.save(os.path.join(OUT, 'cz_ortho.jpg'), quality=82)
    # drzewa z ortofoto (szczyty koron)
    meta['cz']['trees'] = trees(a, w, E, 30, 3000)
    # --- region ---
    f = fetch('region'); im2 = Image.open(f).convert('RGB'); a2 = np.asarray(im2).astype(np.float32)
    E2 = ext(*AREAS['region']['bbox'])
    w2 = water_auto(a2, 5, 3000, 150)
    gw2, gh2 = int((E2['x1']-E2['x0'])/8), int((E2['z1']-E2['z0'])/8)
    wm2 = np.asarray(Image.fromarray((w2*255).astype(np.uint8)).resize((gw2, gh2), Image.BILINEAR)) > 127
    h2 = heights_from_mask(wm2, 1.0, -3.0, 1)
    save_height('region', h2, E2, meta)
    im2.save(os.path.join(OUT, 'region_ortho.jpg'), quality=80)
    meta['region']['trees'] = trees(a2, w2, E2, 4, 9000)
    json.dump(meta, open(os.path.join(OUT, 'world.json'), 'w'), separators=(',', ':'))
    print('ok', {k: (v['grid'] if isinstance(v, dict) and 'grid' in v else '') for k, v in meta.items()})

def save_height(name, h, E, meta):
    lo, hi = -4.0, 4.0
    q = np.clip((h - lo) / (hi - lo) * 255, 0, 255).astype(np.uint8)
    Image.fromarray(q).save(os.path.join(OUT, f'{name}_height.png'), optimize=True)
    meta[name] = {'extent': E, 'grid': [h.shape[1], h.shape[0]], 'hmin': lo, 'hmax': hi}

def trees(a, w, E, mind, maxn, seed=1):
    H, W = a.shape[:2]; sx = (E['x1']-E['x0'])/W; sz = (E['z1']-E['z0'])/H
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; lum = a.mean(2)
    m = nd.uniform_filter(lum, 9); s = np.sqrt(np.maximum(nd.uniform_filter(lum*lum, 9) - m*m, 0))
    veg = ((g >= r-2) & (lum < 135) & (s > 7) & ~w).astype(np.float32)
    veg = nd.gaussian_filter(veg, mind/4); mx = nd.maximum_filter(veg, size=mind)
    ys, xs = np.nonzero((veg == mx) & (veg > 0.55))
    idx = np.random.default_rng(seed).permutation(len(xs))[:maxn]
    return [[round(E['x0']+(xs[k]+.5)*sx, 1), round(E['z0']+(ys[k]+.5)*sz, 1), round(float(veg[ys[k], xs[k]]), 2)] for k in idx]

if __name__ == '__main__': main()
