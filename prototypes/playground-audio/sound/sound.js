// The comparison of the candidate sounds of the lobby: its controls, the way in, the air around it, and the steps
// of its resident.
// tools/sound.py makes the candidates (sound/candidates/, with manifest.json). The lobby runs in the frame and
// says what happens in it (its src/cues.js, asked for with ?cues); this page plays the candidate chosen for each
// of those moments, so that a sound is heard where it would be heard, over the lobby's own music.
//
// How the sounds are played here is a sketch of how the lobby would play them:
//   - four levels: the whole, the controls, the way in, the air; a slider is squared, as the ear hears it
//   - a sound of the controls is not started again within 60 ms of itself, and no more than 6 sound at once
//   - while a track is playing, the sounds are moved to its key (they are written in B flat major)
//   - the air is two layers that never stop, mixed by the hour and the view; the terminal's is heard only beside one
//   - a step of the resident is one of the few of its set, never one of the two heard last; how loud, how high and
//     to which side is the lobby's own reckoning (its src/footsteps.js: STEP), from what the lobby says of the step
const $ = (id) => document.getElementById(id)
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props)
const SAVED = 'pirafu-sound-compare'
const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVED) ?? '{}') } catch { return {} } })()
const keep = () => { try { localStorage.setItem(SAVED, JSON.stringify(saved)) } catch { /* storage may be unavailable */ } }
saved.lobbyUrl ??= 'http://127.0.0.1:5175/'
saved.levels ??= { master: 100, sfx: 60, boot: 60, amb: 40 }
saved.boot ??= 'cinematic'
saved.layers ??= { sea: true, wind: true, hum: true }
saved.ambFollow ??= true
saved.follow ??= true
saved.memo ??= ''
saved.step ??= 'soft'
saved.stepDb ??= 0

const TIMES = [{ key: 'morning', label: '朝', hour: 7 }, { key: 'day', label: '昼', hour: 12.5 }, { key: 'evening', label: '夕方', hour: 17.5 }, { key: 'night', label: '夜', hour: 22 }]
const SCENES = [{ key: 'sky', label: '空' }, { key: 'cloud', label: '雲' }, { key: 'water', label: '水面' }]
const SET_MARK = { crystal: 'A', pop: 'B', retro: 'C' }
// the choice this page opens with: round blips for what is done often, glass for the few moments that matter
const RECOMMENDED = { nav: 'pop', open: 'crystal', close: 'pop', item: 'pop', confirm: 'crystal', change: 'pop', on: 'pop', off: 'pop', tick: 'pop', out: 'crystal', hover: 'none', camera: 'none' }
// How far the sounds are moved for each track (semitones). The five notes they use then belong to the track's key:
// B flat and E flat major take them as they are, B major a semitone up, G and D major three semitones down.
const KEY_SHIFT = {
  'ocean-atelier-1': 0, 'ocean-atelier-2': 1, 'creative-days-1': -3, 'creative-days-2': -3, 'midnight-observatory-1': 0,
  'midnight-observatory-2': 0, 'between-the-worlds-1': 1, 'between-the-worlds-2': 0, 'digital-sanctuary-1': 0, 'digital-sanctuary-2': -3,
}
// the air by the view and by the hour: the two layers in dB, and how much of the high end is let through
const AIR_SCENE = { sky: { sea: -8, wind: 0, cut: 1 }, cloud: { sea: -14, wind: -5, cut: 0.5 }, water: { sea: 0, wind: -8, cut: 1 } }
const AIR_PHASE = { morning: { sea: -2, wind: 0, cut: 6000 }, day: { sea: 0, wind: 0, cut: 8000 }, evening: { sea: -3, wind: -3, cut: 4000 }, night: { sea: -7, wind: -8, cut: 2500 } }
const TERMINALS = ['games', 'tools', 'x', 'youtube']
// a step of the resident, as the lobby reckons it (prototypes/playground-lobby/src/footsteps.js: STEP)
const STEP = { level: 0, near: 6, short: -6, vary: 1.5, rate: 0.05, feet: 0.012, aside: 0.7, voices: 4, wait: 150 }
const STEP_MARK = { soft: 'A', tap: 'B', hush: 'C' }
// when the moments of the way in come if nothing holds it up (ms), for hearing a candidate on its own
const BOOT_TIMES = { power: 60, ring: 280, name: 520, icons: 840, open: 1101, expand: 1540, land: 2200 }

let manifest = null
const view = { time: 'day', scene: 'sky' }
const lobby = { bgm: 'off', track: null, phase: 'day', scene: 'sky', area: null }

// ------------------------------------------------------------------ the lobby in the frame
let loads = 0
function lobbySrc(intro = 'off', slow = 0) {
  const base = saved.lobbyUrl.replace(/[?#].*$/, ''), hour = TIMES.find((t) => t.key === view.time).hour
  return `${base}?cues&intro=${intro}&t=${hour}&scene=${view.scene}${slow ? `&slow=${slow}` : ''}&r=${loads += 1}`
}
function showLobby(intro, slow) {
  hush('boot')
  Object.assign(lobby, { bgm: 'off', track: null, phase: view.time, scene: view.scene, area: null })
  $('lobby').src = lobbySrc(intro, slow)
  for (const b of $('times').children) b.setAttribute('aria-pressed', String(b.dataset.key === view.time))
  for (const b of $('scenes').children) b.setAttribute('aria-pressed', String(b.dataset.key === view.scene))
  showBgm(); air()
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
chips($('scenes'), SCENES, (s) => { view.scene = s.key; showLobby() })
for (const b of document.querySelectorAll('[data-intro]')) b.addEventListener('click', () => { wake(); showLobby(b.dataset.intro, +b.dataset.slow || 0) })
$('lobbyUrl').value = saved.lobbyUrl
$('lobbyUrl').addEventListener('change', (e) => { saved.lobbyUrl = e.target.value || 'http://127.0.0.1:5175/'; keep(); showLobby(); checkLobby() })
async function checkLobby() {
  // the frame cannot tell whether its page loaded, so the lobby's dev server is asked directly
  let up = true
  try { await fetch(saved.lobbyUrl, { mode: 'no-cors' }) } catch { up = false }
  $('lobbyNote').hidden = up
  $('lobbyNote').textContent = up ? '' : `ロビーの開発サーバー（${saved.lobbyUrl}）につながりません。prototypes/playground-lobby で npm run dev を実行してから、このページを読み込み直してください。音だけなら、このままでも聴けます。`
}

// ------------------------------------------------------------------ sound
// (made at once: a context that may not sound yet can still take the files apart, so nothing is late at the first press)
const ctx = new AudioContext()
const gainOf = (v) => (v / 100) ** 2
const master = new GainNode(ctx), guard = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 6, ratio: 12, attack: 0.003, release: 0.1 })
master.connect(guard).connect(ctx.destination)
const buses = Object.fromEntries(['sfx', 'boot', 'amb'].map((name) => { const g = new GainNode(ctx); g.connect(master); return [name, g] }))
const live = { sfx: new Set(), boot: new Set(), step: new Set() }
function setLevels() {
  master.gain.setTargetAtTime(gainOf(saved.levels.master), ctx.currentTime, 0.02)
  for (const name of Object.keys(buses)) buses[name].gain.setTargetAtTime(gainOf(saved.levels[name]), ctx.currentTime, 0.02)
}
const wake = () => { if (ctx.state !== 'running') ctx.resume().catch(() => {}) }
const buffers = new Map()
function sound(file) {
  if (!buffers.has(file)) {
    buffers.set(file, fetch(`./sound/candidates/${file}`).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer() }).then((data) => ctx.decodeAudioData(data)).catch(() => null))
  }
  return buffers.get(file)
}
const shift = () => (lobby.bgm === 'playing' ? KEY_SHIFT[lobby.track] ?? 0 : 0)
async function play(file, bus, at = 0) {
  wake()
  const buffer = await sound(file)
  if (!buffer) return
  const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: 2 ** (shift() / 12) }), g = new GainNode(ctx)
  src.connect(g).connect(buses[bus])
  src.start(ctx.currentTime + at)
  const voice = { src, g }
  live[bus].add(voice)
  src.onended = () => { live[bus].delete(voice); g.disconnect() }
}
function hush(bus, seconds = 0.15) {
  for (const v of live[bus]) { v.g.gain.setTargetAtTime(0, ctx.currentTime, seconds / 4); v.src.stop(ctx.currentTime + seconds) }
}
const said = (text) => { $('now').textContent = text }

// the controls
const lastAt = {}
function ui(role, byLobby) {
  const set = saved.roles[role]
  if (!set || set === 'none') return
  const now = performance.now()
  if (byLobby && (now - (lastAt[role] ?? 0) < 60 || live.sfx.size >= 6)) return
  lastAt[role] = now
  play(manifest.ui.sets[set].sounds[role].file, 'sfx')
  said(`操作の音：${manifest.ui.roles[role].label}（${manifest.ui.sets[set].title}）`)
}
// The way in. The lobby says when it begins and when the porthole opens; the sounds between and after are set by
// the clock of the sound from those two moments, because a page that is busy drawing the room says its moments
// late while what is seen keeps time. (Cutting the way in short stops them all, also those not yet begun.)
const BOOT_AFTER = { full: { power: { ring: 0.22, name: 0.46, icons: 0.78 }, open: { expand: 0.439, land: 1.099 } }, short: { power: {}, open: { land: 0.539 } } }
function boot(cue, short) {
  const kind = short ? 'short' : 'full', sounds = manifest.boot[saved.boot]?.[kind], after = BOOT_AFTER[kind][cue]
  if (!sounds || !after) return
  for (const [name, at] of [[cue, 0], ...Object.entries(after)]) if (sounds[name]) play(sounds[name].file, 'boot', at)
  said(`起動の音：${manifest.boot[saved.boot].title}`)
}
// The steps of the resident. heard: { side, stride, far, aside }, as the lobby says it (its src/stage.js).
// byLobby: the step is one of the lobby's; otherwise it is one of a walk asked for here (`turn` says of which).
const lately = [], walk = { turn: 0, timers: [] }
async function footfall(heard, byLobby, turn) {
  const chosen = saved.step, set = manifest?.step?.sets[chosen]
  if (!set) return
  // (while the page may not sound, a step of the lobby is left out, as the lobby leaves its own out: one kept for
  // later would sound with all the others at the first press)
  if (ctx.state !== 'running') { if (byLobby) return; await ctx.resume().catch(() => {}) }
  const free = Object.keys(set.sounds).filter((key) => !lately.includes(key)), key = free[Math.floor(Math.random() * free.length)]
  const asked = performance.now()
  const buffer = await sound(set.sounds[key].file)
  // (in the meantime another candidate may have been chosen, another walk asked for, or the step grown stale)
  if (!buffer || ctx.state !== 'running' || saved.step !== chosen || (byLobby ? performance.now() - asked > STEP.wait : turn !== walk.turn)) return
  lately.push(key)
  if (lately.length > 2) lately.shift()
  if (live.step.size >= STEP.voices) {
    const oldest = live.step.values().next().value
    live.step.delete(oldest)
    oldest.g.gain.setTargetAtTime(0, ctx.currentTime, 0.03 / 4)
    oldest.src.stop(ctx.currentTime + 0.03)
  }
  const spread = () => Math.random() * 2 - 1, clamp = (x, a, b) => Math.min(b, Math.max(a, x))
  const db = STEP.level + saved.stepDb + STEP.short * (1 - clamp(heard.stride, 0, 1)) + STEP.vary * spread() - 20 * Math.log10(Math.max(heard.far, STEP.near) / STEP.near)
  const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: (1 + (heard.side === 'left' ? -1 : 1) * STEP.feet) * (1 + STEP.rate * spread()) })
  const g = new GainNode(ctx, { gain: 10 ** (db / 20) }), side = new StereoPannerNode(ctx, { pan: clamp(heard.aside, -1, 1) * STEP.aside })
  src.connect(g).connect(side).connect(buses.sfx)
  src.start()
  const voice = { src, g }
  live.step.add(voice)
  src.onended = () => { live.step.delete(voice); g.disconnect(); side.disconnect() }
}
// six steps of a walk past the camera, `far` metres away, at the pace she walks at (a walk asked for before it
// ends where it is)
function stroll(far) {
  for (const timer of walk.timers) clearTimeout(timer)
  walk.turn += 1
  walk.timers = []
  const set = manifest?.step?.sets[saved.step]
  if (!manifest?.step) return
  if (set) {
    const turn = walk.turn
    walk.timers = Array.from({ length: 6 }, (_, i) => setTimeout(() => footfall({ side: i % 2 ? 'right' : 'left', stride: 1, far, aside: (i - 2.5) * 0.08 }, false, turn), i * 560))
  }
  said(set ? `足音：${set.title}（${far} m先）` : '足音：なし')
}
// the air
const layers = {}
async function startAir() {
  for (const [name, one] of Object.entries(manifest.ambient)) {
    const buffer = await sound(one.file)
    if (!buffer) continue
    const src = new AudioBufferSourceNode(ctx, { buffer, loop: true }), filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 8000, Q: 0.5 }), g = new GainNode(ctx, { gain: 0 })
    src.connect(filter).connect(g).connect(buses.amb)
    src.start()
    layers[name] = { filter, g }
  }
  air()
}
function air() {
  const scene = saved.ambFollow ? AIR_SCENE[lobby.scene] ?? AIR_SCENE.sky : { sea: 0, wind: 0, cut: 1 }
  const phase = saved.ambFollow ? AIR_PHASE[lobby.phase] ?? AIR_PHASE.day : { sea: 0, wind: 0, cut: 8000 }
  const near = TERMINALS.includes(lobby.area)
  const mix = { sea: scene.sea + phase.sea, wind: scene.wind + phase.wind, hum: near ? -4 : null }
  const cut = Math.round(phase.cut * scene.cut)
  for (const [name, layer] of Object.entries(layers)) {
    const on = saved.layers[name] && mix[name] !== null
    layer.g.gain.setTargetAtTime(on ? 10 ** (mix[name] / 20) : 0, ctx.currentTime, 0.5)
    layer.filter.frequency.setTargetAtTime(name === 'hum' ? 8000 : cut, ctx.currentTime, 0.5)
  }
  const db = (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)} dB`
  $('ambNote').textContent = `いまの配分は、海 ${db(mix.sea)}、風 ${db(mix.wind)}で、${cut} Hzより高い音を弱めています。端末の音は、ゲーム・ツール・X・YouTubeのパネルを開いている間だけ鳴ります${near ? '（いま鳴っています）' : ''}。`
}
function showBgm() {
  const s = shift()
  $('bgmNote').textContent = lobby.bgm === 'playing'
    ? `ロビーのBGMは「${lobby.track}」です。効果音は、この曲の調に合わせて${s === 0 ? 'そのままの高さで' : `半音${Math.abs(s)}つ分${s > 0 ? '高く' : '低く'}`}鳴らします。`
    : 'ロビーのBGMは止まっています。効果音は、もとの高さ（B♭メジャー）で鳴らします。'
}

// what the lobby says
addEventListener('message', (e) => {
  if (e.source !== $('lobby').contentWindow || typeof e.data?.lobbyCue !== 'string' || !manifest) return
  const name = e.data.lobbyCue, detail = e.data.detail ?? {}
  if (name === 'bgm') { Object.assign(lobby, { bgm: detail.state, track: detail.track }); showBgm(); return }
  if (name === 'sky') { Object.assign(lobby, { phase: detail.phase, scene: detail.scene }); air(); return }
  if (name === 'boot-skip') { hush('boot'); return }
  if (name === 'step') { if (saved.follow) footfall(detail, true); return }
  if (name.startsWith('boot-')) { boot(name.slice(5), detail.short); return }
  if (['open', 'nav', 'item'].includes(name)) { lobby.area = detail.area; air() }
  if (name === 'close') { lobby.area = null; air() }
  if (saved.follow && name in manifest.ui.roles) ui(name, true)
})

// ------------------------------------------------------------------ the panel
function drawRoles() {
  const sets = Object.keys(manifest.ui.sets)
  const head = `<tr><th scope="col">操作</th><th scope="col">なし</th>${sets.map((s) => `<th scope="col">${SET_MARK[s]}</th>`).join('')}</tr>`
  $('roles').innerHTML = head + Object.entries(manifest.ui.roles).map(([role, { label }]) => `<tr${RECOMMENDED[role] === 'none' ? ' class="aside"' : ''}><td>${label}</td>${['none', ...sets].map((s) => `<td><button type="button" data-role="${role}" data-set="${s}" aria-pressed="${saved.roles[role] === s}" aria-label="${label}：${s === 'none' ? '鳴らさない' : manifest.ui.sets[s].title}">${s === 'none' ? 'なし' : '▶'}</button></td>`).join('')}</tr>`).join('')
}
$('roles').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  saved.roles[b.dataset.role] = b.dataset.set
  keep(); drawRoles(); showSets()
  ui(b.dataset.role, false)
})
function showSets() {
  const same = (preset) => Object.keys(manifest.ui.roles).every((r) => saved.roles[r] === preset[r])
  for (const b of $('sets').children) b.setAttribute('aria-pressed', String(same(presetOf(b.dataset.key))))
}
const presetOf = (key) => (key === 'mix' ? RECOMMENDED : Object.fromEntries(Object.keys(manifest.ui.roles).map((r) => [r, RECOMMENDED[r] === 'none' ? 'none' : key])))
function drawBoots() {
  const list = [['none', 'なし', '起動演出は無音のままにします。'], ...Object.entries(manifest.boot).map(([key, b]) => [key, b.title, b.about])]
  $('boots').replaceChildren(...list.map(([key, title, about]) => {
    const b = el('button', { type: 'button', innerHTML: `<b>${key === 'none' ? '—' : title.charAt(0)}</b><span>${key === 'none' ? title : title.slice(2)}</span><small>${about}</small>` })
    b.setAttribute('aria-pressed', String(saved.boot === key))
    b.addEventListener('click', () => {
      saved.boot = key
      keep(); drawBoots(); hush('boot')
      // heard on its own, with its moments where they come when nothing holds the way in up
      for (const [cue, one] of Object.entries(manifest.boot[key]?.full ?? {})) play(one.file, 'boot', BOOT_TIMES[cue] / 1000)
      said(key === 'none' ? '起動の音：なし' : `起動の音：${title}`)
    })
    return b
  }))
}
function drawSteps() {
  // (candidates made before there were steps: the rest of the page works as it did)
  if (!manifest.step) { $('steps').replaceChildren(el('p', { className: 'note', textContent: '足音の候補がまだありません。prototypes/playground-audio で python tools/sound.py step を実行してから、このページを読み込み直してください。' })); return }
  const list = [['none', 'なし', '住人は音を立てずに歩きます。'], ...Object.entries(manifest.step.sets).map(([key, s]) => [key, s.title, s.about])]
  $('steps').replaceChildren(...list.map(([key, title, about]) => {
    const b = el('button', { type: 'button', innerHTML: `<b>${key === 'none' ? '—' : STEP_MARK[key] ?? title.charAt(0)}</b><span>${key === 'none' ? title : title.slice(2)}</span><small>${about}</small>` })
    b.setAttribute('aria-pressed', String(saved.step === key))
    b.addEventListener('click', () => { saved.step = key; keep(); drawSteps(); stroll(7) })
    return b
  }))
}
{
  const shown = $('stepDb').parentElement.querySelector('output'), show = () => { shown.textContent = `${saved.stepDb > 0 ? '+' : saved.stepDb < 0 ? '−' : '±'}${Math.abs(saved.stepDb)}` }
  $('stepDb').value = saved.stepDb
  show()
  $('stepDb').addEventListener('input', () => { saved.stepDb = +$('stepDb').value; show(); keep() })
  $('stepDb').addEventListener('change', () => stroll(7))
  $('stepNear').addEventListener('click', () => stroll(7))
  $('stepFar').addEventListener('click', () => stroll(15))
}
for (const [id, name] of [['master', 'master'], ['sfxLevel', 'sfx'], ['bootLevel', 'boot'], ['ambLevel', 'amb']]) {
  const shown = $(id).parentElement.querySelector('output')
  $(id).value = saved.levels[name]
  shown.textContent = saved.levels[name]
  $(id).addEventListener('input', () => { saved.levels[name] = +$(id).value; shown.textContent = saved.levels[name]; keep(); setLevels(); wake() })
}
// (the level of the controls is heard when the slider is let go, not all the way along it)
$('sfxLevel').addEventListener('change', () => ui('change', false))
$('follow').checked = saved.follow
$('follow').addEventListener('change', () => { saved.follow = $('follow').checked; keep() })
$('ambFollow').checked = saved.ambFollow
$('ambFollow').addEventListener('change', () => { saved.ambFollow = $('ambFollow').checked; keep(); air(); wake() })
$('burst').addEventListener('click', () => { for (let i = 0; i < 5; i += 1) setTimeout(() => ui('nav', true), i * 110) })
$('memo').value = saved.memo
$('memo').addEventListener('input', () => { saved.memo = $('memo').value; keep() })
$('export').addEventListener('click', async () => {
  const name = (s) => (s === 'none' ? 'なし' : manifest.ui.sets[s].title)
  const text = [
    '操作の音', ...Object.entries(manifest.ui.roles).map(([role, { label }]) => `  ${label}：${name(saved.roles[role])}`),
    `起動の音：${saved.boot === 'none' ? 'なし' : manifest.boot[saved.boot].title}`,
    `環境の音：${Object.entries(manifest.ambient).filter(([key]) => saved.layers[key]).map(([, a]) => a.title).join('・') || 'なし'}（時間帯と景色に合わせて変える：${saved.ambFollow ? 'する' : 'しない'}）`,
    manifest.step ? `足音：${saved.step === 'none' ? 'なし' : manifest.step.sets[saved.step].title}（大きさ ${saved.stepDb > 0 ? '+' : ''}${saved.stepDb} dB）` : '',
    `音量：全体 ${saved.levels.master}、操作 ${saved.levels.sfx}、起動 ${saved.levels.boot}、環境 ${saved.levels.amb}`,
    saved.memo ? `メモ：${saved.memo}` : '',
  ].filter(Boolean).join('\n')
  try { await navigator.clipboard.writeText(text); $('exported').textContent = 'コピーしました。' } catch { $('exported').textContent = 'コピーできませんでした。'; $('memo').value = text }
})
addEventListener('pointerdown', wake, true)
addEventListener('keydown', wake, true)

async function load() {
  manifest = await fetch('./sound/candidates/manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)
  if (!manifest?.ui || !manifest.boot || !manifest.ambient) {
    said('候補の音がまだありません。prototypes/playground-audio で python tools/sound.py を実行してから、このページを読み込み直してください。')
    return
  }
  saved.roles = { ...RECOMMENDED, ...saved.roles }
  if (saved.boot !== 'none' && !manifest.boot[saved.boot]) saved.boot = 'cinematic'
  if (saved.step !== 'none' && manifest.step && !manifest.step.sets[saved.step]) saved.step = 'soft'
  chips($('sets'), [{ key: 'mix', label: 'おすすめの組み合わせ' }, ...Object.entries(manifest.ui.sets).map(([key, s]) => ({ key, label: s.title }))], (s) => { saved.roles = { ...presetOf(s.key) }; keep(); drawRoles(); showSets() })
  drawRoles(); showSets(); drawBoots(); drawSteps()
  $('layers').replaceChildren(...Object.entries(manifest.ambient).map(([key, a]) => {
    const box = el('input', { type: 'checkbox', checked: !!saved.layers[key] })
    box.addEventListener('change', () => { saved.layers[key] = box.checked; keep(); air(); wake() })
    const label = el('label', { title: a.about })
    label.append(box, a.title)
    return label
  }))
  setLevels()
  // every sound of the controls and of the way in is taken apart now, so that none is late when it is asked for
  for (const set of Object.values(manifest.ui.sets)) for (const one of Object.values(set.sounds)) sound(one.file)
  for (const b of Object.values(manifest.boot)) for (const kind of ['full', 'short']) for (const one of Object.values(b[kind])) sound(one.file)
  for (const set of Object.values(manifest.step?.sets ?? {})) for (const one of Object.values(set.sounds)) sound(one.file)
  startAir()
}
// what is sounding, for looking at from the console
window.soundProbe = () => ({ context: ctx.state, sfx: live.sfx.size, boot: live.boot.size, air: Object.fromEntries(Object.entries(layers).map(([k, l]) => [k, +l.g.gain.value.toFixed(3)])) })
showLobby()
checkLobby()
load()
