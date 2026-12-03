# Zadania 1–5 (wykonane 2.12.2026) — specyfikacja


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

