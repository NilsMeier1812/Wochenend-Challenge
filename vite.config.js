import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  // Zwei Einstiegspunkte: Onboarding (index.html) und SPA-Shell (app.html).
  // Innerhalb von app.html wird per Hash geroutet, damit keine Server-Rewrites
  // für Unterseiten nötig sind.
  build: {
    target: 'es2020',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        app: resolve(import.meta.dirname, 'app.html'),
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
