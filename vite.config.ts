import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Public Supabase settings. These two values are designed to be public: the URL is the
 * project address and the publishable key ships in every browser bundle anyway (access is
 * enforced by row-level security). Production builds fall back to them when the env vars
 * are missing, so a build made on a laptop (the iOS app) can never silently drop into the
 * offline demo mode and create rooms that exist only on that phone.
 */
const PUBLIC_SUPABASE_URL = 'https://axvmwkdkklmcpnoqxeqn.supabase.co';
const PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Acgq-JYUcztqXzObLBTAKQ_FUf5M4kI';

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const fallback: Record<string, string> = {};
  if (command === 'build' && mode === 'production') {
    if (!env.VITE_SUPABASE_URL && !process.env.VITE_SUPABASE_URL) {
      fallback['import.meta.env.VITE_SUPABASE_URL'] = JSON.stringify(PUBLIC_SUPABASE_URL);
    }
    if (!env.VITE_SUPABASE_PUBLISHABLE_KEY && !process.env.VITE_SUPABASE_PUBLISHABLE_KEY) {
      fallback['import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY'] = JSON.stringify(PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    }
  }
  return {
    plugins: [react()],
    define: fallback,
    build: {
      rollupOptions: {
        input: {
          main: 'index.html',
          purple: 'purple/index.html',
          pink: 'pink/index.html',
        },
      },
    },
    test: {
      globals: true,
      environment: 'node',
    },
  };
});
