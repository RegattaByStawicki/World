// Porty do szybkiej podróży. view = przesunięcie kamery względem celu [x, y, z] w metrach.
export interface Port { id: string; name: string; sub: string; lat: number; lon: number; target?: [number, number]; view: [number, number, number]; soon?: boolean }

export const PORTS: Port[] = [
  { id: 'cz', name: 'Centrum Żeglarskie', sub: 'ul. Przestrzenna 19/21 · Dąbie', lat: 53.3965, lon: 14.63525, target: [22, -58], view: [78, 28, -147] },
  { id: 'cz-plac', name: 'Centrum Żeglarskie — plac i slip', sub: 'z poziomu nabrzeża', lat: 53.3965, lon: 14.63525, target: [30, -22], view: [-22, 6, -30] },
  { id: 'azs', name: 'Przystań AZS', sub: 'ul. Przestrzenna 9 · Małe Dąbie', lat: 53.39767, lon: 14.62617, view: [80, 60, -160] },
  { id: 'dabie', name: 'Jezioro Dąbie', sub: 'otwarta woda', lat: 53.4045, lon: 14.6500, view: [-260, 140, 380] },
  { id: 'panorama', name: 'Całe Dąbie z lotu ptaka', sub: 'Małe i Duże Dąbie · OSM', lat: 53.4420, lon: 14.6700, view: [-2600, 5200, 6200] },
  { id: 'marina-dabie', name: 'Marina Dąbie', sub: 'dane OSM w następnym kroku', lat: 53.3965, lon: 14.64, view: [60, 50, -150], soon: true },
  { id: 'ykp', name: 'YKP Szczecin', sub: 'dane OSM w następnym kroku', lat: 53.3965, lon: 14.64, view: [60, 50, -150], soon: true },
];
