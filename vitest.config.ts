import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Unit tests never talk to Supabase, but importing the client module
    // requires both variables. Placeholders keep `pnpm test` runnable on a
    // fresh checkout without a .env.local; real values still win when set.
    env: {
      VITE_SUPABASE_URL:
        process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY:
        process.env.VITE_SUPABASE_ANON_KEY ?? 'test-anon-key',
    },
  },
})
