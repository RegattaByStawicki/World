import * as THREE from 'three';

// Wersja „paczkowana” (npm run pack): tysiące małych plików danych sklejone w kilkadziesiąt paczek, żeby grę dało się
// umieścić na hostingu z limitem liczby plików. Zwykły build tego nie używa (VITE_PACKED nieustawione).

interface Index { packs: string[]; files: Record<string, [number, number, number]> }
function decode(b64: string): ArrayBuffer {
  const native = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }).fromBase64;
  if (native) return native.call(Uint8Array, b64).buffer as ArrayBuffer;
  const s = atob(b64), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

export async function initPacks(base: string) {
  const nativeFetch = window.fetch.bind(window);
  const ix: Index = await (await nativeFetch(base + 'packs/index.json')).json();
  const root = new URL(base + 'data/', document.baseURI).href;
  // Paczki trzymane jako Blob: leżą poza stertą JS (przeglądarka może je odłożyć na dysk), więc każda pobiera się tylko raz.
  const packs = new Map<number, Promise<Blob>>();
  const urls = new Map<string, string>(), ready = new Map<number, Blob>();
  const key = (u: string) => { const h = new URL(u, document.baseURI).href; return h.startsWith(root) ? h.slice(root.length) : null; };
  // najwyżej trzy duże pobrania naraz (telefon: krótsze przycięcia przy wczytywaniu)
  let busy = 0; const wait: (() => void)[] = [];
  const slot = async <T>(f: () => Promise<T>) => { if (busy >= 3) await new Promise<void>((ok) => wait.push(ok)); else busy++; try { return await f(); } finally { const n = wait.shift(); if (n) n(); else busy--; } };
  // zerwane pobranie: pięć prób, bo kafelek bez danych nie wczytuje się ponownie
  const load = async (name: string, tries = 5): Promise<string> => {
    try {
      const r = await nativeFetch(base + 'packs/' + name); if (!r.ok) throw new Error(`${r.status} ${name}`);
      return ((await r.json()) as { b64: string }).b64;
    } catch (e) {
      if (tries <= 1) throw e;
      await new Promise((ok) => setTimeout(ok, (6 - tries) * 1000)); return load(name, tries - 1);
    }
  };
  const pack = (i: number) => {
    let p = packs.get(i);
    if (!p) {
      p = slot(() => load(ix.packs[i])).then((t) => new Blob([decode(t)]));
      p.then((b) => ready.set(i, b), () => packs.delete(i));        // nieudane pobranie nie zostaje w pamięci — można ponowić
      packs.set(i, p);
    }
    return p;
  };
  const type = (k: string) => (k.endsWith('.jpg') ? 'image/jpeg' : k.endsWith('.png') ? 'image/png' : k.endsWith('.webp') ? 'image/webp' : k.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  window.fetch = async (input, init) => {
    const k = key(input instanceof Request ? input.url : String(input)), f = k ? ix.files[k] : undefined;
    if (!f) return nativeFetch(input, init);
    const buf = await pack(f[0]);
    return new Response(buf.slice(f[1], f[1] + f[2]), { headers: { 'Content-Type': type(k!), 'Content-Length': String(f[2]) } });
  };
  // obrazy ładowane przez <img> (TextureLoader): paczka bloku jest już w pamięci, bo blok najpierw czyta meta.json
  THREE.DefaultLoadingManager.setURLModifier((u) => {
    if (/^(blob|data):/.test(u)) return u;
    const k = key(u), f = k ? ix.files[k] : undefined; if (!f) return u;
    const buf = ready.get(f[0]); if (!buf) return u;
    let b = urls.get(k!); if (!b) { b = URL.createObjectURL(buf.slice(f[1], f[1] + f[2], type(k!))); urls.set(k!, b); const u0 = b; setTimeout(() => { URL.revokeObjectURL(u0); urls.delete(k!); }, 60000); }
    return b;
  });
}
