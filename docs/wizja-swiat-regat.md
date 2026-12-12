# Wizja: światowa gra regatowa (użytkownik, 12.12.2026)

Nie oddajemy świata 1:1. Zamiast tego:

1. **Porty-huby, dopracowane ręcznie** (jak scena „Afterlight”: mała, gęsta, z oświetleniem i materiałami na poziomie wnętrza). Bohater chodzi po porcie: szkoła żeglarska (kursy), stocznia/sklep (kupno jachtów, oględziny wyposażenia), biuro regat.
2. **Morze/akwen proste wizualnie, fizycznie 1:1**: wiatr, fala, prąd i pogoda z prawdziwych stacji (np. METAR/IMGW/NOAA/Open-Meteo); polary jachtów z danych.
3. **Regaty na całym świecie**: trasy po współrzędnych geograficznych (prosty akwen + brzeg uproszczony), a szczegółowe są tylko porty-huby.
4. **Szczecin/Dąbie** = pierwszy port-hub i poligon (to, co mamy: Centrum Żeglarskie, mapa 1:1 w pasie 300 m od brzegu).

## Rozbicie na moduły (kolejność)
- A. Fizyka i jachty z bety (plan: `przenosiny-bety.md`) — fundament.
- B. Pogoda z prawdziwych stacji jako źródło `se` (wiatr/porywy/kierunek), z buforem i trybem offline.
- C. Szablon portu-hubu (spacer, budynki wejściowe, interakcje) na przykładzie Centrum Żeglarskiego.
- D. Sklep/stocznia: katalog jachtów z parametrami (polary, wyposażenie), oględziny w 3D.
- E. Kursy żeglarskie (misje z bety jako szkielet).
- F. Regaty globalne: edytor tras, tablica wyników, kolejne porty.
Jakość wizualna hubów: wypalone światło (lightmapy), mgła/promienie, materiały PBR, prawdziwe modele (GLB od użytkownika).
