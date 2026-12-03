# CLAUDE.md — instrukcja dla sesji pracujących nad REGATTA · World

Przeczytaj CAŁY ten plik przed pierwszą zmianą. Odpowiadaj użytkownikowi (Adrian) **po polsku, krótko, małymi krokami**.
Użytkownik jest inżynierem mechatronikiem i żeglarzem ze Szczecina — zna te miejsca z wody, więc wierność rzeczywistości jest ważna.

## 1. Czym jest projekt

- Gra żeglarska w otwartym świecie: **Jezioro Dąbie, Odra i Szczecin w skali 1:1**.
- Vite + TypeScript + Three.js. Build i deploy: GitHub Actions („Build & deploy”) → **https://regattabystawicki.github.io/World/**
- **Priorytet: komputer** (decyzja użytkownika 2.12.2026 — telefon odpuszczony; nie psuj go celowo, ale nie optymalizuj pod niego).
- **Mapa 3D „piksel po pikselu”** (od 2.12.2026): obszar z czerwonej linii użytkownika (Dąbie, Odra Zachodnia od Inoujścia,
  port, Łasztownia, Wały, Przestrzenna, Małe Dąbie, wschodni brzeg z Lubczyną) to siatka z NMPT GUGiK 1 m + ortofoto 0,25 m — patrz §5a.
- Stara gra REGATTA jest w repo `RegattaByStawicki/regattabystawicki.github.io` — **nie ruszaj jej**.
- Podpisy źródeł zostają zawsze widoczne: „© OpenStreetMap contributors” i „źródło: GUGiK”.
- Zdjęć/klatek z Google Maps **nie wolno** umieszczać w repo ani w grze (licencja). Można się na nich wzorować (kolory, kształty, rozmieszczenie).

## 2. Sposób pracy (obowiązkowy)

Dla KAŻDEGO zadania:
1. Ustal dokładne położenie obiektów na ortofoto GUGiK (patrz §5) — nie zgaduj współrzędnych.
2. Zaimplementuj.
3. `npx tsc --noEmit` i `npx vite build` bez błędów.
4. Zrób zrzuty ekranu w headless Chrome (§6) — co najmniej widok z bliska i z daleka, plus jeden w rozmiarze telefonu (390×844).
   **Obejrzyj je** i popraw, zanim uznasz zadanie za gotowe. Sprawdź konsolę (błędy, NaN w geometrii).
5. Commit (opis po polsku, co i dlaczego) + `git push origin HEAD:main`, poczekaj na zielony „Build & deploy”
   (`gh run list -R RegattaByStawicki/World -w deploy.yml --limit 1`).
6. Wyślij użytkownikowi zrzuty i 2–4 zdania: co zrobione, co sprawdzić na stronie (który port w menu ⚓ Porty / hash),
   czego nie udało się zrobić i dlaczego. Nie przemilczaj ograniczeń.

Zasady jakości:
- Mało draw calli: powtarzalne obiekty przez `InstancedMesh` / klasę `Batcher` (`src/objects/batch.ts`).
- Na telefonie mniej obiektów i mniejsze tekstury: `QUALITY` w `src/core/geo.ts`.
- Nowe ręczne widoki dodawaj do `FIXED` w `src/ports.ts` (id bez polskich znaków; NIE używaj id `port`).
- Nie nadpisuj pracy innych: przed startem `git pull`, pracuj na `main` małymi commitami.

## 3. Układ świata

- Metry. **x = wschód, z = południe (północ = ujemne z)**, y = góra.
- Origin = Centrum Żeglarskie, 53.3965 N, 14.63525 E. Przeliczenia: `toLocal` / `toLatLon` w `src/core/geo.ts`
  (te same stałe: `scripts/prep_showcase.py` → `LAT0, LON0, MLAT, MLON`).
- Woda = poziom 0; `heightAt(x, z) < -0.6` ⇒ woda. Nabrzeża ~0.9 m. Pomosty pływające 0.45 m, stałe 0.95 m.

## 4. Mapa kodu

| Plik | Co robi |
|---|---|
| `src/main.ts` | start, ładowanie, kamera (OrbitControls), światło, pętla, szybka podróż; `window.__world = { camera, controls, scene }` do testów |
| `src/ports.ts` | widoki w menu „Porty” (FIXED) + porty z OSM; hash `#<id>` w adresie ustawia widok |
| `src/scenes/centrum.ts` | wizytówka: Centrum Żeglarskie (ręcznie) |
| `src/scenes/landmarks.ts` | ręczne obiekty przy ul. Przestrzennej (hala YKP z napisem, zimowisko LOK, niebieska hala, kopuła) |
| `src/scenes/osmPort.ts` | pomosty, jachty, budynki z OSM w obszarach portów |
| `src/world/areas.ts` | obszary szczegółowe (ostre ortofoto) wczytywane na żądanie; lista: `scripts/areas.json` |
| `src/world/city.ts` | wszystkie budynki OSM w kafelkach 1 km (`public/data/city/`, generuje `scripts/prep_city.py`) |
| `src/world/terrain.ts`, `water.ts`, `trees.ts`, `bridges.ts`, `structures.ts`, `pins.ts` | teren, woda (shader), drzewa, mosty, dźwigi/zbiorniki/silosy/kominy z OSM, znaczniki portów |
| `src/objects/yacht.ts`, `fleet.ts`, `pier.ts`, `building.ts`, `life.ts`, `ships.ts` | jachty i motorówki, rozstawianie łodzi, pomosty z desek, budynki, ludzie/flagi, statki |
| `src/world/reeds.ts` + `scripts/prep_reeds.py` (+ `fetch_reeds_ortho.sh`) | trzciny: kępy z ortofoto 2 m/px + OSM, kafelki 1 km w `public/data/reeds/` |
| `src/objects/cranes.ts` | dźwigi portalowe, żurawie stoczniowe, suwnice bramowe (napis), STS, koparki — lista `HARBOR_CRANES`/`GANTRIES` wg ortofoto; model używany też dla dźwigów z OSM |
| `src/scenes/waly.ts` | Wały Chrobrego (tarasy, fontanna, pawilony), dachy mansardowe gmachów (`WALY_OVERRIDES`), napis AKADEMIA MORSKA, Most Długi, mosty kolejowe |
| `src/sail/sailing.ts`, `src/sail/colliders.ts` | sterowanie jachtem (⛵ Płyń / Enter): fizyka, HUD, kamera; rejestr przeszkód (pomosty, jachty, statki) z tagami obszarów |
| `src/world/terrain3d.ts` | mapa 3D: drzewo czwórkowe kafelków L0–L4 doczytywanych wokół kamery, elewacje z oknami (shader), drzewa-modele z koron NMPT, `heightAt`/`covers` |
| `src/world/bridges3d.ts` | mosty i estakady w obszarze 3D (Trasa Zamkowa itd.) z profilem z NMPT, filary, bariery |
| `src/sail/walker.ts` | postać na lądzie (🚶 Spacer): WASD, Shift, Spacja, pomosty |
| `scripts/region3d.py`, `fetch3d.py`, `prep3d.py` | obszar 3D, pobieranie NMPT/ortofoto do `.cache`, budowa kafelków `public/data/t3d/` |
| `src/data/ships.json` | statki: `a` = rufa, `b` = dziób (metry lokalne). Czyta też `scripts/prep_area.py` (wycina wodę pod kadłubem) |
| `scripts/prep_showcase.py` | ortofoto + heightmapa wizytówki i okolicy |
| `scripts/prep_osm.py` | całe jezioro z OSM (brzeg, wyspy, pokrycie terenu), mariny, mosty |
| `scripts/prep_area.py` + `areas.json` + `manual_piers.json` | obszary portów (ortofoto 2×2 kafelki, woda, pomosty, budynki, drzewa, miejsca przy nabrzeżach) |
| `scripts/prep_city.py` | kafelki miasta + `structures.json` |
| `scripts/fetch_osm.mjs` | pobieranie OSM (tylko w GitHub Actions) |

Obszary w `scripts/areas.json` (nie mogą na siebie nachodzić): dabie, goclaw, stolczyn, lubczyna, northeast, regalica,
srodmiescie (Wały Chrobrego/Łasztownia: x -5300…-4000, z -4400…-3100), port (x -4000…-2700, z -4600…-3300),
podzamcze (Most Długi: x -5650…-4950, z -3100…-2150),
stocznia (x -4300…-2900, z -6300…-4900; zawiera Przystań Ludową). Obszar „west” (LOK/AZS/YKP/Pogoń) i wizytówka „cz” są zawsze wczytane.

## 5. Dane

- **Ortofoto GUGiK** (działa z sandboxa): `https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/HighResolution`
  (`VERSION=1.3.0&CRS=EPSG:4326&BBOX=latMin,lonMin,latMax,lonMax&LAYERS=Raster`, max 2048 px). Czasem zwraca biały obraz lub 502 — ponawiaj.
  Rozmyty Ostrów Grabowski (Gryfia) to cenzura GUGiK, nie błąd.
- **OSM**: Overpass NIE działa z sandboxa. Workflow „Dane OSM -> gałąź osm-data” (`gh workflow run osm-data.yml`) zapisuje `osm.json.gz` na gałęzi `osm-data`.
  Pobranie: `git fetch --depth 1 origin osm-data:refs/remotes/origin/osm-data && git show origin/osm-data:osm.json.gz > .cache/osm.json.gz`
  Overpass wieczorami bywa przeciążony — workflow potrafi trwać 1–2 h albo się wysypać; wtedy uruchom ponownie.
- **Stan na 2.12.2026**: dane OSM z rozszerzonym bbox (53.37–53.51 N, 14.50–14.80 E) są w `osm-data` i przetworzone
  (`prep_osm.py`, `prep_city.py`, `prep_area.py srodmiescie podzamcze`). Pozostałe obszary nie wymagały przeliczenia
  (ich zasięg był już w starym bbox). Przy kolejnym odświeżeniu OSM można uruchomić `prep_area.py` dla wszystkich.
- **Modele 3D budynków GUGiK LoD1** (powiat 3262, CityGML; LoD2 dla zachodniopomorskiego nie istnieje): paczkę `lod1_3262_gml.zip`
  dostarczył użytkownik (serwer GUGiK zablokowany z sandboxa) → rozpakuj `Modele_3D/*.gml` do `.cache/lod1/`, potem `python3 scripts/prep_lod1.py`
  → `.cache/lod1.json` (obrysy w układzie gry, grunt i wysokość). Źródło: BDOT10k ~2016, wysokości ALS 2012 — starsze niż NMPT.
  W bloku dabie-centrum potwierdziło obrysy (mediana IoU 0,97, 96 budynków vs 146 naszych; 5 „brakujących” to rozebrane obiekty).
- Python: `pip install --break-system-packages numpy scipy pillow pyproj shapely`.

## 5a. Mapa 3D (NMPT) — jak przebudować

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

## 5b. „Kwadraty” — przebudowa od zera (od 2.12.2026)

Mapa podzielona na kwadraty 1×1 km (kolumny A–L, wiersze 1–14; plansza: 102 kwadraty z lądem). Robione blokami:
`scripts/blocks.json` (nazwa, kwadraty, kafelki L0). Dane: `python3 scripts/fetch3d.py bloknmt|blokdsm|blokorto 4`
(NMT 1 m = grunt bez budynków/drzew, NMPT 0,5 m, ortofoto 0,125 m), potem `python3 scripts/prep_block.py <nazwa>`
→ `public/data/blocks/<nazwa>/` (ground.bin, mat.png, tint.jpg, meta.json) i `blocks/index.json`.
W grze `src/world/block.ts`: obszar bloku jest wycięty z terenu NMPT (`Terrain3D.holes`), a w nim: grunt z NMT
z materiałami proceduralnymi (trawa, łąka, asfalt, kostka, piasek, beton…) zabarwionymi ortofoto, budynki-modele
(dachy płaskie/dwuspadowe/czterospadowe/łukowe/wielospadowe z NMPT), drzewa z kart z liśćmi, kępki trawy przy kamerze,
drogi z oznakowaniem i latarniami, nabrzeża, napisy na dachach (`SIGNS`). Pierwszy blok: F13+G13+F14+G14 („dabie-centrum”).

## 6. Testy wizualne (headless Chrome)

```bash
npx vite build
mkdir -p /tmp/srv && ln -sfn "$PWD/dist" /tmp/srv/World && (cd /tmp/srv && python3 -m http.server 4173 &)
```
Playwright: `import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs'`, przeglądarka `/usr/bin/google-chrome`,
flagi `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`.
Otwórz `http://localhost:4173/World/#<id-widoku>`, poczekaj aż `#loader` ma klasę `done` + ~20 s na obszary, zrób zrzut.
Własną kamerę ustawisz przez `window.__world.controls.target.set(...)`, `window.__world.camera.position.set(...)`, `controls.update()`.
Konsola: log „obszar <nazwa>: …” znaczy, że obszar się wczytał.

## 7. Pułapki, na które już trafiono

- Odczyt współrzędnych z ortofoto z siatką: podpis stoi przy linii, nie w środku kratki — błąd 50–80 m. Rysuj siatkę 25–50 m i licz z pikseli.
- Duże statki na ortofoto wyglądają jak ląd → po zmianie `ships.json` uruchom `prep_area.py` dla danego obszaru.
- Wykrywanie drzew z ortofoto myli składowiska z drzewami → pole `"trees"` (gęstość 0–1) w `areas.json`.
- `building:levels = 0` w OSM dawało NaN → zawsze `Math.max(1, …)`.
- `URLSearchParams('port').get('port')` zwraca pusty string → nie używaj id `port`.
- Nachodzące obszary psują `heightAt` → nie dodawaj obszarów nakładających się na istniejące.

## 8. ZADANIA (wszystkie 5 wykonane i wdrożone 2.12.2026 — opisy zostają jako specyfikacja)

Dodatkowo 2.12.2026: mapa 3D z NMPT (§5a), Trasa Zamkowa z estakadami z NMPT, silnik w jachcie (⚙ / M),
przenoszenie jachtu/postaci kliknięciem (📍 / P), postać na lądzie (🚶). Morskie Centrum Nauki jest w NMPT (bryła z danych).

### Zadanie 1 — trzciny i szuwary przy brzegach
- Pas 5–25 m wzdłuż linii brzegu: część na płytkiej wodzie, część na lądzie. Kępy, nie równy „płot”; przerwy przy pomostach, slipach, plażach i nabrzeżach betonowych.
- Wygląd jak na Dąbiu latem: zielone z płowymi/słomkowymi końcówkami, wysokość 1.5–2.5 m, lekko falujące na wietrze (shader, jak flagi w `life.ts`).
- Najwięcej: wokół cypli Mariny Dąbie, Małe Dąbie, wyspy na Dąbiu, Odra/Regalica (dzikie brzegi). Mniej/brak: nabrzeża portu i mariny z betonem.
- Wydajność: InstancedMesh, ładowanie razem z obszarem/kafelkiem, na telefonie ~1/3 gęstości.
- Gotowe, gdy: z wody przy Marinie Dąbie i przy Lubczynie brzeg wygląda jak szuwar, a FPS na telefonie nie spada wyraźnie.

### Zadanie 2 — dźwigi portowe i stoczniowe (ręcznie wg ortofoto)
- Stocznia Wulkan: **żółte suwnice bramowe** (duże, na torach, z belką poziomą; na jednej napis „STOCZNIA SZCZECIN”) + dźwigi portalowe żurawie przy nabrzeżu.
- Port (Huk, Bytomskie, Fińskie…): **zielone i żółte dźwigi portalowe** (portal na 4 nogach, kabina, wysięgnik nad wodą), czerwone koparki przeładunkowe.
- Położenie z ortofoto (cienie dźwigów są dobrze widoczne). Wysięgniki skierowane nad wodę. Zrób porządne modele (kratownica wysięgnika z kilku belek, nie pojedynczy prostopadłościan).
- `src/world/structures.ts` ma prosty dźwig dla danych OSM — możesz go ulepszyć i użyć wspólnego modelu.

### Zadanie 3 — Wały Chrobrego, Akademia Morska, Most Długi
- Okolice x ≈ -4600…-5300, z ≈ -2900…-4100 (część może być poza obecnymi danymi OSM — wtedy ręcznie wg ortofoto).
- **Wały Chrobrego**: tarasy schodzące do Odry, balustrady, dwa pawilony/wieżyczki na dole, gmachy z czerwonymi dachami nad tarasami.
- **Akademia Morska (Politechnika Morska)**: gmach z czerwonym dachem i białym napisem „AKADEMIA MORSKA” na połaci od strony rzeki.
- **Most Długi**: most zwodzony z dwiema białymi wieżyczkami na filarach środkowych; obok mosty kolejowe kratownicowe.
- Dodaj widoki do menu (grupa „Szczecin”) z wody i z góry.

### Zadanie 4 — lepsze statki (`src/objects/ships.ts`)
- Statek pasażerski (jak przy Wałach): biały, 2–3 pokłady, pasy okien, otwarty pokład górny z relingiem, mostek.
- Tankowiec: czerwony pokład z rurociągami i manifoldem, nadbudówka rufowa z mostkiem i skrzydłami, komin z pasem.
- Masowiec: luki ładowni, żurawie pokładowe, nadbudówka rufowa. Barka: płaska, sterówka na rufie.
- Zachowaj format `ships.json` i wydajność (jedna geometria na typ, kolory wierzchołków).

### Zadanie 5 — sterowanie jachtem
- Przycisk „⛵ Płyń” (i klawisz Enter): wsiadasz w jacht przy pomoście Centrum Żeglarskiego; „Wyjdź” wraca do widoku swobodnego.
- Fizyka uproszczona, ale żeglarsko poprawna: wiatr (kierunek + siła, strzałka na HUD), prędkość z biegunowej (martwy kąt ~40°, najszybciej półwiatr/baksztag),
  przechył zależny od siły, dryf, bezwładność, zwrot przez sztag/rufę. Grot i fok obracają się na bomie po właściwej stronie.
- Kolizje: brzeg (`heightAt` ≥ -0.6), pomosty (odcinki z `PIERS` i z obszarów OSM), statki i jachty przy pomostach (prostokąty) — zatrzymanie/odbicie.
- Kamera za jachtem (płynna), możliwość rozglądania się.
- Sterowanie: klawiatura (←/→ ster, ↑/↓ szoty), telefon: przyciski ekranowe / przeciąganie, duże cele dotykowe.
- HUD: prędkość (kn), kurs, kąt do wiatru, siła wiatru.
- Gotowe, gdy da się wypłynąć z Centrum na Dąbie, halsować pod wiatr i wrócić, na komputerze i na telefonie.

## 9. Opis filmu użytkownika (przelot Google Maps 3D) — ściąga wyglądu

Użytkownik nagrał przelot w Google Maps 3D. Klatek nie mamy w repo (licencja). Opis:
- **Centrum Żeglarskie / Przestrzenna**: turkusowa hala klubu TSUNAMI, obok Kliper (zielone dachy), duży budynek z czerwonym dachem „Nad Wodą”,
  długie pomosty z jachtami i motorówkami, przy główce wschodniej duży drewniany żaglowiec i biała motorówka, kemping z domkami.
- **Dąbska Struga**: hala YKP z napisem „YACHT KLUB POLSKI SZCZECIN” na dachu, Marina Club i Moon Boat (pomosty-grzebienie), dużo motorówek,
  rzęsa przy brzegu, nowe osiedla i hala Przestrzenna 11 (ciemny dach), zimowisko LOK z łodziami na kozłach i niebieskimi plandekami.
- **Marina Pogoń / przy Moście Cłowym**: prostokątny basen z 4 pomostami, stacja paliw GE Energia, Szkoła Żeglarstwa Quality,
  tartak ze stosami bali, zimowisko z łodziami na kozłach, biała hala namiotowa, mały kanał z łodziami.
- **Most Cłowy** (betonowy, wiele przęseł) i most autostradowy; **port**: hale z czerwonymi dachami, czerwone koparki przeładunkowe,
  zielone i żółte dźwigi portalowe, hałdy węgla i kruszywa, białe zbiorniki paliw, ceglany elewator „Warta”, wysoki biały elewator.
- **Łasztownia**: marina przy Wałach, pusty plac z niebieskim kontenerem, ceglane budynki z czerwonymi dachami, Trasa Zamkowa (estakada).
- **Wały Chrobrego**: tarasy z zielenią, kilka białych statków pasażerskich przy nabrzeżu, Akademia Morska z napisem „AKADEMIA MORSKA”
  na czerwonym dachu, Most Długi z dwiema białymi wieżyczkami, mosty kolejowe kratownicowe.
- **Stocznia Wulkan / Gryfia**: żółte suwnice bramowe z napisem „STOCZNIA SZCZECIN”, dok pływający z czerwonym tankowcem, masowce przy nabrzeżach,
  Most Graba (niebieski, kratownicowy).
- Dalej na północ: Odra Zachodnia, Police, Zalew Szczeciński z wrakiem Betonowca — **poza obecnym obszarem gry** (nie rób bez zgody użytkownika).
- **Małe Dąbie**: kąpielisko z piaszczystą plażą i pomostem, Camping Port Marina, Marina Dąbie w wąskim kanale z ceglanymi budynkami i halą,
  szerokie pasy trzcin wokół cypli.
- **Lubczyna**: długie pomosty w kształcie L, sztuczna wyspa z łodziami, plaża.

Jeśli użytkownik wgra film ponownie: wyciągnij klatki co 0,5 s (`ffmpeg -vf fps=2`), odrzuć prawie identyczne, oglądaj na planszach 4×4 —
tylko jako ściągę, bez kopiowania obrazu do gry.

## 10. Commity

Opis po polsku. Na końcu:
```
Co-Authored-By: Claude <noreply@anthropic.com>
```
