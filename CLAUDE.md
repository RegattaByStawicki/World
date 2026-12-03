# CLAUDE.md — REGATTA · World

Odpowiadaj użytkownikowi (Adrian) **po polsku, krótko, małymi krokami**. Mechatronik i żeglarz ze Szczecina — zna te miejsca z wody, wierność rzeczywistości jest ważna.

## 1. Projekt
- Gra żeglarska: **Jezioro Dąbie, Odra, Szczecin w skali 1:1**. Vite + TypeScript + Three.js.
- Deploy: push na `main` → GitHub Actions „Build & deploy” → https://regattabystawicki.github.io/World/
- Priorytet: **komputer** (telefonu nie psuj, ale nie optymalizuj pod niego).
- Repo starej gry `RegattaByStawicki/regattabystawicki.github.io` — **nie ruszaj**.
- Podpisy „© OpenStreetMap contributors” i „źródło: GUGiK” zawsze widoczne.
- Zdjęć/klatek z Google Maps **nie wolno** dawać do repo ani gry (licencja) — tylko wzorować się (kolory, kształty).
- Police / Zalew Szczeciński — poza obszarem gry, nie rób bez zgody.

## 2. Sposób pracy
1. `git pull`. Położenie obiektów ustalaj z ortofoto GUGiK (§5), nie zgaduj.
2. Implementacja → `npx tsc --noEmit` i `npx vite build` bez błędów.
3. Zrzuty w headless Chrome (§6): z bliska i z daleka; obejrzyj, popraw, sprawdź konsolę.
4. Commit po polsku (co i dlaczego) → `git -c push.negotiate=true push origin HEAD:main` →
   `gh run list -R RegattaByStawicki/World -w deploy.yml --limit 1` (zielony).
5. Użytkownikowi: zrzuty + 2–4 zdania (co zrobione, gdzie sprawdzić: menu ⚓ Porty / `#hash`, czego się nie udało i dlaczego).

Jakość: powtarzalne obiekty przez `InstancedMesh` / `Batcher` (`src/objects/batch.ts`); nowe widoki do `FIXED` w `src/ports.ts` (id ASCII, nigdy `port`).

## 3. Oszczędzanie tokenów (limit użytkownika) — bez obniżania jakości
- **Szukaj, potem czytaj**: `grep -n` / `sed -n a,bp` tylko potrzebnego fragmentu. Nie czytaj całych dużych plików (`block.ts`, `prep_block.py`, `main.ts`).
- Nigdy nie wypisuj: `node_modules`, `dist`, `.git`, `public/data/**` (binarne/JSON-y), `.cache`, lockfile, pełne logi.
- Wynik polecenia zawsze przycinaj (`| tail -5`, `| grep`, `| head`). Duże dane (meta.json, OSM, GML) analizuj skryptem i drukuj tylko liczby/kilka wierszy.
- Zrzuty: łącz w **jedną planszę** (PIL) i zmniejszaj (~960 px szer.) przed obejrzeniem. Do diagnozy wystarczy mały kadr.
- Nie powtarzaj przebudów danych bez potrzeby (`prep_block.py` ~5–10 min).
- Jedno zadanie = jeden czat. Wiedzę trwałą zapisuj tu albo w `docs/`, nie licz na historię rozmowy.

## 4. Układ świata
- Metry. **x = wschód, z = południe (północ = −z)**, y = góra. Origin = Centrum Żeglarskie 53.3965 N, 14.63525 E
  (`toLocal`/`toLatLon` w `src/core/geo.ts`; te same stałe w `scripts/prep_showcase.py`).
- Woda = 0; `heightAt < −0.6` ⇒ woda. Nabrzeża ~0.9 m, pomosty pływające 0.45, stałe 0.95. NMPT/NMT: y gry = wartość − 0,25.

## 5. Mapa kodu
| Plik | Co robi |
|---|---|
| `src/main.ts` | start, kamera, światło, pętla, bloki; `window.__world = {camera, controls, scene}`, `window.__blocks`, `window.__pipeline` |
| `src/ports.ts` | widoki menu „Porty” (FIXED) + porty z OSM; `#<id>` ustawia widok |
| `src/world/block.ts` | **kwadraty** (§7): grunt ze zdjęcia, budynki z dachami z atlasu, drzewa, łodzie na kozłach, auta, `KNOWN` (ręczne poprawki budynków), `SIGNS` |
| `src/world/terrain3d.ts`, `bridges3d.ts` | mapa 3D z NMPT poza blokami (kafelki L0–L4, `holes` pod bloki), mosty/estakady |
| `src/render/pipeline.ts`, `style.ts` | HDR, GTAO, SSR wody, grading, SMAA (G = tryb prosty, `?lite`); niebo i chmury |
| `src/world/water.ts`, `reeds.ts`, `trees.ts`, `structures.ts`, `pins.ts` | woda, trzciny, drzewa, dźwigi/zbiorniki z OSM, piny |
| `src/scenes/` | ręczne sceny: `centrum.ts`, `landmarks.ts` (YKP, LOK), `waly.ts`, `walyDetail.ts`, `nem.ts`, `hero.ts`, `osmPort.ts` |
| `src/objects/` | jachty, flota, pomosty, budynki, statki (`ships.json`: a = rufa, b = dziób), dźwigi (`cranes.ts`) |
| `src/sail/` | żeglowanie (fizyka, HUD), kolizje, spacer (`walker.ts`) |
| `scripts/prep_block.py`, `blocks.json` | fabryka kwadratów (§7) |
| `scripts/fetch3d.py`, `prep3d.py`, `region3d.py` | NMPT/NMT/ortofoto do `.cache`, kafelki t3d → `docs/mapa3d-nmpt.md` |
| `scripts/prep_osm.py`, `prep_city.py`, `prep_area.py` (+`areas.json`), `prep_lod1.py` | OSM: jezioro, miasto, obszary portów; GUGiK LoD1 |

Obszary w `scripts/areas.json` nie mogą na siebie nachodzić (psują `heightAt`).

## 6. Dane
- **Ortofoto GUGiK** (działa z sandboxa): `https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/HighResolution`
  (`VERSION=1.3.0&CRS=EPSG:4326&BBOX=latMin,lonMin,latMax,lonMax&LAYERS=Raster`, max 2048 px; biały obraz/502 → ponów). Rozmyta Gryfia = cenzura GUGiK.
- **NMT/NMPT** przez WCS GUGiK (szczegóły: `docs/mapa3d-nmpt.md`). NMPT nie zawiera aut ani łodzi na placach (inny termin nalotu).
- **OSM**: Overpass nie działa z sandboxa → `gh workflow run osm-data.yml` (gałąź `osm-data`, bywa 1–2 h), potem
  `git fetch --depth 1 origin osm-data:refs/remotes/origin/osm-data && git show origin/osm-data:osm.json.gz > .cache/osm.json.gz`.
- **GUGiK LoD1** (Szczecin 3262; LoD2 dla zachodniopomorskiego nie ma): serwer zablokowany z sandboxa — paczkę daje użytkownik;
  `Modele_3D/*.gml` → `.cache/lod1/`, `python3 scripts/prep_lod1.py` → `.cache/lod1.json`. Stare (BDOT10k ~2016) — tylko kontrola/zapas obrysów.
- Python: `pip install --break-system-packages numpy scipy pillow pyproj shapely`.

## 7. Kwadraty (aktualna praca)
Mapa: kwadraty 1×1 km, kolumny A–L, wiersze 1–14 (102 z lądem). Blok 1 = F13+G13+F14+G14 „dabie-centrum” (x, z −1024…1024).
- Dane: `python3 scripts/fetch3d.py bloknmt|blokdsm|blokorto 4` → `python3 scripts/prep_block.py <blok> [--photo-only]`
  → `public/data/blocks/<blok>/` (ground.bin, mat.png, tint.jpg, hi/ lo/ zdjęcia gruntu 128 m, roofs.jpg atlas dachów, meta.json).
- `meta.json`: budynki (obrys, typ dachu, `atl` w atlasie), drogi, nabrzeża, drzewa, `boats`, `cars` (wykryte z ortofoto).
- Poprawki ręczne konkretnych budynków: `KNOWN` w `block.ts` (kolor ścian, typ dachu, `roofC` wyłącza zdjęcie dachu).
- Tekstury z danych ładuj z `flipY = false` (obrazy mają północ u góry) — inaczej zdjęcie gruntu jest odbite N–S.
- **CEL (użytkownik 3.12.2026): realistycznie ma wyglądać tylko to, co widać Z WODY — pas ok. 300 m od brzegu.**
  Kamera testowa: z wody, ~2–4 m nad lustrem. Priorytet: linia brzegowa, nabrzeża, pomosty, trzciny, łodzie, elewacje od strony wody,
  sylwetki budynków i drzew. Dachy i wszystko dalej niż ~300 m od brzegu: wystarczy uproszczone (nie trać tam czasu ani tokenów).
  Elewacje wg zrzutów Street View / z wody od użytkownika.

## 8. Testy wizualne (headless Chrome)
```bash
npx vite build
mkdir -p /tmp/srv && ln -sfn "$PWD/dist" /tmp/srv/World && (cd /tmp/srv && nohup python3 -m http.server 4173 >/dev/null 2>&1 &)
```
Playwright: `/opt/npm-tools/node_modules/playwright/index.mjs`, Chrome `/usr/bin/google-chrome`,
flagi `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`; `screenshot({timeout: 240000})`.
URL `http://localhost:4173/World/?lite#<id>`; kamera: `__world.controls.target.set(...)`, `__world.camera.position.set(...)`, `controls.update()`;
przed zrzutem `__pipeline.enabled = true`. Kafelki/zdjęcia doczytują się 60–120 s. Serwer potrafi paść po przerwie — uruchom ponownie.

## 9. Pułapki
- GLSL tylko ASCII; `patch` to słowo zastrzeżone; `vColor` bywa vec4 → `vColor.xyz`; każdy `varying` ustaw w vertex shaderze.
- JSON z numpy: rzutuj na `float()`/`int()` (inaczej plik urwany).
- `building:levels = 0` w OSM → `Math.max(1, …)`. Duże statki na ortofoto wyglądają jak ląd → po zmianie `ships.json` `prep_area.py`.
- Odczyt współrzędnych z ortofoto: rysuj siatkę 25–50 m i licz z pikseli (podpis przy linii myli o 50–80 m).

## 10. Dokumenty na żądanie
- `docs/mapa3d-nmpt.md` — przebudowa mapy 3D z NMPT. `docs/zadania-wykonane.md` — specyfikacja zadań 1–5 (trzciny, dźwigi, Wały, statki, żeglowanie).
- `docs/centrum-gta.md` — **aktualny plan**: Centrum Żeglarskie od nowa w stylu GTA IV (kroki 1–5).
- `docs/wyglad-z-filmu.md` — opis wyglądu miejsc z filmu użytkownika (Centrum, Struga, port, Wały, stocznia, Małe Dąbie, Lubczyna).

## 11. Commity
Opis po polsku; na końcu stopka `Co-Authored-By:` (dokładny tekst podaje system w sesji).
