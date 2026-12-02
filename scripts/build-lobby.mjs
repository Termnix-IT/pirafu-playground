// Builds the 3D lobby (prototypes/playground-lobby) into dist/lobby, so that the portal publishes it at /lobby/.
// Runs after the portal's own vite build and before verify-dist.mjs.
// The lobby's data comes from the catalog, as on the portal. Its 3D space comes from the copy kept in the
// repository (prototypes/playground-lobby/space), never from what happens to be built on this machine.
import { spawnSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const lobby = path.join(root, 'prototypes', 'playground-lobby')
// A folder of its own: the lobby's public/ holds whatever was last built on this machine.
const staged = path.join(lobby, '.portal-public')

await rm(staged, { recursive: true, force: true })
const prepared = spawnSync(process.execPath, [path.join(lobby, 'scripts', 'prepare-lobby.mjs'), '--out', path.join(staged, 'assets'), '--space', 'published'], { cwd: lobby, stdio: 'inherit' })
if (prepared.status !== 0) throw new Error('ロビーのデータを用意できませんでした')

await build({
  root: lobby,
  configFile: path.join(lobby, 'vite.config.js'),
  base: '/lobby/',
  publicDir: staged,
  logLevel: 'warn',
  build: { outDir: path.join(root, 'dist', 'lobby'), emptyOutDir: true, sourcemap: false },
})
await rm(staged, { recursive: true, force: true })
console.log('ロビーをdist/lobbyへ出力しました')
