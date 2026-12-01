# REGATTA · World

Żeglarska gra w otwartym świecie: Małe i Duże Dąbie (Szczecin) w skali **1:1**.
Vite + TypeScript + Three.js, build w GitHub Actions → GitHub Pages: https://regattabystawicki.github.io/World/

Stara gra REGATTA zostaje osobno w `RegattaByStawicki/regattabystawicki.github.io`.

## Uruchomienie

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/ (base /World/)
```

Start w konkretnym porcie: `…/World/#cz` (lub `#port=cz`) (`cz`, `cz-plac`, `azs`, `dabie`).

## Układ świata

- metry, `x` = wschód, `z` = południe, `y` = góra; origin = Centrum Żeglarskie (53.3965 N, 14.63525 E)
- lokalna płaszczyzna styczna (`src/core/geo.ts`, ta sama formuła w skryptach danych)
- woda = poziom 0, nabrzeża ~0.9 m, pomosty pływające 0.45 m, stałe 0.95 m

## Dane

| Źródło | Co | Jak | Status |
|---|---|---|---|
| GUGiK ortofotomapa (WMS HighResolution) | tekstura terenu, linia brzegu (maska wody), pozycje drzew | `scripts/prep_showcase.py` | ✅ działa |
| OpenStreetMap (Overpass) | woda, wyspy, pomosty, mariny, slipy, budynki, drogi, znaki nawigacyjne | workflow „Dane OSM -> gałąź osm-data” → `scripts/prep_osm.py` | ✅ brzeg, wyspy, pokrycie terenu całego Dąbia |
| GUGiK NMT (WCS) | rzeźba terenu | — | ⏳ do zrobienia w CI |
| GUGiK budynki 3D LoD2/LoD1 | bryły i dachy | — | ⏳ do zrobienia w CI (paczki z opendata.geoportal.gov.pl) |

Podpisy w grze: **© OpenStreetMap contributors**, **źródło: GUGiK**.

## Odświeżenie danych OSM

1. Actions → „Dane OSM -> gałąź osm-data” → Run workflow (zapisuje `osm.json.gz` na gałęzi `osm-data`)
2. `git fetch origin osm-data && git show origin/osm-data:osm.json.gz > .cache/osm.json.gz`
3. `python3 scripts/prep_osm.py` → `public/data/lake_*` + `world.json`

## Struktura

```
src/main.ts               pętla, kamera, światło, ekran ładowania, szybka podróż
src/core/                 loader z postępem, geografia, profil jakości (telefon/desktop)
src/world/                teren (heightmapa + ortofoto), woda (shader), drzewa (instancing)
src/objects/              pomosty (deski na palach / pływakach), jachty, budynki, ludzie, flagi
src/scenes/centrum.ts     wizytówka: Centrum Żeglarskie, odrysowane ręcznie
scripts/                  pobieranie i przygotowanie danych
public/data/              dane gotowe do gry
```
