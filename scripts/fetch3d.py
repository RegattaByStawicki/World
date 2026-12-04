#!/usr/bin/env python3
"""Pobieranie danych do mapy 3D (do .cache/, nie do repo):
  - NMPT (numeryczny model pokrycia terenu, GUGiK WCS, EVRF2007) w blokach 1 km (EPSG:2180), siatka 1 m → .cache/dsm/E_N.npy
  - ortofoto GUGiK (WMS HighResolution, EPSG:4326) 0.25 m, bloki 2×2 kafelki (512 m) → .cache/orto3d/i_j.jpg
Uruchom: python3 scripts/fetch3d.py dsm|orto [równoległość]"""
import math, os, subprocess, sys, time, io
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from pyproj import Transformer
sys.path.insert(0, os.path.dirname(__file__))
from region3d import tiles, TILE, LAT0, LON0, MLAT, MLON

ROOT = os.path.join(os.path.dirname(__file__), '..')
DSM_DIR = os.path.join(ROOT, '.cache', 'dsm'); ORTO_DIR = os.path.join(ROOT, '.cache', 'orto3d')
WCS = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMPT/GRID1/WCS/DigitalSurfaceModel'
WMS = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/HighResolution'
WMS_STD = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution'
to92 = Transformer.from_crs(4326, 2180, always_xy=True)
toLL = lambda x, z: (LON0 + x / MLON, LAT0 - z / MLAT)


def curl(url, out, tmo=900):
    r = subprocess.run(['curl', '-s', '--max-time', str(tmo), '-o', out, '-w', '%{http_code}', url], capture_output=True, text=True)
    return r.stdout.strip()


def dsm_blocks():
    need = set()
    for i, j, land, _ in tiles():
        if not land: continue
        for x in (i * TILE - 4, (i + 1) * TILE + 4):
            for z in (j * TILE - 4, (j + 1) * TILE + 4):
                E, N = to92.transform(*toLL(x, z))
                need.add((int(E // 1000), int(N // 1000)))
    return sorted(need)


def fetch_dsm(b):
    E, N = b; out = os.path.join(DSM_DIR, f'{E}_{N}.npy')
    if os.path.exists(out): return 'jest'
    tmp = out + '.asc'
    url = (f'{WCS}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=DSM_PL-EVRF2007-NH&FORMAT=image/x-aaigrid'
           f'&SUBSET=x({E*1000},{E*1000+1000})&SUBSET=y({N*1000},{N*1000+1000})&SCALEFACTOR=0.5')
    for t in range(6):
        code = curl(url, tmp)
        try:
            txt = open(tmp, 'rb').read().decode('latin1')
            k = txt.index('cellsize'); body = txt[txt.index('\n', k) + 1:]
            nod = None
            if body.startswith('NODATA'):
                nod = float(body.split('\n', 1)[0].split()[1]); body = body.split('\n', 1)[1]
            end = body.find('--wcs'); body = body[:end] if end >= 0 else body
            a = np.array(body.split(), dtype=np.float32)
            n = int(round(a.size ** 0.5))
            if n * n != a.size or n not in (500, 1000): raise ValueError(f'rozmiar {a.size}')
            a = a.reshape(n, n)
            if n == 500: a = np.repeat(np.repeat(a, 2, 0), 2, 1)     # NMT 1 m → siatka 0.5 m (jak NMPT)     # wiersz 0 = północ
            if nod is not None: a[a == nod] = np.nan
            np.save(out, a.astype(np.float16) if False else a)
            os.remove(tmp); return 'ok'
        except Exception as e:
            time.sleep(5 + t * 10)
            err = f'{code} {e}'
    return 'BŁĄD ' + err


def orto_blocks():
    blk = set()
    for i, j, land, _ in tiles():
        if land: blk.add((i // 2 * 2, j // 2 * 2))
    return sorted(blk)


def fetch_orto(b):
    i, j = b; out = os.path.join(ORTO_DIR, f'{i}_{j}.jpg')
    if os.path.exists(out) and os.path.getsize(out) > 20000: return 'jest'
    x0, z0 = i * TILE, j * TILE; x1, z1 = x0 + 2 * TILE, z0 + 2 * TILE
    lon0, lat1 = toLL(x0, z0); lon1, lat0 = toLL(x1, z1)
    q = f'SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&CRS=EPSG:4326&BBOX={lat0},{lon0},{lat1},{lon1}&LAYERS=Raster&STYLES=&FORMAT=image/jpeg&WIDTH=2048&HEIGHT=2048'
    from PIL import Image
    for t in range(6):
        code = curl(f'{WMS}?{q}', out, 300)
        try:
            im = Image.open(out).convert('RGB'); a = np.asarray(im)
            white = a.min(2) > 250
            if white.mean() > 0.97 and t < 3: raise ValueError('biały')
            # białe plamy po brakach pokrycia są duże i jednolite (jasne dachy/auta to drobne piksele)
            from scipy import ndimage as nd
            white = nd.binary_opening(white, iterations=12)
            if white.mean() > 0.003:   # brak pokrycia HighResolution → uzupełnij StandardResolution
                tmp = out + '.std.jpg'; curl(f'{WMS_STD}?{q}', tmp, 300)
                try:
                    b2 = np.asarray(Image.open(tmp).convert('RGB')); a = a.copy(); a[white] = b2[white]
                    Image.fromarray(a).save(out, quality=93)
                finally:
                    if os.path.exists(tmp): os.remove(tmp)
            return 'ok'
        except Exception as e:
            err = f'{code} {e}'; time.sleep(4 + t * 6)
    return 'BŁĄD ' + err


# ---- strefa szczegółów (NMPT 0.5 m, ortofoto 0.125 m): Wały, Urząd Wojewódzki, Politechnika Morska, Trasa Zamkowa, North East Marina
DETAIL_L0 = [(i, j) for i in range(-20, -16) for j in range(-16, -11)]


# blok „kwadratów” (scripts/blocks.json): kafelki L0 z marginesem jednego kafelka
def block_l0():
    import json as _j
    out = set()
    for b in _j.load(open(os.path.join(ROOT, 'scripts', 'blocks.json'))):
        if os.environ.get('BLOCK') and b['name'] != os.environ['BLOCK']: continue
        i0, j0, i1, j1 = b['tiles']
        out |= {(i, j) for i in range(i0 - 1, i1 + 2) for j in range(j0 - 1, j1 + 2)}
    return sorted(out)


def dsm05_blocks(tiles=None):
    need = set()
    for i, j in (tiles or DETAIL_L0):
        for x in (i * TILE - 4, (i + 1) * TILE + 4):
            for z in (j * TILE - 4, (j + 1) * TILE + 4):
                E, N = to92.transform(*toLL(x, z))
                need.add((int(E // 500), int(N // 500)))
    return sorted(need)


NMT_WCS = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMT/GRID1/WCS/DigitalTerrainModel'


def fetch_nmt(b):
    return fetch_dsm05(b, 'nmt05', NMT_WCS, 'DTM_PL-EVRF2007-NH')


def fetch_dsm05(b, sub='dsm05', wcs=None, cov='DSM_PL-EVRF2007-NH'):
    E, N = b; d = os.path.join(ROOT, '.cache', sub); out = os.path.join(d, f'{E}_{N}.npy')
    os.makedirs(d, exist_ok=True)
    if os.path.exists(out): return 'jest'
    tmp = out + '.asc'
    url = (f'{wcs or WCS}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID={cov}&FORMAT=image/x-aaigrid'
           f'&SUBSET=x({E*500},{E*500+500})&SUBSET=y({N*500},{N*500+500})')
    err = ''
    for t in range(6):
        code = curl(url, tmp)
        try:
            txt = open(tmp, 'rb').read().decode('latin1')
            k = txt.index('cellsize'); body = txt[txt.index('\n', k) + 1:]
            nod = None
            if body.startswith('NODATA'):
                nod = float(body.split('\n', 1)[0].split()[1]); body = body.split('\n', 1)[1]
            end = body.find('--wcs'); body = body[:end] if end >= 0 else body
            a = np.array(body.split(), dtype=np.float32)
            n = int(round(a.size ** 0.5))
            if n * n != a.size or n not in (500, 1000): raise ValueError(f'rozmiar {a.size}')
            a = a.reshape(n, n)
            if n == 500: a = np.repeat(np.repeat(a, 2, 0), 2, 1)     # NMT 1 m → siatka 0.5 m (jak NMPT)
            if nod is not None: a[a == nod] = np.nan
            np.save(out, a); os.remove(tmp); return 'ok'
        except Exception as e:
            err = f'{code} {e}'; time.sleep(5 + t * 10)
    return 'BŁĄD ' + err


def fetch_orto_detail(b):
    i, j = b; d = os.path.join(ROOT, '.cache', 'orto_det'); out = os.path.join(d, f'{i}_{j}.jpg')
    if os.path.exists(out) and os.path.getsize(out) > 50000: return 'jest'
    x0, z0 = i * TILE, j * TILE; x1, z1 = x0 + TILE, z0 + TILE
    lon0, lat1 = toLL(x0, z0); lon1, lat0 = toLL(x1, z1)
    q = f'SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&CRS=EPSG:4326&BBOX={lat0},{lon0},{lat1},{lon1}&LAYERS=Raster&STYLES=&FORMAT=image/jpeg&WIDTH=2048&HEIGHT=2048'
    err = ''
    for t in range(6):
        code = curl(f'{WMS}?{q}', out, 300)
        try:
            from PIL import Image
            a = np.asarray(Image.open(out).convert('RGB'))
            if (a.min(2) > 250).mean() > 0.5: raise ValueError('biały')
            return 'ok'
        except Exception as e:
            err = f'{code} {e}'; time.sleep(4 + t * 6)
    return 'BŁĄD ' + err


if __name__ == '__main__':
    what = sys.argv[1]; par = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    os.makedirs(DSM_DIR, exist_ok=True); os.makedirs(ORTO_DIR, exist_ok=True)
    os.makedirs(os.path.join(ROOT, '.cache', 'dsm05'), exist_ok=True); os.makedirs(os.path.join(ROOT, '.cache', 'orto_det'), exist_ok=True)
    jobs, fn = {'dsm': (dsm_blocks(), fetch_dsm), 'orto': (orto_blocks(), fetch_orto),
                'dsm05': (dsm05_blocks(), fetch_dsm05), 'ortodet': (DETAIL_L0, fetch_orto_detail),
                'blokdsm': (dsm05_blocks(block_l0()), fetch_dsm05), 'bloknmt': (dsm05_blocks(block_l0()), fetch_nmt),
                'blokorto': (block_l0(), fetch_orto_detail)}[what]
    print(what, 'bloków:', len(jobs), flush=True)
    t0 = time.time(); done = 0
    with ThreadPoolExecutor(par) as ex:
        for b, r in zip(jobs, ex.map(fn, jobs)):
            done += 1
            print(f'{done}/{len(jobs)} {b} {r} {time.time() - t0:.0f}s', flush=True)
