// Ładowanie zasobów z paskiem postępu (bajty z XHR + kroki budowania sceny).

export type Progress = (fraction: number, label: string) => void;

interface Task { weight: number; done: number; label: string }

export class ProgressTracker {
  private tasks = new Map<string, Task>();
  constructor(private onChange: Progress) {}

  add(id: string, weight: number, label: string) { this.tasks.set(id, { weight, done: 0, label }); this.emit(label); }
  set(id: string, fraction: number) {
    const t = this.tasks.get(id); if (!t) return;
    t.done = Math.min(1, Math.max(t.done, fraction)); this.emit(t.label);
  }
  private emit(label: string) {
    let w = 0, d = 0;
    for (const t of this.tasks.values()) { w += t.weight; d += t.weight * t.done; }
    this.onChange(w ? d / w : 0, label);
  }
}

const BASE = import.meta.env.BASE_URL;
export const dataUrl = (p: string) => `${BASE}data/${p}`;

export function fetchWithProgress(url: string, type: XMLHttpRequestResponseType, onProgress: (f: number) => void): Promise<any> {
  if (import.meta.env.VITE_PACKED) return fetch(url).then(async (r) => {      // dane z paczek idą przez fetch (core/pack.ts)
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    const v = type === 'json' ? await r.json() : type === 'arraybuffer' ? await r.arrayBuffer() : await r.blob();
    onProgress(1); return v;
  });
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url); xhr.responseType = type;
    xhr.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? (onProgress(1), resolve(xhr.response)) : reject(new Error(`${xhr.status} ${url}`));
    xhr.onerror = () => reject(new Error(`network ${url}`));
    xhr.send();
  });
}

export async function loadImage(url: string, onProgress: (f: number) => void, maxSize = 0): Promise<ImageBitmap | HTMLImageElement> {
  const blob: Blob = await fetchWithProgress(url, 'blob', onProgress);
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(blob, { imageOrientation: 'flipY', ...(maxSize ? { resizeWidth: maxSize, resizeHeight: maxSize, resizeQuality: 'high' } : {}) } as ImageBitmapOptions); } catch { /* fallback */ }
  }
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(blob); });
}

/** Odczyt pikseli PNG (heightmapa) jako Uint8 (kanał R). */
export async function loadGray(url: string, onProgress: (f: number) => void): Promise<{ w: number; h: number; data: Uint8ClampedArray }> {
  const blob: Blob = await fetchWithProgress(url, 'blob', onProgress);
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(bmp, 0, 0);
  const rgba = g.getImageData(0, 0, c.width, c.height).data;
  const out = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4];
  return { w: c.width, h: c.height, data: out };
}

export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
