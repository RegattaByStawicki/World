import type { OsmMarina } from './core/geo';

// Porty do szybkiej podróży. view = przesunięcie kamery względem celu [x, y, z] w metrach.
export interface Port { id: string; name: string; sub: string; group: string; target: [number, number]; view: [number, number, number] }

// widoki ręcznie ustawione (wizytówka i jezioro)
export const FIXED: Port[] = [
  { id: 'cz', group: 'Wizytówka', name: 'Centrum Żeglarskie', sub: 'ul. Przestrzenna 19/21 · Dąbie', target: [22, -58], view: [78, 28, -147] },
  { id: 'cz-plac', group: 'Wizytówka', name: 'Centrum Żeglarskie — plac i slip', sub: 'z poziomu nabrzeża', target: [30, -22], view: [-22, 6, -30] },
  { id: 'f13', group: 'Kwadraty (nowa grafika)', name: 'F13 — Dąbska Struga, YKP, mariny', sub: 'kwadrat zrobiony od zera', target: [-560, -260], view: [150, 60, 170] },
  { id: 'f13-wyspa', group: 'Kwadraty (nowa grafika)', name: 'F13 — wyspa i szuwary z lotu ptaka', sub: 'ujście Dąbskiej Strugi', target: [-400, -400], view: [250, 160, 350] },
  { id: 'ykp-hala', group: 'Przestrzenna', name: 'YKP — hala z napisem', sub: 'Dąbska Struga', target: [-630, -339], view: [40, 45, 70] },
  { id: 'lok-zimowisko', group: 'Przestrzenna', name: 'Zimowisko LOK i hangar Przestrzenna 11', sub: 'plac z łodziami na kozłach', target: [-425, -20], view: [60, 55, -120] },
  { id: 'tsunami', group: 'Przestrzenna', name: 'Hala klubu TSUNAMI', sub: 'turkusowy dach, obok Centrum', target: [35, 30], view: [-60, 40, -70] },
  { id: 'niebieska-hala', group: 'Przestrzenna', name: 'Niebieska hala i kopuła', sub: 'plac remontowy na wschód od kempingu', target: [320, 10], view: [-30, 55, -130] },
  { id: 'most-clowy', group: 'Mosty', name: 'Most Cłowy i mosty na Regalicy', sub: 'Przestrzenna / Gdańska', target: [-1480, -185], view: [180, 70, 230] },
  { id: 'trasa-zamkowa', group: 'Mosty', name: 'Trasa Zamkowa i Most Portowy', sub: 'Odra / Parnica', target: [-4480, -2300], view: [380, 150, 320] },
  { id: 'waly', group: 'Szczecin', name: 'Wały Chrobrego', sub: 'statki pasażerskie, Odra', target: [-4420, -3880], view: [320, 110, 120] },
  { id: 'waly-woda', group: 'Szczecin', name: 'Wały Chrobrego z Odry', sub: 'tarasy, fontanna, pawilony, gmachy', target: [-4610, -3720], view: [190, 12, 70] },
  { id: 'waly-gora', group: 'Szczecin', name: 'Wały Chrobrego z góry', sub: 'tarasy i Akademia Morska', target: [-4650, -3720], view: [160, 170, 110] },
  { id: 'urzad-wojewodzki', group: 'Szczecin', name: 'Urząd Wojewódzki', sub: 'dwie wieże, gmach od strony Odry', target: [-4600, -3860], view: [160, 40, 60] },
  { id: 'waly-fontanna', group: 'Szczecin', name: 'Wały — fontanna i wieże-latarnie', sub: 'tarasy, schody, balustrady', target: [-4600, -3690], view: [70, 12, 40] },
  { id: 'muzeum-narodowe', group: 'Szczecin', name: 'Muzeum Narodowe z górnej promenady', sub: 'pawilony na bastionach, schody', target: [-4655, -3720], view: [75, 8, 25] },
  { id: 'north-east-marina', group: 'Szczecin', name: 'North East Marina', sub: 'pomosty, motorówki, pływające domy', target: [-4370, -3470], view: [80, 25, 70] },
  { id: 'trasa-zamkowa-odra', group: 'Mosty', name: 'Trasa Zamkowa nad Odrą', sub: 'estakada przy Wałach, filary, latarnie', target: [-4600, -3230], view: [-40, 26, 50] },
  { id: 'akademia-morska', group: 'Szczecin', name: 'Akademia Morska', sub: 'napis na dachu od strony rzeki', target: [-4742, -3612], view: [250, 22, 70] },
  { id: 'most-dlugi', group: 'Szczecin', name: 'Most Długi', sub: 'most zwodzony, białe wieżyczki, mosty kolejowe', target: [-4975, -2850], view: [95, 9, -110] },
  { id: 'most-dlugi-gora', group: 'Szczecin', name: 'Most Długi z góry', sub: 'Podzamcze, Łasztownia, mosty kolejowe', target: [-5100, -2700], view: [260, 260, -260] },
  { id: 'lasztownia', group: 'Szczecin', name: 'Łasztownia i marina', sub: 'Trasa Zamkowa', target: [-4380, -3460], view: [220, 90, -220] },
  { id: 'port-szczecin', group: 'Szczecin', name: 'Port — nabrzeża', sub: 'magazyny, statki, dźwigi', target: [-3500, -4000], view: [380, 150, 260] },
  { id: 'stocznia', group: 'Szczecin', name: 'Stocznia — Wulkan i Gryfia', sub: 'tankowiec, masowce', target: [-3500, -5560], view: [260, 55, -60] },
  { id: 'suwnica', group: 'Szczecin', name: 'Stocznia — suwnica „STOCZNIA SZCZECIN”', sub: 'żółte suwnice bramowe nad pochylniami', target: [-3648, -5705], view: [170, 60, 90] },
  { id: 'stocznia-nabrzeze', group: 'Szczecin', name: 'Stocznia — żurawie przy tankowcu', sub: 'nabrzeże wyposażeniowe Wulkan, z wody', target: [-3450, -5500], view: [190, 25, 40] },
  { id: 'port-dzwigi', group: 'Szczecin', name: 'Port — dźwigi portalowe', sub: 'zielone i żółte dźwigi, koparki, z wody', target: [-3660, -4060], view: [-190, 30, 70] },
  { id: 'terminal', group: 'Szczecin', name: 'Port — terminal kontenerowy', sub: 'suwnice nabrzeżowe', target: [-3280, -3640], view: [-230, 60, -60] },
  { id: 'dabie', group: 'Jezioro', name: 'Jezioro Dąbie', sub: 'otwarta woda', target: [981, -890], view: [-260, 140, 380] },
  { id: 'szuwary-dabie', group: 'Jezioro', name: 'Szuwary przy Marinie Dąbie', sub: 'trzciny na cyplu, z wody', target: [2010, -1215], view: [-50, 1.5, 65] },
  { id: 'szuwary-lubczyna', group: 'Jezioro', name: 'Szuwary przy Lubczynie', sub: 'trzcinowiska na wschodnim brzegu', target: [4290, -11650], view: [-120, 1.5, -50] },
  { id: 'panorama', group: 'Jezioro', name: 'Całe Dąbie z lotu ptaka', sub: 'Małe i Duże Dąbie · OSM', target: [2310, -5070], view: [-2600, 5200, 6200] },
];

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Porty z OSM: kamera staje nad wodą (w kierunku otwartej wody) i patrzy na port. */
export function portsFromOsm(list: OsmMarina[]): Port[] {
  return list.filter((m) => m.name !== 'Centrum Żeglarskie').map((m): Port => {
    const d = Math.min(320, Math.max(150, (m.dist ?? 150) + 120));
    return {
      id: slug(m.name), name: m.name.replace(/^Zakątek wodny /, ''),
      sub: m.kind === 'zakatek' ? 'zakątek wodny' + (m.operator ? ' · ' + m.operator : '') : (m.operator ?? 'marina / przystań'),
      group: m.kind === 'zakatek' ? 'Zakątki wodne' : 'Mariny i przystanie',
      target: m.at, view: [m.water[0] * d, d * 0.38, m.water[1] * d],
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}
