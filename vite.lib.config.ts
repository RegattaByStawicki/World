import { defineConfig } from 'vite';
// Biblioteka „sama mapa” dla bety REGATTY: dist/lib/world-map.js (dane z /World/data/)
export default defineConfig({
  base: '/World/',
  build: {
    outDir: 'dist/lib', emptyOutDir: false, copyPublicDir: false,
    lib: { entry: 'src/lib/worldMap.ts', formats: ['es'], fileName: () => 'world-map.js' },
  },
});
