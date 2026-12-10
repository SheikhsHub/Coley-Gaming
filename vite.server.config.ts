/**
 * Bundles the room server (server/handler.ts) into one file, api/room.js,
 * which Vercel runs as the /api/room function. Rebuilt by `npm run build`.
 */
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'server/handler.ts',
    outDir: 'api',
    emptyOutDir: false,
    minify: false,
    target: 'node20',
    rollupOptions: { output: { entryFileNames: 'room.js', format: 'es' } },
  },
});
