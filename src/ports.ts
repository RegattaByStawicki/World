import type { OsmMarina } from './core/geo';

// Porty do szybkiej podróży. view = przesunięcie kamery względem celu [x, y, z] w metrach.
export interface Port { id: string; name: string; sub: string; group: string; target: [number, number]; view: [number, number, number] }

// widoki ręcznie ustawione (wizytówka i jezioro)
export const FIXED: Port[] = [
  { id: 'cz', group: 'Wizytówka', name: 'Centrum Żeglarskie', sub: 'ul. Przestrzenna 19/21 · Dąbie', target: [22, -58], view: [78, 28, -147] },
  { id: 'cz-plac', group: 'Wizytówka', name: 'Centrum Żeglarskie — plac i slip', sub: 'z poziomu nabrzeża', target: [30, -22], view: [-22, 6, -30] },
  { id: 'dabie', group: 'Jezioro', name: 'Jezioro Dąbie', sub: 'otwarta woda', target: [981, -890], view: [-260, 140, 380] },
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
