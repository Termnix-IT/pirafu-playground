// Makes the lobby's music ready for the web: bgm/<id>.mp3 for every track named in bgm/tracks.json, from the WAV
// files that are kept outside Git (prototypes/playground-audio/bgm/candidates; 制作記録.md there tells where they
// come from). A track "ocean-atelier-1" is made from the file "<letter>1_ocean-atelier.wav".
//   - Every track is brought to the same loudness by a plain change of level, with no compression, so that
//     choosing another track does not change how loud the lobby is.
//   - MP3, because every browser plays it from one file.
//   - Suno's note of where the track comes from ("made with suno; created=...") is carried over into the MP3:
//     its terms ask that this is not removed to hide a track's origin. Only the id of the song is left out of
//     it, because the id leads to the song's page on Suno, which shows the account that made it.
// usage: node scripts/bgm.mjs [--from <folder of the WAV files>]     (run from prototypes/playground-lobby; needs ffmpeg and ffprobe)
import { spawnSync } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(here, '..', 'bgm')
const args = process.argv.slice(2)
const from = path.resolve(args.includes('--from') ? args[args.indexOf('--from') + 1] : path.join(here, '..', '..', 'playground-audio', 'bgm', 'candidates'))
const TARGET = -18     // LUFS, integrated: below every source, so no track is ever turned up
const CEILING = -1.5   // dBTP: the highest true peak a track may keep after the change of level

function run(command, list) {
  const done = spawnSync(command, list, { encoding: 'utf8', maxBuffer: 1 << 26 })
  if (done.status !== 0) throw new Error(`${command} failed: ${done.stderr.split('\n').slice(-6).join('\n')}`)
  return done
}
// what ffmpeg's loudnorm filter measures of a file (EBU R 128): integrated loudness and true peak
function measure(file) {
  const log = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'loudnorm=print_format=json', '-f', 'null', '-']).stderr
  const found = JSON.parse(log.slice(log.lastIndexOf('{'), log.lastIndexOf('}') + 1))
  return { loudness: +found.input_i, peak: +found.input_tp }
}
// the tags of a file itself (the tag of its audio stream only names the encoder)
function tagsOf(file) {
  return JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', file]).stdout).format?.tags ?? {}
}

const { groups } = JSON.parse(await readFile(path.join(out, 'tracks.json'), 'utf8'))
const sources = await readdir(from)
for (const id of groups.flatMap((group) => group.tracks)) {
  const [, slug, take] = /^(.+)-(\d)$/.exec(id)
  const source = sources.find((name) => new RegExp(`^[A-Z]${take}_${slug}\\.wav$`).test(name))
  if (!source) throw new Error(`no WAV for ${id} in ${from}`)
  const before = measure(path.join(from, source))
  const gain = Math.min(TARGET - before.loudness, CEILING - before.peak)
  const file = path.join(out, `${id}.mp3`)
  const origin = (tagsOf(path.join(from, source)).comment ?? '').split(';').map((part) => part.trim()).filter((part) => part && !/^id=/i.test(part)).join('; ')
  if (!/^made with suno/i.test(origin)) throw new Error(`${source} does not say where it comes from`)
  run('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', path.join(from, source), '-map', '0:a:0', '-map_metadata', '-1', '-metadata', `comment=${origin}`, '-af', `volume=${gain.toFixed(2)}dB`,
    '-c:a', 'libmp3lame', '-q:a', '4', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-id3v2_version', '3', file])
  const after = measure(file)
  // what the file says of itself is that note and nothing else, and no id of a song
  const said = tagsOf(file)
  if (Object.keys(said).join() !== 'comment' || said.comment !== origin || /[0-9a-f]{8}-[0-9a-f]{4}-/i.test(said.comment)) throw new Error(`${id}.mp3 carries other tags than its origin: ${Object.keys(said).join(', ')}`)
  console.log(`${id}.mp3  ${((await stat(file)).size / 1048576).toFixed(2)} MB  ${before.loudness.toFixed(1)} -> ${after.loudness.toFixed(1)} LUFS  peak ${after.peak.toFixed(1)} dBTP  (${gain.toFixed(2)} dB)`)
}
