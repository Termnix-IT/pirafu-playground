import { defineConfig } from 'vite'

// The lobby is served on its own while it is worked on, and the portal's build (scripts/build-lobby.mjs at the
// repository root) publishes it at /lobby/ with this same configuration. Vite, three.js and the fonts come from
// the repository root; the tools that prepare the 3D model are this prototype's own dependencies (npm install here).

// The production portal's policy (public/_headers). `npm run preview` serves the build with it, so anything
// the lobby does that the portal would block shows up here.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'none'"

// Fontsource lists a .woff fallback after every .woff2 source. Every supported browser reads woff2, so the
// fallback is dropped, as the portal does (vite.config.ts at the repository root): half the font files to send.
function fontsourceWoff2Only() {
  return {
    name: 'fontsource-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]@fontsource[\\/][^?]+\.css(?:\?|$)/.test(id)) return null
      return { code: code.replace(/,\s*url\([^)]+\.woff\) format\('woff'\)/g, ''), map: null }
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [fontsourceWoff2Only()],
  server: { fs: { allow: ['../..'] } },
  preview: { headers: { 'Content-Security-Policy': CSP } },
  build: { outDir: 'dist', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
})
