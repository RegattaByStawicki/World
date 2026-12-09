# Przeniesienie jachtów, fizyki i sterowania z bety do Worlda (decyzja użytkownika 9.12.2026)

Kierunek: **World zostaje (mapa, sceny, Centrum), z bety bierzemy jachty, fizykę i sterowanie.** Beta + mapa (`world-map.js`) działa jako akwen „Szczecin 1:1” i jest wersją zapasową.

## Co wiadomo o becie (`regattabystawicki.github.io/gra-beta/index.html`, 1 MB, jeden zminifikowany bundle)
- Krok fizyki: funkcja `TA(n,e,t,i,s,o,r)` (~3,7 KB, offset ok. 748928 w pliku) — foka/grot/spin/genaker, `E.heel`, `E.yawRate`, `E.v`, `E.heading`.
- Stan łodzi: obiekt `E` (x, z, heading, v, yawRate, heel, fok, grot, spin, gen, *Target). Wiatr: `se={from,speed,gust,...}`.
- Jachty: sloty `R.kt.slot.current` (sund, classic, x95, modern, imoca…) z modelami budowanymi proceduralnie w tym samym pliku.
- Menu/HUD (ster, szot, przechył) i misje — w tym samym bundlu.
- Moduły plusowe są czytelne: `przyrzady.js`, `prosty.js`, `akwen-dabie*.js` (hook `window.__rgLand`).

## Plan (osobna sesja, małymi krokami)
1. Wyciąć `TA` + zależności do `src/sail/betaPhysics.ts` (czysta funkcja bez DOM), test: ten sam wiatr/ster → te same prędkości co w becie.
2. Wyciąć modele jachtów (geometria + żagle) do `src/objects/` i podmienić `yacht.ts`.
3. Sterowanie i HUD z bety (ster, szot, przechył) zamiast `src/sail/sailing.ts`.
4. Kolizje World (`colliders.ts`, `heightAt`) bez zmian.
Ryzyko: wyciąganie z minifikatu — każdy krok weryfikować porównaniem z betą uruchomioną lokalnie (`/tmp/srv`, patrz CLAUDE.md §8).
