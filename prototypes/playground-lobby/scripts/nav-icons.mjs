// Makes the pictures of the dock's entries ready for the web: art/nav-icons/<entry>.png (the drawings, transparent,
// about 1100px) become src/nav-icons/<entry>.webp at 192px, which is twice the largest size the lobby shows them at.
//   node scripts/nav-icons.mjs
// Run it after replacing or adding a drawing, then commit both folders.
import { createRequire } from 'node:module'
import { mkdir, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const sharp = createRequire(path.join(here, '..', '..', '..', 'package.json'))('sharp')
const from = path.resolve(here, '..', 'art', 'nav-icons'), to = path.resolve(here, '..', 'src', 'nav-icons')
const ENTRIES = ['games', 'tools', 'lab', 'media', 'profile', 'settings']
const SIZE = 192
await mkdir(to, { recursive: true })
const found = (await readdir(from)).filter((name) => name.endsWith('.png')).map((name) => name.slice(0, -4))
for (const name of ENTRIES) if (!found.includes(name)) throw new Error(`art/nav-icons/${name}.png is missing`)
for (const name of found) if (!ENTRIES.includes(name)) throw new Error(`art/nav-icons/${name}.png is not an entry of the dock`)
for (const name of ENTRIES) {
  const source = sharp(path.join(from, `${name}.png`))
  const meta = await source.metadata()
  if (!meta.hasAlpha) throw new Error(`${name}.png has no transparency`)
  // trimmed to the drawing, then centred on a square, so that every picture sits alike
  const trimmed = await source.trim({ threshold: 1 }).toBuffer({ resolveWithObject: true })
  const info = await sharp(trimmed.data)
    .resize(SIZE, SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 92, alphaQuality: 100, effort: 6 })
    .toFile(path.join(to, `${name}.webp`))
  console.log(`${name}.webp ${info.width}x${info.height} ${(info.size / 1024).toFixed(1)} KB (from ${meta.width}x${meta.height})`)
}
