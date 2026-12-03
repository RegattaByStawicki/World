# Mapa 3D (NMPT) — jak przebudować


1. `python3 scripts/fetch3d.py dsm 4` i `python3 scripts/fetch3d.py orto 6` (pobiera do `.cache/dsm`, `.cache/orto3d`; ~1 h; wznawialne).
   NMPT: WCS `PZGIK/NMPT/GRID1/WCS/DigitalSurfaceModel`, `DSM_PL-EVRF2007-NH`, `FORMAT=image/x-aaigrid` (TIFF jest 8-bitowy — bezużyteczny),
   `SUBSET=x(E)…&SUBSET=y(N)…` w EPSG:2180, `SCALEFACTOR=0.5` → 1 m. Poziom wody Dąbia/Odry w NMPT ≈ +0,25 m (y gry = NMPT − 0,25).
2. `python3 scripts/prep3d.py` (~2 min): kafelki 256 m (257² wysokości int16 cm + klasy + drzewa, zlib) i LOD do L4; `t3d/bridges.json`, `index.json` (kotwice: dźwigi, AM).
   Z argumentami `i_j …` przetwarza tylko wybrane kafelki — **nadpisuje wtedy index.json** (tylko do testów; na koniec pełny przebieg).
3. Zasady danych: woda z OSM (tylko akweny > 4 ha) + NMPT; niezielone obiekty nad wodą usuwane (statki, pomosty, mosty — są modele);
   ściany budynków prostowane wzdłuż obrysów OSM; korony drzew (zielone albo „chropowate”) → modele drzew w L0–L2, bryły wygładzone w L3–L4;
   dźwigi/suwnice wygładzane (ażur w NMPT daje ściany); pod estakadami teren ścinany do gruntu.
4. W obszarze 3D gra pomija: stary teren, budynki OSM (city/osmPort), drzewa z ortofoto, ręczne bryły (`SUPPRESS` w building.ts), zbiorniki/silosy z OSM.
   Zostają: pomosty, jachty, statki, dźwigi, mosty ręczne, trzciny, piny. Bez `t3d/index.json` gra działa po staremu.
5. Repo: ~280 MB danych t3d — wysyłaj partiami (`git push` po ≤ 70 MB), zmiany w danych rób rzadko (historia rośnie).
6. Testy w headless Chrome są wolne (1–3 kl./s): kafelki L0 doczytują się ~1–2 min; czekaj 90–150 s przed zrzutem.

