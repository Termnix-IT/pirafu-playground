// Makes the lobby's music ready for the web: bgm/<id>.mp3 for every track named in bgm/tracks.json, from the WAV
// files that are kept outside Git (prototypes/playground-audio/bgm/candidates; 制作記録.md there tells where they
// come from). A track "ocean-atelier-1" is made from the file "<letter>1_ocean-atelier.wav".
//   - A track that has a loop in bgm/tracks.json ({ start, end, fade }, in seconds of the WAV) goes round without
//     a seam: the lobby plays it up to `end` and goes on from `start` (src/bgm.js). The join is made here, in the
//     file. The file is the piece as it is until shortly before `end`; there, within `fade` seconds, it fades
//     over to the music that leads to `start`, and from PAD seconds before `end` to PAD seconds after it, where
//     the file ends, it is a copy of the piece around `start`. So wherever within PAD of `end` the playing jumps
//     back, the sound it leaves and the sound it lands on are the same sound, and the waveform has no step. That
//     margin is needed because an MP3 does not decode to the same sample in every browser: some keep the short
//     silence an encoder puts in front, some take it away. What comes after `end` in the piece is not in the file.
//     The loops are found and measured by prototypes/playground-audio/tools/loops.py.
//   - A track without a loop is the whole piece, and begins again when it has ended.
//   - Every track is brought to the same loudness by a plain change of level, with no compression, so that
//     choosing another track does not change how loud the lobby is.
//   - MP3, because every browser reads it from one file.
//   - Suno's note of where the track comes from ("made with suno; created=...") is carried over into the MP3:
//     its terms ask that this is not removed to hide a track's origin. Only the id of the song is left out of
//     it, because the id leads to the song's page on Suno, which shows the account that made it.
// usage: node scripts/bgm.mjs [--from <folder of the WAV files>] [<id> ...]     (needs ffmpeg and ffprobe)
// With ids, only those tracks are made again; without, all of them.
import { spawnSync } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(here, '..', 'bgm')
const args = process.argv.slice(2)
const only = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--from')
const from = path.resolve(args.includes('--from') ? args[args.indexOf('--from') + 1] : path.join(here, '..', '..', 'playground-audio', 'bgm', 'candidates'))
const TARGET = -18     // LUFS, integrated: below every source, so no track is ever turned up
const CEILING = -1.5   // dBTP: the highest true peak a track may keep after the change of level
const RATE = 48000     // the sound is worked on as 32-bit floats, two channels, at this rate
const PAD = 0.1        // seconds each side of a loop's end that are a copy of the piece around its start
const RAW = ['-f', 'f32le', '-ar', String(RATE), '-ac', '2']

function run(command, list, input) {
  const done = spawnSync(command, list, { input, maxBuffer: 1 << 28 })
  if (done.status !== 0) throw new Error(`${command} failed: ${String(done.stderr).split('\n').slice(-6).join('\n')}`)
  return { stdout: done.stdout, stderr: String(done.stderr) }
}
const bytes = (sound) => Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength)
// the samples of a file: left, right, left, right ...
function decode(file) {
  const raw = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', ...RAW, '-']).stdout
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
}
// what ffmpeg's loudnorm filter measures of a sound (EBU R 128): integrated loudness and true peak
function measure(sound) {
  const log = run('ffmpeg', ['-hide_banner', '-nostats', ...RAW, '-i', '-', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], bytes(sound)).stderr
  const found = JSON.parse(log.slice(log.lastIndexOf('{'), log.lastIndexOf('}') + 1))
  return { loudness: +found.input_i, peak: +found.input_tp }
}
// the tags of a file itself (the tag of its audio stream only names the encoder)
function tagsOf(file) {
  return JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', file]).stdout).format?.tags ?? {}
}
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9))

// The piece cut for its loop (see the top of this file). The fade keeps the loudness even: its two gains are
// chosen by how much the two passages agree there (rho: 0 for unlike sounds, 1 for the same sound).
function cut(piece, { start, end, fade }) {
  const S = Math.round(start * RATE), E = Math.round(end * RATE), P = Math.round(PAD * RATE), F = Math.round(fade * RATE)
  if (!(S - P - F >= 0 && E > S + 2 * P + F && E + P <= piece.length / 2)) throw new Error(`a loop of ${start} to ${end} does not fit the piece`)
  const sound = new Float32Array((E + P) * 2)
  sound.set(piece.subarray(0, (E - P - F) * 2))
  const a0 = E - P - F, b0 = S - P - F
  let aa = 0, bb = 0, ab = 0
  for (let i = 0; i < F; i += 1) {
    const a = piece[(a0 + i) * 2] + piece[(a0 + i) * 2 + 1], b = piece[(b0 + i) * 2] + piece[(b0 + i) * 2 + 1]
    aa += a * a; bb += b * b; ab += a * b
  }
  const rho = Math.min(1, Math.max(0, ab / Math.sqrt(aa * bb || 1)))
  for (let i = 0; i < F; i += 1) {
    const u = 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / F), norm = Math.sqrt((1 - u) ** 2 + u ** 2 + 2 * rho * u * (1 - u))
    for (let c = 0; c < 2; c += 1) sound[(a0 + i) * 2 + c] = (piece[(a0 + i) * 2 + c] * (1 - u) + piece[(b0 + i) * 2 + c] * u) / norm
  }
  sound.set(piece.subarray((S - P) * 2, (S + P) * 2), (E - P) * 2)
  return sound
}
// How far the sound around `end` is from the sound around `start` in the finished file, against how loud the music
// is there (dB): what is left of a step when the playing jumps back, wherever within the margin it does.
function seam(sound, { start, end }) {
  const S = Math.round(start * RATE), E = Math.round(end * RATE), reach = Math.round(PAD * RATE) - 480
  let apart = 0, music = 0
  for (let i = -reach * 2; i < reach * 2; i += 1) { apart += (sound[E * 2 + i] - sound[S * 2 + i]) ** 2; music += sound[S * 2 + i] ** 2 }
  return db(Math.sqrt(apart / music))
}

const { groups, loops = {} } = JSON.parse(await readFile(path.join(out, 'tracks.json'), 'utf8'))
const ids = groups.flatMap((group) => group.tracks)
for (const id of [...Object.keys(loops), ...only]) if (!ids.includes(id)) throw new Error(`${id} is not a track of bgm/tracks.json`)
const sources = await readdir(from)
for (const id of only.length ? only : ids) {
  const [, slug, take] = /^(.+)-(\d)$/.exec(id)
  const source = sources.find((name) => new RegExp(`^[A-Z]${take}_${slug}\\.wav$`).test(name))
  if (!source) throw new Error(`no WAV for ${id} in ${from}`)
  const piece = decode(path.join(from, source))
  const sound = loops[id] ? cut(piece, loops[id]) : piece
  const before = measure(sound)
  const gain = Math.min(TARGET - before.loudness, CEILING - before.peak)
  const file = path.join(out, `${id}.mp3`)
  const origin = (tagsOf(path.join(from, source)).comment ?? '').split(';').map((part) => part.trim()).filter((part) => part && !/^id=/i.test(part)).join('; ')
  if (!/^made with suno/i.test(origin)) throw new Error(`${source} does not say where it comes from`)
  run('ffmpeg', ['-hide_banner', '-nostats', '-y', ...RAW, '-i', '-', '-metadata', `comment=${origin}`, '-af', `volume=${gain.toFixed(2)}dB`,
    '-c:a', 'libmp3lame', '-q:a', '4', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-id3v2_version', '3', file], bytes(sound))
  const made = decode(file)
  const after = measure(made)
  // what the file says of itself is that note and nothing else, and no id of a song
  const said = tagsOf(file)
  if (Object.keys(said).join() !== 'comment' || said.comment !== origin || /[0-9a-f]{8}-[0-9a-f]{4}-/i.test(said.comment)) throw new Error(`${id}.mp3 carries other tags than its origin: ${Object.keys(said).join(', ')}`)
  // the loop is where the list says it is: the two sides of its seam are one sound, but for what MP3 takes away
  const left = loops[id] ? seam(made, loops[id]) : null
  if (left !== null && left > -20) throw new Error(`${id}.mp3: the sound at the end of its loop is not the sound at its start (${left.toFixed(1)} dB)`)
  console.log(`${id}.mp3  ${((await stat(file)).size / 1048576).toFixed(2)} MB  ${(made.length / 2 / RATE).toFixed(2)} s  ${before.loudness.toFixed(1)} -> ${after.loudness.toFixed(1)} LUFS  peak ${after.peak.toFixed(1)} dBTP  (${gain.toFixed(2)} dB)`
    + (loops[id] ? `  loop ${loops[id].start} - ${loops[id].end} s, seam ${left.toFixed(1)} dB under the music` : '  no loop: plays to its end'))
}
