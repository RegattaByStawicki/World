import * as THREE from 'three';

// Wersja „paczkowana” (npm run pack): tysiące małych plików danych sklejone w kilkadziesiąt paczek, żeby grę dało się
// umieścić na hostingu z limitem liczby plików. Zwykły build tego nie używa (VITE_PACKED nieustawione).

interface Index { packs: string[]; files: Record<string, [number, number, number]> }
const KEEP = matchMedia('(pointer: coarse)').matches ? 4 : 10;                                   // tyle ostatnio używanych paczek trzymamy w pamięci (paczka 0 = wspólne podstawy, zawsze)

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
  const packs = new Map<number, Promise<ArrayBuffer>>();
  const urls = new Map<string, string>(), ready = new Map<number, ArrayBuffer>();
  const key = (u: string) => { const h = new URL(u, document.baseURI).href; return h.startsWith(root) ? h.slice(root.length) : null; };
  // zerwane pobranie: trzy próby, bo kafelek bez danych nie wczytuje się ponownie
  const load = async (name: string, tries = 3): Promise<string> => {
    try {
      const r = await nativeFetch(base + 'packs/' + name); if (!r.ok) throw new Error(`${r.status} ${name}`);
      return ((await r.json()) as { b64: string }).b64;
    } catch (e) {
      if (tries <= 1) throw e;
      await new Promise((ok) => setTimeout(ok, (4 - tries) * 1000)); return load(name, tries - 1);
    }
  };
  const pack = (i: number) => {
    let p = packs.get(i);
    if (p) packs.delete(i);
    else {
      p = load(ix.packs[i]).then(decode);
      p.then((b) => ready.set(i, b), () => packs.delete(i));        // nieudane pobranie nie zostaje w pamięci — można ponowić
    }
    packs.set(i, p);
    if (packs.size > KEEP) { const old = [...packs.keys()].find((k) => k !== 0)!; packs.delete(old); ready.delete(old); }
    return p;
  };
  const type = (k: string) => (k.endsWith('.jpg') ? 'image/jpeg' : k.endsWith('.png') ? 'image/png' : k.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  window.fetch = async (input, init) => {
    const k = key(input instanceof Request ? input.url : String(input)), f = k ? ix.files[k] : undefined;
    if (!f) return nativeFetch(input, init);
    const buf = await pack(f[0]);
    return new Response(new Uint8Array(buf, f[1], f[2]), { headers: { 'Content-Type': type(k!), 'Content-Length': String(f[2]) } });
  };
  // obrazy ładowane przez <img> (TextureLoader): paczka bloku jest już w pamięci, bo blok najpierw czyta meta.json
  THREE.DefaultLoadingManager.setURLModifier((u) => {
    if (/^(blob|data):/.test(u)) return u;
    const k = key(u), f = k ? ix.files[k] : undefined; if (!f) return u;
    const buf = ready.get(f[0]); if (!buf) return u;
    let b = urls.get(k!); if (!b) { b = URL.createObjectURL(new Blob([new Uint8Array(buf, f[1], f[2])], { type: type(k!) })); urls.set(k!, b); const u0 = b; setTimeout(() => { URL.revokeObjectURL(u0); urls.delete(k!); }, 60000); }
    return b;
  });
}
