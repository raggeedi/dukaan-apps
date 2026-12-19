import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The build's date and time (UTC), shown at the bottom of More: "18 Dec 05:10".
const built = new Date();
const APP_VERSION = `${built.getUTCDate()} ${built.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${built.toISOString().slice(11, 16)}`;

// Writes dist/version.json, which the app reads to see if a newer version is
// online (src/lib/appUpdate.ts). It is not saved offline (not in globPatterns).
const versionFile = {
  name: 'version-json',
  generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void }) {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: built.getTime(), version: APP_VERSION }) });
  },
};

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION), __APP_BUILD__: JSON.stringify(String(built.getTime())) },
  plugins: [
    // The year on the startup screen, written at build time (an inline
    // script would be blocked by the Content-Security-Policy in public/_headers).
    { name: 'startup-year', transformIndexHtml: (html: string) => html.replace('%YEAR%', String(new Date().getFullYear())) },
    // Lets Vite understand React's JSX files (.tsx).
    react(),
    versionFile,

    // Turns the app into a PWA: adds a service worker that saves the app's
    // files on the phone, so the app still opens with no internet.
    VitePWA({
      registerType: 'autoUpdate',
      // The app registers the service worker itself (src/main.tsx), so it can
      // also look for a new version whenever it is opened again.
      injectRegister: null,
      workbox: {
        // Also cache the SQLite engine (.wasm), which is larger than the default 2 MB limit.
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,wasm}'],
        // Skip the encrypted-database (mc-) variants we don't use.
        globIgnores: ['**/mc-*'],
        // The app uses PowerSync's default IndexedDB storage, which runs on the
        // async SQLite engine. The other engine (1.1 MB, for OPFS storage) is
        // never loaded, so don't make every phone download it on first open.
        manifestTransforms: [
          async (entries) => ({ manifest: entries.filter((e) => !/(^|\/)wa-sqlite-(?!async)[^/]*\.wasm$/.test(e.url)), warnings: [] }),
        ],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      },
      manifest: {
        name: 'MarketPro',
        short_name: 'MarketPro',
        description: 'Shop sales, stock and credit book that works offline',
        theme_color: '#047857',
        background_color: '#f4f6fb',
        display: 'standalone',
        // The app icon on the phone's home screen (made from Hamza's MarketPro picture).
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          // "maskable" = Android may crop it to a circle, so this one has a white border.
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],

  // PowerSync ships web workers and a WebAssembly SQLite engine.
  // Vite must not pre-bundle it, and workers must use ES modules.
  optimizeDeps: { exclude: ['@powersync/web'] },
  worker: { format: 'es' },
});
