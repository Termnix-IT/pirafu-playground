// Makes the lobby's sounds ready for the web: sound/<kind>-<name>.mp3 for every sound named in sound/sounds.json,
// from the WAV files that prototypes/playground-audio/tools/sound.py makes (they are kept outside Git; running
// that script makes the same files again). 制作記録.md there tells how the sounds were chosen.
//   ui-<name>.mp3    a sound of the controls (a sheet opens, a setting changes ...)
//   boot-<name>.mp3  a note of the way in
//   air-<name>.mp3   a layer of the air around the lobby, which goes round without a seam
//   step-<name>.mp3  a step of the resident on the floor of the room
//   - A sound of the controls or of the way in, or a step, is the WAV as it is. An MP3 has a short silence in front that some
//     browsers keep and some take away; the lobby looks for where the sound begins and plays from there (src/sfx.js).
//   - A layer of the air is a sound that ends as it begins. Its file has a little of its end in front of it and a
//     little of its beginning after it (as much as `loop.start`), and the lobby goes round between `loop.start`
//     and `loop.end` (src/ambient.js). Wherever a browser takes the file to begin, what goes round is one turn of
//     the sound.
//   - The levels are those of the WAV files: how loud a sound is against the others was set when they were made.
//   - MP3, because every browser reads it from one file, as the music is (scripts/bgm.mjs).
// usage: node scripts/sound.mjs [--from <folder of the WAV files>]     (needs ffmpeg)
// Prints what each file is, for the record in 制作記録.md.
import { spawnSync } from 'node:child_process'
import { copyFile, mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(here, '..', 'sound')
const args = process.argv.slice(2)
const from = path.resolve(args.includes('--from') ? args[args.indexOf('--from') + 1] : path.join(here, '..', '..', 'playground-audio', 'sound', 'candidates'))
const RATE = 48000
const RAW = ['-f', 'f32le', '-ar', String(RATE), '-ac', '2']
// LAME's quality (0 best, 9 smallest). The air is noise, of which an MP3 keeps the colour and not the waveform: one
// step lower and the two sides of the wind's seam are further apart than the check below allows.
const QUALITY = { ui: 4, boot: 5, air: 5, step: 4 }

function run(command, list, input) {
  const done = spawnSync(command, list, { input, maxBuffer: 1 << 28 })
  if (done.status !== 0) throw new Error(`${command} failed: ${String(done.stderr).split('\n').slice(-6).join('\n')}`)
  return done.stdout
}
const bytes = (sound) => Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength)
// the samples of a file: left, right, left, right ...
function decode(file) {
  const raw = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', ...RAW, '-'])
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
}
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9))
const peak = (sound) => { let top = 0; for (const x of sound) top = Math.max(top, Math.abs(x)); return db(top) }
// how long the file is silent before its sound begins (seconds), as ffmpeg reads it
const lead = (sound) => { let i = 0; while (i < sound.length && Math.abs(sound[i]) < 1e-3) i += 1; return Math.floor(i / 2) / RATE }
// One turn of a sound that ends as it begins, with `pad` seconds of its end before it and of its beginning after.
function wrapped(turn, pad) {
  const n = turn.length / 2, p = Math.round(pad * RATE), sound = new Float32Array((n + 2 * p) * 2)
  for (let i = 0; i < n + 2 * p; i += 1) { const j = ((i - p) % n + n) % n; sound[i * 2] = turn[j * 2]; sound[i * 2 + 1] = turn[j * 2 + 1] }
  return sound
}
// How far the sound around the end of the loop is from the sound around its start in the finished file, against
// how loud the sound is there (dB): what is left of a step when the playing goes back.
function seam(sound, { start, end }) {
  const S = Math.round(start * RATE), E = Math.round(end * RATE), reach = Math.round(start * RATE) - 2400
  let apart = 0, there = 0
  for (let i = -reach * 2; i < reach * 2; i += 1) { apart += (sound[E * 2 + i] - sound[S * 2 + i]) ** 2; there += sound[S * 2 + i] ** 2 }
  return db(Math.sqrt(apart / there))
}

const list = JSON.parse(await readFile(path.join(out, 'sounds.json'), 'utf8'))
const jobs = [
  ...Object.entries(list.ui).map(([name, source]) => ({ kind: 'ui', name, source })),
  ...Object.entries(list.boot.sounds).map(([name, source]) => ({ kind: 'boot', name, source })),
  ...Object.entries(list.air).map(([name, { from: source, loop }]) => ({ kind: 'air', name, source, loop })),
  ...Object.entries(list.step).map(([name, source]) => ({ kind: 'step', name, source })),
]
// every sound the way in asks for is one of its sounds
for (const kind of ['full', 'short']) for (const steps of Object.values(list.boot[kind])) for (const [name] of steps) if (!list.boot.sounds[name]) throw new Error(`boot.${kind} asks for "${name}", which boot.sounds does not have`)
// The files are made in a folder of their own and take the place of the old ones only when all of them are made and
// sound: a run that stops halfway (no ffmpeg, a WAV that is missing, a loop that does not close) leaves sound/ as it was.
const work = await mkdtemp(path.join(tmpdir(), 'lobby-sound-'))
try {
  let total = 0
  for (const { kind, name, source, loop } of jobs) {
    const wav = decode(path.join(from, source))
    if (loop && Math.abs(wav.length / 2 / RATE - (loop.end - loop.start)) > 1e-6) throw new Error(`${source} is not as long as its loop (${loop.end - loop.start} s)`)
    const sound = loop ? wrapped(wav, loop.start) : wav
    const file = path.join(work, `${kind}-${name}.mp3`)
    run('ffmpeg', ['-hide_banner', '-nostats', '-y', ...RAW, '-i', '-', '-c:a', 'libmp3lame', '-q:a', String(QUALITY[kind]), '-fflags', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', file], bytes(sound))
    const made = decode(file)
    const size = (await stat(file)).size
    total += size
    const left = loop ? seam(made, loop) : null
    // (a sound that is silent there gives no number at all, which is no better)
    if (left !== null && !(left <= -20)) throw new Error(`${kind}-${name}.mp3: the sound at the end of its loop is not the sound at its start (${left.toFixed(1)} dB)`)
    console.log(`${`${kind}-${name}.mp3`.padEnd(22)} ${source.padEnd(30)} ${(made.length / 2 / RATE).toFixed(2).padStart(6)} s  ${(size / 1024).toFixed(1).padStart(6)} KB  peak ${peak(made).toFixed(1).padStart(6)} dBFS  begins at ${(lead(made) * 1000).toFixed(1)} ms`
      + (loop ? `  loop ${loop.start} - ${loop.end} s, seam ${left.toFixed(1)} dB under the sound` : ''))
  }
  for (const name of await readdir(out)) if (name.endsWith('.mp3')) await rm(path.join(out, name))
  for (const name of await readdir(work)) await copyFile(path.join(work, name), path.join(out, name))
  console.log(`${jobs.length} files, ${(total / 1024).toFixed(0)} KB`)
} finally {
  await rm(work, { recursive: true, force: true })
}
