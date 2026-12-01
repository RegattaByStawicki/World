#!/usr/bin/env python3
"""Miasto 3D: wszystkie budynki OSM w kafelkach 1 km (public/data/city/t_<i>_<j>.json) + struktury (dźwigi, silosy, zbiorniki).
Budynki leżące w obszarach szczegółowych (scripts/areas.json, wizytówka, zachód) dostają znacznik obszaru,
żeby gra mogła je ukryć, gdy obszar się wczyta (unika podwójnych budynków).
Dane © OpenStreetMap contributors (ODbL)."""
import gzip, json, math, os
ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'public', 'data', 'city'); os.makedirs(OUT, exist_ok=True)
TILE = 1000.0

TYPE = {'house': 1, 'detached': 1, 'semidetached_house': 1, 'terrace': 1, 'bungalow': 1, 'cabin': 1,
        'residential': 2, 'apartments': 2, 'dormitory': 2,
        'industrial': 3, 'warehouse': 3, 'manufacture': 3, 'hangar': 3, 'storage_tank': 3,
        'retail': 4, 'commercial': 4, 'office': 4, 'supermarket': 4,
        'garage': 5, 'garages': 5, 'shed': 5, 'service': 5, 'roof': 5, 'carport': 5, 'boathouse': 5, 'hut': 5,
        'church': 6, 'cathedral': 6, 'chapel': 6, 'university': 7, 'school': 7, 'public': 7, 'civic': 7, 'government': 7,
        'hospital': 7, 'college': 7, 'train_station': 7, 'transportation': 7}
DEF_H = {0: 7, 1: 7, 2: 15, 3: 9, 4: 10, 5: 3.2, 6: 18, 7: 14}

def area(p): return abs(sum(p[i][0]*p[i-1][1] - p[i-1][0]*p[i][1] for i in range(len(p)))) / 2

def main():
    osm = json.load(gzip.open(os.path.join(ROOT, '.cache', 'osm.json.gz'), 'rt', encoding='utf-8'))
    meta = json.load(open(os.path.join(ROOT, 'public', 'data', 'world.json')))
    zones = [('cz', meta['cz']['extent']), ('west', meta['west']['extent'])] + [(a['name'], a['extent']) for a in meta.get('areas', [])]
    tiles = {}
    n = 0
    for b in osm['buildings']:
        p = b['outer']
        if len(p) < 4: continue
        a = area(p)
        if a < 12: continue
        cx = sum(q[0] for q in p) / len(p); cz = sum(q[1] for q in p) / len(p)
        zone = next((z for z, e in zones if e['x0'] < cx < e['x1'] and e['z0'] < cz < e['z1']), None)
        if zone in ('cz', 'west'): continue                 # zawsze szczegółowe
        t = TYPE.get(b['type'], 0)
        lv = b.get('levels')
        h = b.get('height') or (lv * 3.0 + (0.5 if t != 5 else 0) if lv else DEF_H[t])
        if t == 0 and a > 1500 and not lv: h = 9; t = 3
        h = max(2.5, min(h, 120))
        pitched = 1 if (b.get('roof') in ('gabled', 'hipped', 'pyramidal') or (not b.get('roof') and t in (1, 0) and a < 260)) else 0
        if b.get('roof') == 'flat': pitched = 0
        key = (math.floor(cx / TILE), math.floor(cz / TILE))
        ring = p[:-1] if p[0] == p[-1] else p
        tiles.setdefault(key, []).append({'p': [[round(x - key[0] * TILE, 1), round(z - key[1] * TILE, 1)] for x, z in ring],
            'h': round(h, 1), 't': t, 'r': pitched, 'z': zone, 'c': b.get('colour'), 'rc': b.get('roofColour')})
        n += 1
    for f in os.listdir(OUT): os.remove(os.path.join(OUT, f))
    index = []
    for (i, j), bl in tiles.items():
        json.dump(bl, open(os.path.join(OUT, f't_{i}_{j}.json'), 'w'), separators=(',', ':'))
        index.append([i, j, len(bl)])
    st = [{'k': s['kind'], 'at': s['at'], 'o': s.get('outline'), 'h': s.get('height'), 'n': s.get('name')} for s in osm.get('structures', [])]
    meta['city'] = {'tile': TILE, 'tiles': index}
    json.dump(meta, open(os.path.join(ROOT, 'public', 'data', 'world.json'), 'w'), separators=(',', ':'))
    json.dump(st, open(os.path.join(ROOT, 'public', 'data', 'structures.json'), 'w'), separators=(',', ':'))
    print('miasto: budynków', n, 'kafelków', len(index), 'struktur', len(st))

if __name__ == '__main__': main()
