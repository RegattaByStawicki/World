import { defineConfig } from 'vite';

// GitHub Pages: https://regattabystawicki.github.io/World/
export default defineConfig(({ command }) => ({
  base: command === 'build' ? (process.env.BASE_PATH ?? '/World/') : '/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
}));
