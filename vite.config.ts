import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        purple: 'purple/index.html',
      },
    },
  },
  test: {
    globals: true,
    environment: 'node',
  },
});
