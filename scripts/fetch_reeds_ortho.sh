#!/bin/bash
# Ortofoto GUGiK (~2 m/px) całego obszaru jeziora do .cache/reeds_ortho/ — wejście dla scripts/prep_reeds.py.
# 4×4 kafelki 2000×1950 px. Białe plamy (brak pokrycia HighResolution) uzupełniane z StandardResolution.
set -e
cd "$(dirname "$0")/.."
mkdir -p .cache/reeds_ortho && cd .cache/reeds_ortho
S=53.37; N=53.51; W=14.56; E=14.80
WMS=https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS
get() { # $1 usługa, $2 plik, $3 bbox
  for try in 1 2 3 4 5; do
    curl -s --max-time 180 -o "$2" "$WMS/$1?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&CRS=EPSG:4326&BBOX=$3&LAYERS=Raster&STYLES=&FORMAT=image/jpeg&WIDTH=2000&HEIGHT=1950" || true
    [ "$(stat -c%s "$2" 2>/dev/null || echo 0)" -gt 10000 ] && return 0; sleep 4
  done; return 1
}
for j in 0 1 2 3; do for i in 0 1 2 3; do
  f=t_${i}_${j}.jpg; [ -s "$f" ] && continue
  bbox=$(python3 -c "S,N,W,E=$S,$N,$W,$E;i,j=$i,$j;print(f'{N-(N-S)*(j+1)/4},{W+(E-W)*i/4},{N-(N-S)*j/4},{W+(E-W)*(i+1)/4}')")
  get HighResolution "$f" "$bbox"
  get StandardResolution "s_$f" "$bbox"
  python3 -c "
from PIL import Image; import numpy as np
a=np.asarray(Image.open('$f').convert('RGB')).copy(); b=np.asarray(Image.open('s_$f').convert('RGB'))
w=a.min(2)>250; a[w]=b[w]; Image.fromarray(a).save('$f',quality=92); print('$f', 'uzupełniono', round(w.mean()*100), '%')"
done; done
