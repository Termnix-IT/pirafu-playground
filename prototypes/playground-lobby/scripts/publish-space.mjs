// Copies the 3D space as it stands on this machine into space/, the copy that is kept in the repository and
// that the portal's build publishes at /lobby/. Run it when the room is ready to go out, then commit space/:
//   node scripts/prepare-lobby.mjs && node scripts/render-stills.mjs && node scripts/publish-space.mjs
// Only what the lobby loads is copied: the web copy of the model, the textures it names and the stills. What
// Blender and the model generator put out stays out of the repository.
import { copyFile, mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { STILL_FILES as stills } from './stills-lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const assets = path.resolve(here, '..', 'public', 'assets')
const target = path.resolve(here, '..', 'space')

const textures = JSON.parse(await readFile(path.join(assets, 'space-textures.json'), 'utf8').catch(() => {
  throw new Error('public/assets/space-textures.json is missing: run scripts/prepare-lobby.mjs first')
}))
if (!Array.isArray(textures) || !textures.every((name) => /^[a-z0-9_]+\.webp$/.test(name))) throw new Error('space-textures.json must list plain .webp file names')
// in the order they are put in place: what the model and its list of textures name comes before them
const files = [...new Set(['ao_room.webp', 'ao_terms.webp', 'ao_floor.webp', ...textures, 'space.glb', 'space-textures.json'])]
const there = async (name) => { const found = await stat(path.join(assets, name)).catch(() => null); return !!found?.isFile() && found.size > 0 }
for (const name of files) if (!(await there(name))) throw new Error(`public/assets/${name} is missing: run scripts/prepare-lobby.mjs first`)
// every time of day and scene, in every size: the lobby leaves out what is not there without a word
const missing = []
for (const name of stills) if (!(await there(`stills/${name}`))) missing.push(name)
if (missing.length) throw new Error(`public/assets/stills: ${missing.length} of ${stills.length} are missing (${missing.join(', ')}): run scripts/render-stills.mjs first`)

// The files are first made ready beside the old copy, so a failure while copying leaves the old copy as it was.
// Then they are moved in one by one (the model and its list last, after what they name), and only when all are in
// place is what the new copy does not have removed. Should a move fail half way, run this again, or put space/
// back from git. The folder itself stays: a dev server that watches it (the stills are shot with one running)
// keeps the name of a removed folder taken on Windows, and a new folder could not be given that name.
const fresh = target + '.new'
await rm(fresh, { recursive: true, force: true })
await mkdir(path.join(fresh, 'stills'), { recursive: true })
for (const name of files) await copyFile(path.join(assets, name), path.join(fresh, name))
for (const name of stills) await copyFile(path.join(assets, 'stills', name), path.join(fresh, 'stills', name))
await mkdir(path.join(target, 'stills'), { recursive: true })
const sets = [['stills', stills], ['', files]]
for (const [dir, names] of sets) for (const name of names) await rename(path.join(fresh, dir, name), path.join(target, dir, name))
for (const [dir, names] of sets) {
  for (const entry of await readdir(path.join(target, dir), { withFileTypes: true })) {
    if (entry.isDirectory() ? dir || entry.name !== 'stills' : !names.includes(entry.name)) await rm(path.join(target, dir, entry.name), { recursive: true, force: true })
  }
}
await rm(fresh, { recursive: true, force: true })
console.log(`space/: ${files.length} files, ${stills.length} stills`)
