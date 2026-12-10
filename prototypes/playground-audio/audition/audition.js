// The audition page: plays the BGM candidates over the lobby, so that a piece is judged with the picture it is for.
// A tool for development only; nothing of it is built into the site.
//
//   bgm/generation.json     the record of every candidate (written by hand as pieces are made)
//   bgm/candidates/<file>   the audio, kept out of Git
//   analysis/<id>.json      what tools/analyze.py measured, with the picture of the waveform
//   bgm/candidates/sources.json   each piece's page on Suno, kept out of Git with the audio: a song that is not
//                           published there can still be played by anyone who has its link
//
// The lobby runs in a frame from its own dev server and is steered by its checking URL (?t= ?intro= ?ui=) and
// its routes (#/games ...): the lobby's code is not touched. Sound never starts by itself.
const $ = (id) => document.getElementById(id)
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...kids)
  return node
}
const named = (t) => [t.id, t.title].join('　')
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// ------------------------------------------------------------------ the lobby in the frame
// the hours are the ones the lobby's own settings use for 朝・昼・夕方・夜
const TIMES = [{ key: 'morning', label: '朝', hour: 7.6 }, { key: 'noon', label: '昼', hour: 12.5 }, { key: 'evening', label: '夕方', hour: 18.2 }, { key: 'night', label: '夜', hour: 22 }]
const SCREENS = [
  { key: 'lobby', label: 'ロビー', hash: '#/' },
  { key: 'sea', label: '海と空だけ', hash: '#/', query: '&ui=hidden' },
  { key: 'games', label: 'ゲームの端末', hash: '#/games' },
  { key: 'tools', label: 'ツールの端末', hash: '#/tools' },
  { key: 'x', label: 'Xの端末', hash: '#/x' },
  { key: 'youtube', label: 'YouTubeの端末', hash: '#/youtube' },
  { key: 'work', label: '作品の詳細', hash: '#/games/dopasweeper' },
  { key: 'settings', label: '設定', hash: '#/settings' },
]
const SAVED = 'pirafu-bgm-audition'
const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVED) ?? '{}') } catch { return {} } })()
const keep = () => { try { localStorage.setItem(SAVED, JSON.stringify(saved)) } catch { /* storage may be unavailable */ } }
saved.scores ??= {}
saved.lobbyUrl ??= 'http://127.0.0.1:5175/'
const view = { time: 'noon', screen: 'lobby' }

function lobbySrc(intro = 'off') {
  const time = TIMES.find((t) => t.key === view.time), screen = SCREENS.find((s) => s.key === view.screen)
  const base = saved.lobbyUrl.replace(/[?#].*$/, '')
  // the whole intro plays only on the way into the lobby itself, so it is asked for without a route.
  // (bgm=off: the lobby's own music stays silent under the track that is being listened to here)
  return intro === 'off' ? `${base}?bgm=off&intro=off&t=${time.hour}${screen.query ?? ''}${screen.hash}` : `${base}?bgm=off&intro=${intro}&t=${time.hour}`
}
function showLobby(intro) {
  $('lobby').src = lobbySrc(intro)   // a change of the route alone does not reload the frame
  for (const b of $('times').children) b.setAttribute('aria-pressed', String(b.dataset.key === view.time))
  for (const b of $('screens').children) b.setAttribute('aria-pressed', String(b.dataset.key === view.screen))
}
function chips(host, list, pick) {
  host.replaceChildren(...list.map((item) => {
    const b = el('button', { type: 'button', textContent: item.label })
    b.dataset.key = item.key
    b.addEventListener('click', () => pick(item))
    return b
  }))
}
chips($('times'), TIMES, (t) => { view.time = t.key; showLobby() })
chips($('screens'), SCREENS, (s) => { view.screen = s.key; showLobby() })
$('lobbyUrl').value = saved.lobbyUrl
$('lobbyUrl').addEventListener('change', (e) => { saved.lobbyUrl = e.target.value || 'http://127.0.0.1:5175/'; keep(); showLobby(); checkLobby() })
async function checkLobby() {
  // the frame cannot tell whether its page loaded, so the lobby's dev server is asked directly
  let up = true
  try { await fetch(saved.lobbyUrl, { mode: 'no-cors' }) } catch { up = false }
  $('lobbyNote').hidden = up
  $('lobbyNote').textContent = up ? '' : `ロビーの開発サーバー（${saved.lobbyUrl}）につながりません。prototypes/playground-lobby で npm run dev を実行してから、このページを読み込み直してください。曲だけなら、このままでも聴けます。`
}

// ------------------------------------------------------------------ the candidates
const CRITERIA = [
  { key: 'world', label: '世界観との調和', max: 25 },
  { key: 'melody', label: 'メロディーと独創性', max: 20 },
  { key: 'comfort', label: 'ロビーBGMとしての快適さ', max: 20 },
  { key: 'loop', label: 'ループへの適性', max: 15 },
  { key: 'arrange', label: '時間帯別アレンジへの展開性', max: 10 },
  { key: 'mix', label: '音質・ミックス', max: 10 },
]
let tracks = [], directions = []
const json = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)

async function load() {
  const [record, sources] = await Promise.all([json('bgm/generation.json'), json('bgm/candidates/sources.json')])
  if (!record) { $('tracks').replaceChildren(el('p', { className: 'empty', textContent: '記録（bgm/generation.json）がまだありません。' })); return }
  directions = record.directions ?? []
  tracks = await Promise.all((record.tracks ?? []).map(async (t) => {
    const analysis = t.file ? await json(`analysis/${t.id}.json`) : null
    return { ...t, ...sources?.[t.id], analysis, url: t.file ? `bgm/candidates/${encodeURIComponent(t.file)}` : null }
  }))
  listTracks()
  ranking()
}
const directionOf = (t) => directions.find((d) => d.key === t.direction)
function tempoOf(t) {
  // a slow piece is easily read at twice its speed, so the candidate that agrees with the tempo asked for is taken
  const cands = t.analysis?.tempo?.candidates ?? [], target = directionOf(t)?.targetBpm
  return (target ? cands.find((c) => Math.abs(c.bpm - target) / target < 0.04) : null)?.bpm ?? cands[0]?.bpm
}
function meta(t) {
  if (!t.file) return '音源はまだ手元にありません（Sunoで聴けます）'
  if (!t.analysis) return 'まだ解析していません'
  const a = t.analysis
  return [clock(a.format.duration), a.loudness ? `${a.loudness.integratedLufs.toFixed(1)} LUFS` : null, tempoOf(t) ? `約${Math.round(tempoOf(t))} BPM` : null].filter(Boolean).join('　')
}
function listTracks() {
  const groups = directions.length ? directions : [{ key: '', name: '' }]
  // what was made to check a method (direction.reference) is not a candidate: it gets a heading of its own
  const firstReference = groups.find((d) => d.reference)
  $('tracks').replaceChildren(...groups.flatMap((d) => {
    const mine = tracks.filter((t) => !d.key || t.direction === d.key)
    const group = el('div', { className: d.reference ? 'group reference' : 'group' })
    if (d.key) group.append(el('h3', { textContent: `${d.key} — ${d.name}` }), el('p', { textContent: d.summary ?? '' }))
    if (!mine.length) group.append(el('p', { className: 'empty', textContent: 'まだ曲がありません。' }))
    for (const t of mine) {
      const b = el('button', { type: 'button', className: t.file ? 'track' : 'track missing' },
        el('span', { className: 'id', textContent: t.id }), el('span', { textContent: t.title }), el('span', { className: 'meta', textContent: meta(t) }),
        el('span', { className: 'state' }))
      b.dataset.id = t.id
      b.setAttribute('aria-pressed', 'false')
      b.addEventListener('click', () => select(t, true))
      group.append(b)
    }
    return d === firstReference ? [el('h2', { className: 'apart', textContent: '検証用の音源' }), group] : [group]
  }))
}

// ------------------------------------------------------------------ sound
// Every piece is decoded into memory and played from there, so that a loop can be cut to the sample. A decoded
// piece is large (four minutes of stereo is about 85 MB), so only the last three are kept.
let ctx = null, master = null
const buffers = new Map()
let current = null, voice = null, playing = false, pausedAt = 0, loop = { kind: 'off' }, timer = 0, loading = 0
const TARGET_LUFS = -18

function audio() {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = +$('volume').value
    master.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') ctx.resume()
  return ctx
}
async function bufferOf(t) {
  if (buffers.has(t.id)) return buffers.get(t.id)
  const data = await fetch(t.url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer() })
  const buffer = await audio().decodeAudioData(data)
  buffers.set(t.id, buffer)
  for (const id of [...buffers.keys()].slice(0, -3)) buffers.delete(id)
  return buffer
}
function gainOf(t) {
  const l = t.analysis?.loudness
  if (!$('match').checked || !l) return 1
  // never past the point where the loudest moment would clip
  return 10 ** (Math.min(TARGET_LUFS - l.integratedLufs, -1 - l.truePeakDbtp) / 20)
}
const span = () => (loop.kind === 'off' ? null : { start: loop.start ?? 0, end: loop.end ?? buffers.get(current.id).duration })
function position() {
  if (!current) return 0
  if (!playing || !voice) return pausedAt
  let pos = voice.offset + (ctx.currentTime - voice.at)
  const s = span()
  if (s && voice.native && pos >= s.end) pos = s.start + ((pos - s.start) % (s.end - s.start))
  return Math.min(pos, buffers.get(current.id)?.duration ?? pos)
}
function start(buffer, from, fadeIn, at = ctx.currentTime) {
  const s = span(), fade = +$('fade').value
  const source = ctx.createBufferSource(), gain = ctx.createGain()
  source.buffer = buffer
  // with no crossfade the browser loops on the sample; with one, the next pass is started by hand (see tick)
  const native = Boolean(s) && fade === 0
  if (native) { source.loop = true; source.loopStart = s.start; source.loopEnd = s.end }
  const level = gainOf(current)
  gain.gain.setValueAtTime(fadeIn ? 0 : level, at)
  if (fadeIn) gain.gain.linearRampToValueAtTime(level, at + fadeIn)
  source.connect(gain).connect(master)
  source.start(at, Math.max(0, Math.min(from, buffer.duration - 0.01)))
  const v = { source, gain, at, offset: from, native, next: false }
  source.onended = () => { if (voice === v && playing) { playing = false; pausedAt = loop.kind === 'off' ? 0 : position(); sync() } }
  return v
}
function release(v, fade = 0.05) {
  if (!v) return
  const now = ctx.currentTime
  v.source.onended = null
  v.gain.gain.cancelScheduledValues(now)
  v.gain.gain.setValueAtTime(v.gain.gain.value, now)
  v.gain.gain.linearRampToValueAtTime(0, now + fade)
  v.source.stop(now + fade + 0.02)
}
async function play(from = pausedAt, fadeIn = 0.05) {
  if (!current?.url) return
  const mine = ++loading
  $('now').textContent = `${named(current)}（読み込んでいます）`
  let buffer
  try { buffer = await bufferOf(current) } catch { $('now').textContent = `${current.id} の音源を読み込めませんでした（bgm/candidates/${current.file}）。`; return }
  if (mine !== loading) return
  audio()
  release(voice, fadeIn)
  voice = start(buffer, from % buffer.duration, fadeIn)
  playing = true
  $('seek').max = buffer.duration
  sync()
}
function pause() {
  if (!playing) return
  pausedAt = position()
  release(voice)
  voice = null
  playing = false
  sync()
}
function tick() {
  if (!current) return
  const pos = position(), total = buffers.get(current.id)?.duration ?? current.analysis?.format.duration ?? 0
  if (document.activeElement !== $('seek') || !$('seek').matches(':active')) $('seek').value = pos
  $('time').textContent = `${clock(pos)} / ${clock(total)}`
  // a loop with a crossfade: a little before the end the next pass starts under the one that is ending
  const s = span(), fade = +$('fade').value
  if (playing && voice && s && !voice.native && !voice.next && s.end - pos < fade + 0.25) {
    voice.next = true
    const at = ctx.currentTime + Math.max(0, s.end - fade - pos), old = voice
    const next = start(buffers.get(current.id), s.start, fade, at)
    old.source.onended = null
    old.gain.gain.setValueAtTime(old.gain.gain.value, at)
    old.gain.gain.linearRampToValueAtTime(0, at + fade)
    old.source.stop(at + fade + 0.02)
    // the position is read from the ending pass until the new one has begun
    clearTimeout(timer)
    timer = setTimeout(() => { if (voice === old) voice = next }, Math.max(0, (at - ctx.currentTime) * 1000))
  }
}
setInterval(tick, 100)

function sync() {
  for (const id of ['play', 'seek', 'intro']) $(id).disabled = !current?.url
  $('play').textContent = playing ? '一時停止' : '再生'   // the position is kept, so it is a pause
  $('seam').disabled = !current?.url || loop.kind === 'off'
  $('loopHint').hidden = Boolean(current)
  if (current && !playing) $('now').textContent = named(current)
  if (current && playing) $('now').textContent = `再生中：${named(current)}`
  for (const b of document.querySelectorAll('.track')) {
    const mine = b.dataset.id === current?.id
    b.setAttribute('aria-pressed', String(mine))
    b.querySelector('.state').textContent = !mine ? '' : playing ? '再生中' : '選択中'   // told in words, not by the colour alone
  }
}

function loopChoices() {
  const cands = current?.analysis?.loop?.candidates ?? []
  const list = [{ key: 'off', label: '一度だけ' }, { key: 'whole', label: '曲全体' },
    ...cands.map((c, i) => ({ key: `c${i}`, label: `候補${i + 1}（${clock(c.startSec)}〜${clock(c.endSec)}）`, start: c.startSec, end: c.endSec }))]
  if (!list.some((l) => l.key === loop.kind)) loop = { kind: 'off' }
  chips($('loops'), list, (l) => { loop = { kind: l.key, start: l.start, end: l.end }; loopChoices(); restart() })
  for (const b of $('loops').children) {
    b.setAttribute('aria-pressed', String(b.dataset.key === loop.kind))
    b.disabled = !current?.url   // shown before a piece is chosen too, so that the player keeps its height
  }
  const total = current?.analysis?.format.duration
  $('marks').replaceChildren(...(total ? cands.map((c, i) => {
    const mark = el('span', { title: `ループの候補${i + 1}` })
    mark.style.left = `${100 * c.startSec / total}%`
    mark.style.width = `${100 * (c.endSec - c.startSec) / total}%`
    mark.hidden = loop.kind !== `c${i}`
    return mark
  }) : []))
  sync()
}
function restart() { if (playing) play(position(), 0.05) }

function select(t, andPlay) {
  const from = $('keep').checked && current ? position() : 0
  current = t
  pausedAt = from
  const wave = t.analysis?.pictures?.wave
  $('wave').hidden = !wave
  if (wave) $('wave').src = `analysis/${wave}`
  $('seek').max = t.analysis?.format.duration ?? 1
  loopChoices()
  detail()
  if (andPlay && t.url) play(from, 0.4)
  else { if (playing) pause(); sync() }
}

$('play').addEventListener('click', () => (playing ? pause() : play()))
$('seek').addEventListener('input', (e) => { pausedAt = +e.target.value; if (playing) play(pausedAt, 0.03) })
$('volume').addEventListener('input', (e) => { if (master) master.gain.value = +e.target.value })
$('match').addEventListener('change', restart)
$('fade').addEventListener('change', restart)
$('seam').addEventListener('click', () => { const s = span(); if (s) play(Math.max(s.start, s.end - 8), 0.05) })
$('intro').addEventListener('click', () => {
  // the piece from its first note, as a visitor arriving would hear it, with the whole intro
  view.screen = 'lobby'
  showLobby('full')
  if (current?.url) play(0, 0.05)
})
addEventListener('keydown', (e) => {
  // a control that is being used keeps its own keys: typing, the space on a button, the arrows on a slider
  const on = e.target
  if (on.matches('textarea, select, input:not([type="range"]):not([type="checkbox"])')) return
  if (e.code === 'Space' && on.matches('button, input')) return
  if (e.code.startsWith('Arrow') && on.matches('input[type="range"]')) return
  const playable = tracks.filter((t) => t.url), i = playable.indexOf(current)
  if (e.code === 'Space' && current) { e.preventDefault(); if (playing) pause(); else play() }
  else if (e.code === 'ArrowRight' && current) { e.preventDefault(); play(position() + 5, 0.03) }
  else if (e.code === 'ArrowLeft' && current) { e.preventDefault(); play(Math.max(0, position() - 5), 0.03) }
  else if (e.code === 'ArrowDown' && playable.length) { e.preventDefault(); select(playable[(i + 1) % playable.length], playing) }
  else if (e.code === 'ArrowUp' && playable.length) { e.preventDefault(); select(playable[(i - 1 + playable.length) % playable.length], playing) }
})

// ------------------------------------------------------------------ what is known of the chosen piece, and the listener's own marks
function detail() {
  const t = current, a = t.analysis
  $('detail').hidden = false
  $('detailTitle').textContent = named(t)
  // what bears on the choice comes first; what the file is and how it was got folds away under it
  const facts = [], sourceFacts = []
  const into = (list) => (name, value) => { if (value !== null && value !== undefined && value !== '') list.push(el('dt', { textContent: name }), el('dd', { textContent: value })) }
  const fact = into(facts), sourceFact = into(sourceFacts)
  const direction = directionOf(t)
  fact('方向性', direction ? [direction.name, direction.role ? `想定：${direction.role}` : null].filter(Boolean).join('　') : null)
  fact('ねらい', direction?.concept)
  if (a) {
    fact('推定テンポ', tempoOf(t) ? `約${Math.round(tempoOf(t))} BPM${direction?.targetBpm ? `（指定は${direction.targetBpm} BPM）` : ''}` : null)
    if (a.loudness) fact('音の大きさ', `${a.loudness.integratedLufs.toFixed(1)} LUFS、幅 ${a.loudness.rangeLu.toFixed(1)} LU、ピーク ${a.loudness.truePeakDbtp.toFixed(1)} dBTP`)
    fact('終わり方', a.levels.endsInFade ? '音がだんだん小さくなって終わる（フェードか残響）' : 'フェードせずに終わる')
    fact('頭と終わりの無音', `頭 ${a.levels.silenceHeadSec} 秒、終わり ${a.levels.silenceTailSec} 秒`)
    sourceFact('長さ', `${clock(a.format.duration)}（${a.format.codec}、${a.format.sampleRate / 1000} kHz、${(a.format.bytes / 1048576).toFixed(1)} MB）`)
  }
  sourceFact('取得', t.download ? `${t.download.status}：${t.download.plan}プラン、${t.download.format}` : null)
  sourceFact('元にした音', t.source)
  sourceFact('扱い', t.use)
  $('facts').replaceChildren(...facts)
  $('sourceFacts').replaceChildren(...sourceFacts)
  $('analysisNote').textContent = t.analysisNote ?? ''
  $('links').replaceChildren(...(t.sunoUrl ? [el('a', { href: t.sunoUrl, target: '_blank', rel: 'noopener', textContent: 'Sunoでこの曲を開く（新しいタブ）' })] : []))
  const mine = saved.scores[t.id] ??= {}
  $('scores').replaceChildren(...CRITERIA.flatMap((c) => {
    const input = el('input', { type: 'number', min: 0, max: c.max, step: 1, value: mine[c.key] ?? '', id: `score-${c.key}` })
    input.addEventListener('input', () => {
      if (input.value === '') delete mine[c.key]
      else mine[c.key] = Math.max(0, Math.min(c.max, +input.value))
      keep(); ranking()
    })
    return [el('label', { htmlFor: `score-${c.key}`, textContent: c.label }), input, el('span', { className: 'max', textContent: `/ ${c.max}` })]
  }))
  $('memo').value = mine.memo ?? ''
}
$('memo').addEventListener('input', (e) => { if (current) { (saved.scores[current.id] ??= {}).memo = e.target.value; keep() } })
const totalOf = (id) => CRITERIA.reduce((sum, c) => sum + (saved.scores[id]?.[c.key] ?? 0), 0)
const scored = (id) => CRITERIA.some((c) => saved.scores[id]?.[c.key] !== undefined)
function ranking() {
  const rows = tracks.filter((t) => scored(t.id)).sort((a, b) => totalOf(b.id) - totalOf(a.id))
  $('ranking').replaceChildren(el('tr', {}, el('th', { textContent: '曲' }), el('th', { textContent: '合計（100点）' })),
    ...(rows.length ? rows.map((t) => el('tr', {}, el('td', { textContent: named(t) }), el('td', { textContent: String(totalOf(t.id)) })))
      : [el('tr', {}, el('td', { colSpan: 2, textContent: '点数を入れた曲が、合計点の高い順に並びます。' }))]))
}
$('export').addEventListener('click', async () => {
  const out = tracks.filter((t) => scored(t.id) || saved.scores[t.id]?.memo).map((t) => ({ id: t.id, title: t.title, total: totalOf(t.id), ...saved.scores[t.id] }))
  const text = JSON.stringify(out, null, 1)
  try { await navigator.clipboard.writeText(text); $('exported').textContent = `${out.length}曲ぶんをコピーしました。` } catch { $('exported').textContent = 'コピーできませんでした。' }
})

showLobby()
checkLobby()
loopChoices()
load()
