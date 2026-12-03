"""Modele 3D budynków GUGiK LoD1 (CityGML, BDOT10k + ALS) -> obrysy i wysokości w układzie gry.
Wejście: .cache/lod1/*.gml (paczka powiatu 3262 z geoportal.gov.pl). Wyjście: .cache/lod1.json
[{ring:[[x,z],...], g: grunt (y gry), top: wysokość dachu (y gry), id}]"""
import glob, json, re, sys, math
import xml.etree.ElementTree as ET
from pyproj import Transformer
sys.path.insert(0, 'scripts')
LAT0, LON0 = 53.3965, 14.63525
MLAT = 111132.954 - 559.822 * math.cos(2 * math.radians(LAT0)) + 1.175 * math.cos(4 * math.radians(LAT0))
MLON = 111412.84 * math.cos(math.radians(LAT0)) - 93.5 * math.cos(3 * math.radians(LAT0))
try:
    from prep_showcase import LAT0, LON0, MLAT, MLON  # te same stałe co gra
except Exception:
    pass
WL = 0.25  # poziom wody w EVRF ~ +0.25 m (KRON86 ~ EVRF - 0.15 m, pomijalne przy LoD1)
tr = Transformer.from_crs(2180, 4326, always_xy=True)
NS = {'gml': 'http://www.opengis.net/gml', 'bldg': 'http://www.opengis.net/citygml/building/2.0', 'gen': 'http://www.opengis.net/citygml/generics/2.0'}
out = []
for f in sorted(glob.glob('.cache/lod1/*.gml')):
    root = ET.parse(f).getroot()
    for b in root.iter('{%s}Building' % NS['bldg']):
        polys = []
        for pl in b.iter('{%s}posList' % NS['gml']):
            v = list(map(float, pl.text.split()))
            polys.append([(v[i], v[i + 1], v[i + 2]) for i in range(0, len(v), 3)])
        if not polys: continue
        zs = [p[2] for P in polys for p in P]
        zmin, zmax = min(zs), max(zs)
        # podstawa = poziomy wielokąt na najniższej wysokości o największej liczbie wierzchołków
        base = max((P for P in polys if max(abs(p[2] - zmin) for p in P) < 0.01), key=len, default=None)
        if base is None: continue
        ring = []
        for X, Y, _ in base[:-1]:
            lon, lat = tr.transform(X, Y)  # posList: easting, northing
            ring.append([round((lon - LON0) * MLON, 2), round(-(lat - LAT0) * MLAT, 2)])
        out.append({'ring': ring, 'g': round(zmin - WL, 2), 'top': round(zmax - WL, 2), 'id': b.get('{%s}id' % NS['gml'])})
json.dump(out, open('.cache/lod1.json', 'w'))
xs = [p[0] for o in out for p in o['ring']]; zs_ = [p[1] for o in out for p in o['ring']]
print(len(out), 'budynków; x', min(xs), max(xs), 'z', min(zs_), max(zs_))
