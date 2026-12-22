import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { sitemapOf } from './scripts/sitemap.mjs'

// Fontsource lists a .woff fallback after every .woff2 source. All supported browsers read woff2, so dropping the
// fallback halves both the bundled font files and the @font-face text. Runs before Vite emits the url() assets.
function fontsourceWoff2Only(): Plugin {
  return {
    name: 'fontsource-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]@fontsource[\\/][^?]+\.css(?:\?|$)/.test(id)) return null
      return { code: code.replace(/,\s*url\([^)]+\.woff\) format\('woff'\)/g, ''), map: null }
    },
  }
}

// Writes sitemap.xml beside index.html, from the catalog the build shows.
function sitemap(): Plugin {
  return {
    name: 'sitemap',
    apply: 'build',
    generateBundle() {
      const catalog = JSON.parse(readFileSync(new URL('./src/data/generated/catalog.json', import.meta.url), 'utf8'))
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapOf(catalog) })
    },
  }
}

export default defineConfig({
  plugins: [fontsourceWoff2Only(), react(), sitemap()],
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  // Never inline small assets as data: URLs: the CSP blocks them, and a woff2 subset under the default 4 KB limit
  // would otherwise fail to load with no fallback source left.
  build: { sourcemap: false, assetsInlineLimit: 0 },
})
