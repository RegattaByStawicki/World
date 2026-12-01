// Układ świata: metry, x = wschód, z = południe, y = góra. Origin = Centrum Żeglarskie.
// Lokalna płaszczyzna styczna — przy ~10 km zasięgu błąd < 1 m.

export const ORIGIN = { lat: 53.3965, lon: 14.63525 };
const p = (ORIGIN.lat * Math.PI) / 180;
export const M_PER_DEG_LAT = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p);
export const M_PER_DEG_LON = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p);

export function toLocal(lat: number, lon: number): [number, number] {
  return [(lon - ORIGIN.lon) * M_PER_DEG_LON, -(lat - ORIGIN.lat) * M_PER_DEG_LAT];
}
export function toLatLon(x: number, z: number): [number, number] {
  return [ORIGIN.lat - z / M_PER_DEG_LAT, ORIGIN.lon + x / M_PER_DEG_LON];
}

export interface Extent { x0: number; x1: number; z0: number; z1: number }
export interface Layer { extent: Extent; grid: [number, number]; hmin: number; hmax: number; trees: [number, number, number][] }
export interface WorldMeta { origin: [number, number]; attribution: string; osmAttribution?: string; cz: Layer; region: Layer; lake?: Layer; west?: Layer & { tiles: number }; areas?: (Layer & { name: string; title: string; tiles: number })[]; marinas?: OsmMarina[] }
export interface OsmMarina { name: string; at: [number, number]; water: [number, number]; dist: number | null; kind: 'marina' | 'zakatek'; operator?: string }

export const QUALITY = (() => {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 820;
  const mobile = coarse && small;
  return {
    mobile,
    pixelRatio: Math.min(devicePixelRatio, mobile ? 1.5 : 2),
    antialias: !mobile || devicePixelRatio < 2,
    shadowSize: mobile ? 1024 : 2048,
    regionTrees: mobile ? 3500 : 9000,
  };
})();
