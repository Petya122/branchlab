import { readFileSync } from 'node:fs'
import { configDefaults, defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

/**
 * Security headers of the production nginx config, re-used by `vite preview`
 * so local Playwright runs enforce the same CSP as production.
 */
function productionHeaders(): Record<string, string> {
  const conf = readFileSync(new URL('./nginx/security-headers.conf', import.meta.url), 'utf8')
  const headers: Record<string, string> = {}
  for (const [, name, value] of conf.matchAll(/^add_header\s+(\S+)\s+"([^"]*)"/gm)) {
    headers[name] = value
  }
  return headers
}

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

/**
 * The API (server/) runs on :3000 during development. Proxying /api keeps the
 * browser on one origin, exactly like nginx does in production.
 * Start it with `npm run dev:api` next to `npm run dev`.
 */
const apiProxy = { '/api': process.env.API_URL ?? 'http://localhost:3000' }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Shown in the lab terminal header, so it always matches the release
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  server: {
    proxy: apiProxy,
  },
  preview: {
    headers: productionHeaders(),
    proxy: apiProxy,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Playwright specs live in e2e/ and run against a real browser, not jsdom;
    // the API has its own package and Vitest config in server/
    exclude: [...configDefaults.exclude, 'e2e/**', 'server/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/test/**', 'src/main.tsx', 'src/types/**', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'html', 'json-summary'],
      // CI fails if coverage drops below these floors (raise them as tests grow)
      // (measured at v1.3.0: 90% statements, 82% branches, 88% functions, 93% lines)
      thresholds: {
        statements: 86,
        branches: 78,
        functions: 84,
        lines: 88,
      },
    },
  },
})
