// Runs scripts/check.mjs as CI does: on the 3D space and the stills kept in the repository (space/), served by a
// server of its own, one part after the other. A part that fails, or breaks off, does not keep the next from running.
// usage: node scripts/check-ci.mjs [pc|tablet|context|phone|first ...]      (all of them when none is named)
// Needs `npm ci` and `npm run browser:install` at the repository root. Uses port 5175: stop `npm run dev` first.
import { spawnSync, spawn } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PARTS = ['pc', 'tablet', 'context', 'phone', 'first']
const parts = process.argv.slice(2)
for (const part of parts) if (!PARTS.includes(part)) throw new Error(`No such part: ${part} (${PARTS.join(', ')})`)

const lobby = fileURLToPath(new URL('..', import.meta.url))
const root = path.join(lobby, '..', '..')
const { createServer } = await import(pathToFileURL(createRequire(path.join(root, 'package.json')).resolve('vite')))
// (a folder of its own, as in the portal's build: public/ holds whatever was last built on this machine)
const staged = path.join(lobby, '.portal-public')
const run = (args) => new Promise((done, fail) => { spawn(process.execPath, args, { cwd: lobby, stdio: 'inherit', env }).on('error', fail).on('exit', (code) => done(code ?? 1)) })
// (where `npm run browser:install` puts the browser)
const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(root, 'node_modules', '.cache', 'ms-playwright') }

await rm(staged, { recursive: true, force: true })
const prepared = spawnSync(process.execPath, ['scripts/prepare-lobby.mjs', '--out', path.join(staged, 'assets'), '--space', 'published'], { cwd: lobby, stdio: 'inherit' })
if (prepared.status !== 0) throw new Error('The data of the lobby could not be prepared')
const server = await createServer({ root: lobby, configFile: path.join(lobby, 'vite.config.js'), publicDir: staged, logLevel: 'warn', server: { host: '127.0.0.1', port: 5175, strictPort: true } })
await server.listen()
const told = []
try {
  for (const part of parts.length ? parts : PARTS) {
    console.log(`\n--- ${part}`)
    const began = Date.now(), code = await run(['scripts/check.mjs', '--only', part, '--shared'])
    told.push({ part, code, seconds: Math.round((Date.now() - began) / 1000) })
  }
} finally {
  await server.close()
  await rm(staged, { recursive: true, force: true })
}
console.log('')
for (const { part, code, seconds } of told) console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${part}  ${seconds} s`)
process.exitCode = told.every(({ code }) => code === 0) ? 0 : 1
