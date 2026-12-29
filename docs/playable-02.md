# PLAYABLE-02 — odbudowa jakości

Gałąź `fast-track/playable-02`, baza `b2cc211` (PLAYABLE-01, nietknięta). Raport: Studio, `AI_BRIDGE/REPORTS/PLAYABLE-02.md`.

## Uruchomienie lokalne
```
git fetch origin && git checkout fast-track/playable-02
npm ci
npx vite build && npm run preview -- --host   # adres z konsoli; telefon w tej samej sieci Wi-Fi: http://<IP komputera>:4173/World/
npm test                                      # testy fizyki
npm run pack                                  # paczka prywatnego podglądu w dist-pack/ (ok. 255 MB)
```
Panel diagnostyczny: F3, `?diag` w adresie albo Ustawienia → Panel diagnostyczny. Na telefonie dotknięcie rozwija szczegóły.

## Moduły
| Plik | Rola |
|---|---|
| `src/render/field.ts` | powtarzalne obiekty w komórkach, 2–3 poziomy szczegółów, jeden `InstancedMesh` na poziom |
| `src/render/cells.ts` | dzielenie długich siatek (drogi, nabrzeża, mosty) na komórki |
| `src/world/forest.ts` | drzewa: model, uproszczony model, obrazek (8 kierunków) |
| `src/world/ocean.ts` | fale Gerstnera, odbicie lustrzane, piana, kilwater, osłona od brzegu |
| `src/render/sky.ts` | niebo i chmury liczone raz do mapy sześciennej |
| `src/render/pipeline.ts`, `quality.ts` | HDR + MSAA, bloom, jedno przejście końcowe; poziomy Prosta/Średnia/Pełna i dobór rozdzielczości |
| `src/objects/playerYacht.ts` | jacht gracza, własne żagle i takielunek |
| `src/sail/coach.ts` | podpowiedzi dla początkujących |
| `src/render/diag.ts` | panel diagnostyczny |

`src/world/water.ts` oraz `makeSky`/`makeClouds` w `style.ts` zostają w repo, ale nie są używane.

## Pochodzenie jachtu
`public/data/yacht/` powstaje skryptem `scripts/prep_yacht.mjs` z modelu w Becie (repozytorium `regattabystawicki.github.io`, 6cfe60d, tylko odczyt). To jacht roboczy, nie BoB. Fizyka (`src/sail/sim.ts`) jest bez zmian do decyzji P-BOB.

## Pamięć
Tablice geometrii i map materiałów są zwalniane po wysłaniu na GPU, więc siatek terenu nie da się już trafiać `Raycaster`em: wskazanie punktu liczy `pickPoint` z `heightAt`. Paczki danych są trzymane jako `Blob` i każda pobiera się raz.
