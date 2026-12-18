import { execSync } from 'node:child_process'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** Which build this is (Settings → About): LUMIO_BUILD from CI (a tag or commit), else the checked-out commit. */
function buildId() {
  const given = process.env.LUMIO_BUILD?.trim()
  if (given) return /^[0-9a-f]{40}$/.test(given) ? given.slice(0, 7) : given
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'dev'
  }
}

/**
 * The release this build belongs to (Settings → About, also in a browser): LUMIO_VERSION from CI, else `git describe`
 * here. A tagged commit gives "0.1.27"; one three commits past it "0.1.27+3"; without any tag, nothing.
 */
function version() {
  let described = process.env.LUMIO_VERSION?.trim()
  if (described === undefined) {
    try {
      described = execSync('git describe --tags --match "v[0-9]*"', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    } catch {
      described = ''
    }
  }
  const match = /^v?(\d+\.\d+\.\d+)(?:-(\d+)-g[0-9a-f]+)?$/.exec(described)
  if (!match) return ''
  return match[2] && match[2] !== '0' ? `${match[1]}+${match[2]}` : match[1]!
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __LUMIO_BUILD__: JSON.stringify(buildId()), __LUMIO_VERSION__: JSON.stringify(version()) },
  // The Lumio server (server/, run alongside) answers /api; in production it serves the app too.
  server: {
    proxy: { '/api': { target: 'http://localhost:8097', changeOrigin: true } },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
