# Centrum Żeglarskie od nowa — styl GTA IV (plan zaakceptowany przez użytkownika 3.12.2026)

Zasady: budynki NIE muszą być 1:1 — modelujemy sami w standardzie GTA IV; rozmieszczenie i kolory z ortofoto/OSM/`KNOWN` w block.ts
i opisu w `docs/wyglad-z-filmu.md`. Pełna swoboda: co nie pasuje — zostawiamy albo zmieniamy. Po każdym kroku zrzuty (z wody i z lądu),
użytkownik mówi „zostaw/zmień”. Każdy krok = osobny commit + deploy (łatwo cofnąć).

## Obszar
Od Nad Wodą (≈ −160, −80) do TSUNAMI (≈ 30, 40), od wody do ul. Przestrzennej — ok. 400×300 m (x ≈ −250…150, z ≈ −150…150, doprecyzuj z ortofoto).
Wyciąć: zdjęcie gruntu bloku, budynki bloku, stare nakładki (scena `cz`, „szklany duch” przy hali łukowej, budynki city/landmarks w obszarze).
Zostają: pomosty, jachty, woda.

## Stan
- Krok 1 (3.12.2026): zrobione — `scripts/prep_gta.py` (tekstury `public/data/tex/gta_*.jpg`, mapa strefy `gta.png`, brzeg i krawężniki `gta.json`),
  `GTA_F/GTA_C` w block.ts (tablica tekstur, wygaszanie zdjęcia na granicy strefy 10 m), nabrzeże betonowe przy utwardzonym, krawężniki.
  Do poprawy: asfalt nadal ciemny; jasne prostokąty na wodzie przy nabrzeżu (stare obiekty sceny `cz`? — sprawdzić w kroku 2); kształty plam nawierzchni z klasyfikacji ortofoto.

- Kroki 2–5 (4.12.2026): cały blok w grafice GTA (budynki zostają, dachy bez zdjęcia), drzewa z kart liści, szyby z odbiciem,
  TSUNAMI (szyldy `WALL_SIGNS`, bramy `KNOWN.gates`), tarasy `TERRACES`, gzymsy/nadproża/wejścia, wyposażenie `addCentrumProps`
  (latarnie, ławki, kosze, łodzie na kozłach, krzaki), auta w metrach, ludzie: `src/objects/humans.ts` — modele CC0 Quaternius
  (`public/data/chars`, licencja w `LICENSE-Quaternius-CC0.txt`; animacje Idle/Walk/Run/Wave/Interact), `CROWD_SPOTS`, postać spaceru.

## Kroki
1. **Podłoże i nabrzeże** — bez zdjęcia: tekstury kafelkowe (asfalt z łatami/pęknięciami i pasami parkingowymi, kostka, krawężniki,
   trawa z wydeptanymi ścieżkami, piasek przy slipie), betonowe nabrzeże z odbojnicami i polerami. Układ wg ortofoto/OSM.
2. **TSUNAMI** (hala, turkusowa blacha trapezowa, kremowe ściany, bramy segmentowe, szyld) + zielona hala łukowa z niebieskimi szczytami.
3. **Centrum (3 budynki z tarasami), Nad Wodą (czerwony dach), Kliper (zielone dachy), domki kempingowe.**
   Detal: ramy okien, parapety, drzwi z daszkami, rynny, rury spustowe, cokół, gzymsy, klimatyzatory, anteny, szyldy.
4. **Wyposażenie i światło** — latarnie, ławki, kosze, płoty z bramą, kontenery, łodzie na kozłach z plandekami, auta, maszty z flagami,
   slip z wózkiem, skrzynki prądu na pomostach, tablice, krzaki, drzewa z koronami; lokalnie ciepłe, lekko przygaszone światło z mgiełką (look GTA IV).
5. **Postacie** (ludzie na pomostach, spacer 🚶): zamiast obecnych „pałek” — modele ludzi z animacją (chód, stanie, siedzenie),
   różne ubrania. Źródło modeli: wolne licencje (CC0/MIT z GitHub, np. modele z przykładów three.js / Quaternius / MakeHuman) —
   sprawdź licencję przed dodaniem do repo; Mixamo wymaga konta Adobe (pobiera użytkownik).

## Budynki z gotowych „szkieletów” (pomysł użytkownika, przyjęty)
Zamiast modelować każdy budynek od zera: wziąć gotowe modele/zestawy modułowe na wolnej licencji (CC0/MIT; np. moduły ścian,
okien, drzwi, dachów, hal stalowych) + realistyczne tekstury PBR CC0 (blacha trapezowa, tynk, cegła, beton, asfalt — ambientCG / Poly Haven)
i dopasować orientacyjnie do obrysów i wysokości z danych (skala, obrót, kolor wg `KNOWN`). Unikać stylu kreskówkowego (np. Kenney)
— cel to realizm GTA IV. Jeśli serwer z modelami/teksturami jest zablokowany z sandboxa: szukać kopii na GitHub/npm albo poprosić użytkownika o plik.

## Uwaga
Poza wycinkiem zostaje grunt ze zdjęcia — na granicy widać różnicę (ewentualnie później kolejne obszary w tym stylu).
