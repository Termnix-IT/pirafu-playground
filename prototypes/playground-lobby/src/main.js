// Entry point of the lobby prototype: the web UI, its routes, settings and the backdrop. The 3D side lives in
// stage.js and is loaded after the UI is on screen; the lobby is usable without it.
//
// Routes are kept in the hash:  #/  (lobby)   #/games  #/tools  (an area, with #/<area>/<work id> for one work)
// #/x  #/youtube  (a note on the maker's account there, with the way out)   #/profile   #/updates   #/settings.
// #/lab and #/media were areas of the dock once; their addresses still open. Every work can be opened from a link alone.
//
// Where each piece of state lives:
//   URL (shareable)            the open area and work
//   localStorage (kept)        settings: scene, time of day, display mode, quality, the resident, UI background, motion, and the
//                              sound (the music, its track, the sounds of the controls and the air: on or off, and
//                              their levels)
//   sessionStorage (this tab)  the topic on show, whether its turning is paused, the quality the automatic choice settled on
//   memory (this page)         the camera, the loaded 3D space, whether the UI is hidden
//
// For checking screens the query accepts  ?t=<hour 0-24>  ?scene=sky|cloud|water  ?quality=<level>  ?ui=hidden
// ?bgm=off  ?sound=off  (the music alone, or every sound) and overrides the saved settings;  ?bgm=seam  makes each
// track begin 8 seconds before its loop goes round (for hearing the seam);  ?debug  exposes the renderer;  ?shoot
// is used by scripts/render-stills.mjs.
import '@fontsource/sora/400.css'
import '@fontsource/sora/500.css'
import '@fontsource/sora/600.css'
import './style.css'
import BGM from '../bgm/tracks.json'
import SOUNDS from '../sound/sounds.json'
import { createAir } from './ambient.js'
import { createAudio } from './audio.js'
import { createBgm } from './bgm.js'
import { cue, onCue } from './cues.js'
import { frame, redrawFrames } from './frame.js'
import { icon, MARK } from './icons.js'
import { intro } from './intro.js'
import { createSfx } from './sfx.js'
import { createFootsteps } from './footsteps.js'
import { readPrefs } from './prefs.js'
import { createTopics } from './topics.js'
import { STILL, stillSize } from './view.js'

const $ = (id) => document.getElementById(id)
const root = document.documentElement
const BASE_URL = import.meta.env.BASE_URL
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pad = (n) => String(n).padStart(2, '0')
// (the storage is named, not handed over: where it is blocked, even reaching for it throws)
const store = (area, key, value) => { try { if (value === undefined) return window[area].getItem(key); window[area].setItem(key, value) } catch { /* storage may be unavailable */ } return null }

// The portal: the list of works, and the page of each work with its whole description, pictures and tags.
// Published under /lobby/ it is the top of the same site; served on its own it is the public one.
const PORTAL = BASE_URL === '/lobby/' ? '/' : 'https://pirafu2411.pages.dev/'

// The works, the topics and the history. Without them there is no lobby to show: the page then says so, and offers
// to try again or to go to the list of works, which does not need them.
const DATA = await fetch(BASE_URL + 'assets/lobby.json', { signal: AbortSignal.timeout(20000) })
  .then((r) => { if (!r.ok) throw new Error(`lobby.json: ${r.status}`); return r.json() })
  .then((data) => { if (![data?.works, data?.topics, data?.updates].every(Array.isArray)) throw new Error('lobby.json: not the data of the lobby'); return data })
  .catch((err) => { showBroken(); throw err })
function showBroken() {
  intro?.leave()
  root.dataset.ready = ''
  $('ui').innerHTML = `<main class="broken"><h1 id="brokenTitle" tabindex="-1">ロビーを読み込めませんでした</h1>
    <p>通信の状態を確かめてから、もう一度読み込んでください。作品は一覧からも開けます。</p>
    <p class="broken-do"><button class="btn primary big" type="button" id="reload">もう一度読み込む</button><a class="btn big" href="${PORTAL}">作品の一覧</a></p></main>`
  $('reload').addEventListener('click', () => location.reload())
  $('brokenTitle').focus()
}
const WORKS = DATA.works

// The pictures of the dock's entries: drawn for the lobby, kept in art/nav-icons and made ready for the web by
// scripts/nav-icons.mjs.
const ART = import.meta.glob('./nav-icons/*.webp', { eager: true, query: '?url', import: 'default' })
// The Japanese font is large (hundreds of @font-face rules). It is fetched after the first paint, like on the portal.
import('./fonts-ja.js')

// The entries of the dock. Games and Tools are areas of works, each tied to one terminal of the 3D room.
// X and YouTube are the maker's accounts on those services. Their entries in the dock are plain links that open
// the service in a new tab; their terminals in the room open a short note first (the pages #/x and #/youtube),
// from which the same link leads out.
const HANDLE = 'Pirafu2411'
const AREAS = [
  { key: 'games', label: 'ゲーム', term: 'game', empty: 'まだ何もありません。ゲームができたら、ここに並びます。' },
  { key: 'tools', label: 'ツール', term: 'tool', empty: 'まだ何もありません。ツールやアプリができたら、ここに並びます。' },
  { key: 'x', label: 'X', term: 'experiment', out: `https://x.com/${HANDLE}`, cap: 'Xのアカウント', lead: '作ったものの告知や、作っている途中のことを書いています。', go: 'Xをひらく' },
  { key: 'youtube', label: 'YouTube', term: 'media', out: `https://www.youtube.com/@${HANDLE}`, cap: 'YouTubeのチャンネル', lead: 'まだ動画はありません。ゲームや個人開発の動画をこれから出していきます。', go: 'YouTubeをひらく' },
  { key: 'profile', label: 'プロフィール' },
  { key: 'settings', label: '設定' },
]
// Pages that open as a sheet but have no entry of their own in the dock. Lab and Media stood in the dock until
// X and YouTube took their places: the data contract has no category that maps to them yet, so they have always
// been empty, and their addresses keep opening the same (empty) lists for links that still point at them.
const PAGES = [...AREAS, { key: 'updates', label: '更新履歴', under: 'profile' },
  { key: 'lab', label: 'ラボ', empty: 'まだ何もありません。実験や試作ができたら、ここに並びます。' },
  { key: 'media', label: 'メディア', empty: 'まだ何もありません。映像や画像の作品ができたら、ここに並びます。' }]
const PAGE = Object.fromEntries(PAGES.map((a) => [a.key, a]))
const TERMINALS = AREAS.filter((a) => a.term)
const worksIn = (key) => WORKS.filter((w) => w.area === key)
const hrefOf = (work) => `#/${work.area}/${work.id}`

const SCENES = [{ key: 'sky', label: '空' }, { key: 'cloud', label: '雲' }, { key: 'water', label: '水面' }]
const TIMES = [{ key: 'auto', label: 'いまの時刻' }, { key: 'morning', label: '朝', hour: 7.6 }, { key: 'noon', label: '昼', hour: 12.5 }, { key: 'evening', label: '夕方', hour: 18.2 }, { key: 'night', label: '夜', hour: 22 }]
const QUALITIES = [
  { key: 'auto', label: '自動', about: 'この端末の性能に合わせて選びます。' },
  { key: 'high', label: '高品質', about: '映り込み、影、ガラスの屈折を細かく描きます。' },
  { key: 'standard', label: '標準', about: '解像度と影の細かさを少し抑えます。' },
  { key: 'low', label: '軽量', about: '映り込みを粗くし、屈折と光のにじみを省きます。' },
  { key: 'still', label: '静止画', about: '3Dを動かさず、同じ構図の画像を背景にします。' },
]
const VIEWS = [{ key: 'auto', label: '自動' }, { key: 'room', label: '3D空間' }, { key: 'sky', label: '空だけ' }]
const MOTIONS = [{ key: 'system', label: '端末の設定に合わせる' }, { key: 'reduce', label: '減らす' }]
// The music. bgm/tracks.json names the tracks in the groups the settings show them in (two takes of each of five
// pieces) and the loop of each: the moments its playing goes back from and to. Their files are made by
// scripts/bgm.mjs, which cuts each for its loop, and bundled from bgm/.
const TUNES = import.meta.glob('../bgm/*.mp3', { eager: true, query: '?url', import: 'default' })
const TRACKS = BGM.groups.flatMap((g) => g.tracks.map((id, i) => ({ id, title: `${g.name} ${i + 1}` })))
// The short sounds and the air. sound/sounds.json names them; their files are made by scripts/sound.mjs and
// bundled from sound/.
const NOISES = import.meta.glob('../sound/*.mp3', { eager: true, query: '?url', import: 'default' })
const LINKS = [
  { label: '作品の一覧', href: PORTAL },
  { label: '更新履歴', href: '#/updates' },
  { label: 'GitHub', href: 'https://github.com/Termnix-IT' },
]

// ------------------------------------------------------------------ settings
const STORE = 'pirafu-lobby-prefs'
// How the lobby sounds to somebody who has never changed anything. The sounds of the controls and of the way in are
// on, quietly; the music and the air wait to be turned on. (`volume` is the level of the music.)
const SOUND = { bgm: 'off', sfx: 'on', air: 'off', mute: 'off', away: 'stop', volMaster: 100, volume: 60, volSfx: 60, volAir: 40 }
const LEVELS = ['volMaster', 'volume', 'volSfx', 'volAir']
// The resident of the room: whether she is there, and whether she strolls from place to place.
const RESIDENT = { resident: 'on', roam: 'on' }
const keysOf = (options) => options.map((o) => o.key), ONOFF = ['on', 'off']
const prefs = readPrefs(store('localStorage', STORE), { scene: 'sky', time: 'auto', view: 'auto', quality: 'auto', opaque: false, motion: 'system', track: BGM.default, ...RESIDENT, ...SOUND }, {
  scene: keysOf(SCENES), time: keysOf(TIMES), view: keysOf(VIEWS), quality: keysOf(QUALITIES), motion: keysOf(MOTIONS), track: TRACKS.map((t) => t.id),
  resident: ONOFF, roam: ONOFF, bgm: ONOFF, sfx: ONOFF, air: ONOFF, mute: ONOFF, away: ['stop', 'keep'],
})
const query = new URLSearchParams(location.search)
const shoot = query.has('shoot')
let fixedHour = query.has('t') && Number.isFinite(+query.get('t')) ? +query.get('t') : null
if (SCENES.some((s) => s.key === query.get('scene'))) prefs.scene = query.get('scene')
if (QUALITIES.some((q) => q.key === query.get('quality'))) prefs.quality = query.get('quality')
if (shoot) { prefs.quality = 'high'; prefs.view = 'room'; root.dataset.shoot = '' }
// ?character=off: the room without its resident, to compare (the setting is left as it is, and cannot be changed meanwhile)
const unpeopled = query.get('character') === 'off'
const peopled = () => !unpeopled && prefs.resident === 'on'
const silent = query.get('sound') === 'off' || shoot
if (prefs.bgm !== 'on' || query.get('bgm') === 'off' || silent) prefs.bgm = 'off'
if (silent) prefs.sfx = prefs.air = 'off'
function save() { store('localStorage', STORE, JSON.stringify(prefs)) }

const systemReduced = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = () => prefs.motion === 'reduce' || systemReduced.matches
const narrow = matchMedia('(max-width: 700px)')
// a screen too low for a sheet that stacks everything: a phone on its side (the same query as in style.css)
const low = matchMedia('(max-height: 460px) and (orientation: landscape)')
// A phone, whichever way it is held: narrow, or worked by a finger and low. (A phone that was only turned on its side
// used to be taken for a desktop, and fetched the whole room: 12 MB. A tablet and a laptop with a touch screen are taller.)
const phone = matchMedia('(max-width: 700px), (pointer: coarse) and (max-height: 500px)')
const nowHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 }
const hour = () => fixedHour ?? TIMES.find((t) => t.key === prefs.time)?.hour ?? nowHour()
function phaseOf(h) {
  if (h < 5.2 || h >= 19.3) return { key: 'night', label: '夜' }
  if (h < 10) return { key: 'morning', label: '朝' }
  if (h < 16.5) return { key: 'day', label: '昼' }
  return { key: 'evening', label: '夕方' }
}
// 'room' the 3D room, 'sky' the live sky alone (the light view of phones), 'still' no real-time 3D at all
const spaceMode = () => (prefs.quality === 'still' ? 'still' : prefs.view === 'room' || (prefs.view === 'auto' && !phone.matches) ? 'room' : 'sky')

// ------------------------------------------------------------------ title bar
$('mark').innerHTML = MARK
function tickBar() {
  const d = new Date()
  if (fixedHour !== null) d.setHours(Math.floor(fixedHour), Math.round(fixedHour % 1 * 60), 0)   // a checking URL shows the hour it draws
  $('barDate').dateTime = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  $('barDate').textContent = `${d.getMonth() + 1}月${d.getDate()}日（${'日月火水木金土'.charAt(d.getDay())}）`
  $('barTime').dateTime = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  $('barTime').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const phase = phaseOf(hour())
  if (root.dataset.phase !== phase.key) { root.dataset.phase = phase.key; syncBackdrop(); settingsStatus(); saySky() }
  // There is no weather source in this project, so no weather is shown. This slot tells what the lobby itself
  // has outside its windows: the scene and the time of day being drawn.
  const scene = SCENES.find((s) => s.key === prefs.scene)
  if ($('barSky').dataset.key !== scene.key + phase.key) {
    $('barSky').dataset.key = scene.key + phase.key
    $('barSky').innerHTML = `${icon(scene.key === 'sky' && phase.key === 'night' ? 'moon' : scene.key, 17)}<span class="sr">窓の外：</span><span>${scene.label}</span><span class="bar-phase">${phase.label}</span>`
  }
}
// (the hour and the view that are drawn: the air around the lobby follows them)
function saySky() { cue('sky', { phase: root.dataset.phase, scene: prefs.scene }); applyAir() }

// ------------------------------------------------------------------ sound
// Everything that sounds goes through audio.js. The sounds of the controls and of the way in answer the cues
// (cues.js), and so do the steps of the resident; the air follows the hour, the view and the terminal the camera
// is at.
const audio = createAudio()
const noiseOf = (file) => NOISES[`../sound/${file}`]
// (the short sounds sit in the key of the music while it plays; those of the way in, in the key of the music that follows)
const sfx = createSfx({ audio, list: SOUNDS, urlOf: noiseOf, shift: (boot) => (prefs.bgm === 'on' && (boot || bgm.state() === 'playing') ? SOUNDS.keys[prefs.track] ?? 0 : 0) })
const air = createAir({ audio, list: SOUNDS.air, urlOf: noiseOf })
const steps = createFootsteps({ sfx, list: SOUNDS.step })
// (held in a frame by the page that compares candidate sounds, the lobby leaves its short sounds to that page: cues.js)
const handed = import.meta.env.DEV && new URLSearchParams(location.search).has('cues') && parent !== window
function applyAir() {
  const page = PAGE[route.area]
  air.set({ on: prefs.air === 'on', phase: root.dataset.phase ?? phaseOf(hour()).key, scene: prefs.scene, near: !!page?.term && root.dataset.space === 'ready' && root.dataset.mode === 'room' })
}
let settled = false   // the lobby is on screen and at rest: the sounds of the controls may be fetched
let resident = false  // the resident has come into the room: her steps may be fetched
let residentLost = false  // she could not be fetched, or was taken out of the room after a failure: the settings say so
function applySound() {
  audio.set({
    master: prefs.mute === 'on' ? 0 : prefs.volMaster / 100, sfx: prefs.volSfx / 100, air: prefs.volAir / 100,
    wanted: prefs.sfx === 'on' || prefs.air === 'on' || prefs.bgm === 'on', leave: prefs.away === 'stop',
  })
  sfx.set(prefs.sfx === 'on' && !handed)
  if (settled) sfx.warm('ui')
  if (resident) steps.warm()
  applyAir()
}
onCue((name, detail) => {
  if (name === 'bgm' || name === 'sky') return
  if (name === 'step') steps.step(detail)
  else if (name.startsWith('boot-')) sfx.boot(name.slice(5), detail?.short); else sfx.ui(name)
})

// ------------------------------------------------------------------ music
// Off until the visitor turns it on, with the switch of the title bar or in the settings. The switch says by its
// picture whether the music is on; the settings also say what is happening to it, in a line that is never empty,
// so that nothing under it moves when the music starts or stops. The two states that ask something of the visitor
// (the music waits for a press, a track could not be read) are set apart by a frame and a picture.
const BGM_TEXT = { off: 'オンにするか曲を選ぶと、BGMが流れます。', waiting: '画面のどこかを押すと、BGMが流れます。', loading: '曲を読み込んでいます。', failed: '曲を読み込めませんでした。' }
const BGM_MARK = { waiting: 'play', failed: 'alert' }
const bgm = createBgm({
  audio,
  urlOf: (id) => TUNES[`../bgm/${id}.mp3`],
  titleOf: (id) => TRACKS.find((t) => t.id === id).title,
  loopOf: (id) => BGM.loops[id] ?? null,
  nearSeam: query.get('bgm') === 'seam',
  // a track that cannot be played leaves the music off (not kept: the next visit tries again)
  onState(state) { if (state === 'failed') prefs.bgm = 'off'; showBgm(); cue('bgm', { state, track: prefs.track }) },
  onToggle(on) { prefs.bgm = on ? 'on' : 'off'; save(); applyBgm(true) },
})
function applyBgm(byHand) {
  applySound()
  bgm.set({ on: prefs.bgm === 'on', track: prefs.track, volume: prefs.volume / 100 }, byHand)
  showBgm()
}
function showBgm() {
  const on = prefs.bgm === 'on', state = bgm.state(), button = $('barBgm')
  root.dataset.bgm = state
  if (button.getAttribute('aria-pressed') !== String(on) || !button.firstChild) {
    button.setAttribute('aria-pressed', on)
    button.title = on ? 'BGMを止める' : 'BGMを流す'
    button.innerHTML = `${icon(on ? 'sound' : 'mute', 18)}<span>BGM</span>`
  }
  const form = $('settings')
  if (!form) return
  form.elements.bgm.value = prefs.bgm
  form.elements.track.value = prefs.track
  const now = $('bgmNow'), text = state === 'playing' ? `「${TRACKS.find((t) => t.id === prefs.track).title}」を流しています。` : BGM_TEXT[state]
  if (now.dataset.state === state && now.textContent === text) return   // said already: a status that is written again is read out again
  now.dataset.state = state
  now.textContent = text
  if (BGM_MARK[state]) now.insertAdjacentHTML('afterbegin', icon(BGM_MARK[state], 14))
}
$('barBgm').addEventListener('click', () => { prefs.bgm = prefs.bgm === 'on' ? 'off' : 'on'; save(); applyBgm(true); cue(prefs.bgm) })

// ------------------------------------------------------------------ lobby: latest topics and the latest update
const topics = createTopics({ host: $('topics'), topics: DATA.topics ?? [], baseUrl: BASE_URL, reduced })
function frames(host) { for (const el of host.querySelectorAll('[data-frame]')) frame(el, el.dataset.frame) }
function updateRow(u) {
  const text = u.workId ? `<a href="#/${u.area}/${u.workId}">${esc(u.text)}</a>` : esc(u.text)
  return `<li><time datetime="${u.date}">${+u.date.slice(8)}日</time><span>${text}</span></li>`
}
function renderUpdates() {
  // The lobby says only what changed last (fixes and tuning aside, see latestUpdates in the portal's changelog.ts); everything before that is on the history page.
  const u = DATA.latest
  $('updates').hidden = !u
  if (!u) return
  $('updates').innerHTML = `<div class="upd-head">
      <h2 class="eyebrow" id="updatesTitle">更新情報</h2>
      <a class="more" href="#/updates">更新履歴を見る${icon('next', 14)}</a>
    </div>
    <div class="upd-slab" data-frame="right">
      <p class="upd-latest"><time datetime="${u.date}">${u.date.replaceAll('-', '.')}</time><span>${u.workId ? `<a href="#/${u.area}/${u.workId}">${esc(u.text)}</a>` : esc(u.text)}</span></p>
    </div>`
  frames($('updates'))
}

// ------------------------------------------------------------------ dock
const art = (key, size) => `<img class="art" src="${ART[`./nav-icons/${key}.webp`]}" alt="" width="${size}" height="${size}" decoding="async" draggable="false">`
const NEW_TAB = '<span class="sr">（新しいタブで開きます）</span>'
function renderDock() {
  // an entry that leaves the site is a link of its own kind: a new tab, a small arrow beside its name, and never the plate of the current page
  const entry = (a) => (a.out
    ? `<a href="${a.out}" target="_blank" rel="noopener" id="dock-${a.key}" data-out><span class="dk-art">${art(a.key, 64)}</span><span data-label="${a.label}"><b>${a.label}</b>${icon('out', 12)}</span>${NEW_TAB}</a>`
    : `<a href="#/${a.key}" id="dock-${a.key}"><span class="dk-art">${art(a.key, 64)}</span><span data-label="${a.label}"><b>${a.label}</b></span></a>`)
  $('dock').innerHTML = `<span class="dock-plate" aria-hidden="true"></span><ul class="dock-list">${AREAS.map((a) => `<li>${entry(a)}</li>`).join('')}</ul>`
  frame($('dock'), 'dock')
  // the plate follows its entry when the dock is resized, and when only the entries are (text set larger)
  const watch = new ResizeObserver(() => placePlate(true))
  for (const el of [$('dock'), ...$('dock').querySelectorAll('li')]) watch.observe(el)
}
// The plate of the current page: it sits in the slab behind that entry and slides to the next one. Coming from
// the lobby, where no entry is current, it appears in place.
function placePlate(jump) {
  const dock = $('dock'), plate = dock.querySelector('.dock-plate'), cur = dock.querySelector('a[aria-current]')
  if (!plate) return
  if (!cur) { delete dock.dataset.on; return }
  const cell = cur.parentElement, w = Math.min(cell.offsetWidth - (cell.offsetWidth < 90 ? 2 : 8), 112)
  // it slides only while it can be seen (also while it is still fading out); otherwise it appears in place
  const slide = !jump && parseFloat(getComputedStyle(plate).opacity) > 0
  plate.classList.toggle('is-jump', !slide)
  dock.dataset.move = slide ? 'slide' : 'jump'
  plate.style.setProperty('--pw', `${w}px`)
  plate.style.setProperty('--px', `${cell.offsetLeft + (cell.offsetWidth - w) / 2}px`)
  dock.dataset.on = ''
}

// ------------------------------------------------------------------ sheets
const sheet = $('sheet')
function sheetHead(page) {
  const up = (page.under ? { href: `#/${page.under}`, label: PAGE[page.under].label + 'へ戻る' } : null)
  const close = up
    ? `<a class="close" href="${up.href}" id="sheetClose">${icon('prev', 18)}<span>${up.label}</span></a>`
    // the mark alone, with its name for assistive technology and the key that does the same beside it (the key is
    // part of the name where it shows, so that who speaks to the page can say what they see)
    : `<a class="close close-x" href="#/" id="sheetClose" title="閉じる">${icon('close', 20)}<span class="sr">閉じる</span><kbd>Esc</kbd></a>`
  return `<header class="sheet-head"><h2 id="sheetTitle" tabindex="-1">${page.under ? icon('updates', 22) : art(page.key, 68)}<span>${page.label}</span></h2>${close}</header>`
}
const thumb = (w) => (w.image ? `<img class="pk-thumb" src="${esc(BASE_URL + w.image.src)}" alt="" width="${w.image.width}" height="${w.image.height}" loading="lazy" decoding="async">` : '<span class="pk-thumb pk-none"></span>')
// a state is named only when it is not the usual one (statusShown)
const stateOf = (w) => !w.statusShown ? '' : `<span class="pk-meta"><span aria-hidden="true">${esc(w.statusMark)}</span>${esc(w.status)}</span>`
// The works of an area, as a row of pictures across the top of its sheet. One work alone needs no choosing.
function picker(area, works, work) {
  if (works.length < 2) return ''
  return `<nav class="pick" aria-label="${area.label}の一覧"><ul>${works.map((w) => `<li><a href="${hrefOf(w)}"${w === work ? ' aria-current="true"' : ''}>${thumb(w)}<span class="pk-text"><span class="pk-title">${esc(w.title)}</span>${stateOf(w)}</span></a></li>`).join('')}</ul></nav>`
}
const hostOf = (url) => { try { return new URL(url).host } catch { return '' } }
// What a work says here: its name, a sentence or two to meet it by, and what a visitor has to know before opening
// it. Its kind is the sheet's own title, the usual state goes without saying, and the tags, the full description
// and the technical notes stay with the record: the portal's page of the work and its README carry them.
// The state is named here as well, for where the row of pictures above does not show it (style.css).
function workBody(work) {
  const visual = work.image ? `<img class="work-visual" src="${esc(BASE_URL + work.image.src)}" alt="${esc(work.image.alt)}" width="${work.image.width}" height="${work.image.height}">` : ''
  const { lead, note } = work.copy
  return `<article class="work" data-work="${esc(work.id)}">${visual}
      <h3 class="work-title">${esc(work.title)}</h3>
      ${work.statusShown ? `<p class="work-state"><span aria-hidden="true">${esc(work.statusMark)}</span>${esc(work.status)}</p>` : ''}
      <p class="work-lead">${esc(lead)}</p>
      ${note ? `<p class="work-note">${esc(note)}</p>` : ''}
      <p class="work-more">${PORTAL === '/' ? `<a href="/projects/${esc(work.id)}"><span>くわしく見る</span>${icon('next', 14)}</a>` : `<a href="${PORTAL}projects/${esc(work.id)}" target="_blank" rel="noopener"><span>くわしく見る</span>${icon('out', 14)}${NEW_TAB}</a>`}</p>
    </article>`
}
function workFoot(work) {
  return `<footer class="sheet-foot">
      ${work.launchUrl
        ? `<a class="btn primary big go" href="${esc(work.launchUrl)}" target="_blank" rel="noopener"><span class="go-label">${esc(work.launchLabel)}</span><span class="go-host" aria-hidden="true">${esc(hostOf(work.launchUrl))}</span>${icon('out', 20)}${NEW_TAB}</a>`
        : '<p class="note">紹介だけの作品です。</p>'}
      ${work.repository ? `<a class="btn quiet" href="${esc(work.repository)}" target="_blank" rel="noopener">ソースコード${icon('out', 16)}${NEW_TAB}</a>` : ''}
    </footer>`
}
function areaSheet(area, id) {
  const works = worksIn(area.key)
  if (!works.length) return { html: `${sheetHead(area)}<div class="sheet-body"><p class="empty">${area.empty}</p></div>`, work: null }
  const work = works.find((w) => w.id === id) ?? works[0]
  // The key visual is shown here only while neither the row of pictures nor a 3D terminal is showing it (CSS
  // decides): the sheet gives the words and the way in.
  return { html: `${sheetHead(area)}${picker(area, works, work)}<div class="sheet-body">${workBody(work)}</div>${workFoot(work)}`, work }
}
// The note beside the terminal of X or YouTube: whose account it is, one sentence on what is there, and the way out.
// Nothing is fetched from the service, so nothing here can go stale: no posts, no counts.
function accountSheet(page) {
  return `${sheetHead(page)}<div class="sheet-body">
    <div class="who"><span class="who-mark" aria-hidden="true">${MARK}</span><p class="who-cap">${page.cap}</p><p class="who-name">@${HANDLE}</p>
      <p class="who-text">${page.lead}</p></div>
  </div>
  <footer class="sheet-foot">
    <a class="btn primary big go" href="${page.out}" target="_blank" rel="noopener"><span class="go-label">${page.go}</span><span class="go-host" aria-hidden="true">${esc(hostOf(page.out))}</span>${icon('out', 20)}${NEW_TAB}</a>
  </footer>`
}
// The profile says who makes what is here, the way a caption beside an exhibit would, and leads on.
function profileSheet(page) {
  const link = (l) => (l.href.startsWith('http')
    ? `<a href="${l.href}" target="_blank" rel="noopener"><span>${esc(l.label)}</span>${icon('out', 16)}${NEW_TAB}</a>`
    : `<a href="${l.href}"><span>${esc(l.label)}</span>${icon('next', 16)}</a>`)   // a page of this site opens in this tab
  return `${sheetHead(page)}<div class="sheet-body">
    <div class="who"><span class="who-mark" aria-hidden="true">${MARK}</span><p class="who-cap">このロビーを作っている人</p><p class="who-name">Pirafu2411</p>
      <p class="who-text">ゲーム、ツール、技術の実験。興味のあるものを、自由に形にしています。</p></div>
    <nav aria-label="リンク"><ul class="rows">${LINKS.map((l) => `<li>${link(l)}</li>`).join('')}</ul></nav>
  </div>`
}
// The history, a month at a time, newest first.
function updatesSheet(page) {
  const months = new Map()
  for (const u of DATA.updates) months.set(u.date.slice(0, 7), [...(months.get(u.date.slice(0, 7)) ?? []), u])
  return `${sheetHead(page)}<div class="sheet-body">${[...months].map(([m, list]) => `<section class="upd-month"><h3>${+m.slice(0, 4)}年${+m.slice(5)}月</h3><ol class="upd-list">${list.map(updateRow).join('')}</ol></section>`).join('')}</div>`
}
// The settings are split over four tabs; where a setting is something to look at, its choices are pictures.
const TIME_ICON = { auto: 'clock', morning: 'rise', noon: 'sky', evening: 'set', night: 'moon' }
const TIME_PHASE = { morning: 'morning', noon: 'day', evening: 'evening', night: 'night' }
let settingsTab = 'look'
function field(name, legend, options, value, { cls = 'seg', disabled = false, note = '', option = (o) => `<span>${o.label}</span>` } = {}) {
  return `<fieldset class="fld" data-field="${name}"${disabled ? ' disabled' : ''}><legend>${legend}</legend>
    <div class="${cls}">${options.map((o) => `<label><input type="radio" name="${name}" value="${o.key}"${o.key === value ? ' checked' : ''}>${option(o)}</label>`).join('')}</div>${note}</fieldset>`
}
function settingsSheet(page) {
  const phase = root.dataset.phase ?? phaseOf(hour()).key
  const has = (name) => (DATA.stills ?? []).includes(name)
  // the pictures are the lobby's own view out of the window at this hour (scripts/render-stills.mjs): what is
  // chosen is what is seen
  const scene = field('scene', '景色', SCENES, prefs.scene, { cls: 'tiles tiles-scene', option: (o) => `<span class="tile">${has(`${phase}-${o.key}`) ? `<img src="${BASE_URL}assets/stills/${phase}-${o.key}-t.webp" alt="" data-scene="${o.key}" width="320" height="200" loading="lazy" decoding="async">` : ''}<span class="tile-name">${icon(o.key, 16)}${o.label}</span></span>` })
  const time = field('time', '時間帯', TIMES, prefs.time, {
    disabled: fixedHour !== null, note: '<p class="hint" id="timeNow" role="status"></p>',
    cls: 'tiles tiles-time', option: (o) => `<span class="tile" data-sky="${TIME_PHASE[o.key] ?? 'auto'}"><span class="tile-sky">${icon(TIME_ICON[o.key], 22)}</span><span class="tile-name">${o.key === 'auto' ? 'いま' : o.label}</span></span>`,
  })
  const view = field('view', '表示モード', VIEWS, prefs.view, { disabled: prefs.quality === 'still', note: '<p class="hint" id="viewNote"></p>' })
  const quality = field('quality', '画質', [QUALITIES[0], ...QUALITIES.slice(1).reverse()], prefs.quality, {
    note: `<p class="hint desc" id="qualityDesc"></p><p class="hint" id="qualityNow" role="status"></p>
      <details class="info"><summary>画質ごとのちがい</summary><dl class="about" id="qualityAbout">${QUALITIES.map((q) => `<div${q.key === prefs.quality ? ' class="is-on"' : ''} data-q="${q.key}"><dt>${q.label}</dt><dd>${q.about}</dd></div>`).join('')}</dl></details>`,
    cls: 'meter', option: (o) => `<span class="lv" data-lv="${o.key}"><i aria-hidden="true"${o.key === 'auto' ? ' class="lv-auto">A' : `>${'<b></b>'.repeat({ still: 1, low: 2, standard: 3, high: 4 }[o.key])}`}</i>${o.label}</span>`,
  })
  const opaque = field('opaque', 'UIの背景', [{ key: 'off', label: '半透明' }, { key: 'on', label: '不透明' }], prefs.opaque ? 'on' : 'off', { note: '<p class="hint">文字が読みにくいときは「不透明」にしてください。</p>' })
  const motion = field('motion', '動き', MOTIONS, prefs.motion, { note: '<p class="hint">「減らす」は、カメラや札の動きと、最新トピックの自動切り替えを止めます。</p>' })
  const hide = `<div class="fld"><p class="fld-label">UI非表示</p><div><button class="btn" type="button" id="hideUi">UIを隠して眺める</button><p class="hint">Escキーか、右下の「UIを表示」で戻せます。</p></div></div>`
  // The sound: what silences everything first, and the level of everything; then each kind with its switch and its
  // level, the one that is on at first (the sounds of the controls) at the top, where it is seen without scrolling,
  // and the music last of them, for its long list of tracks; at the end what happens to the sound while the page is
  // out of sight. Each piece of the music is a row with its two takes; a take is named in full for assistive
  // technology ("Ocean Atelier 1"), and choosing one plays it.
  const onOff = [{ key: 'off', label: 'オフ' }, { key: 'on', label: 'オン' }]
  // The resident: whether she is in the room, and whether she strolls about it.
  const who = field('resident', '住人', onOff, prefs.resident, { disabled: unpeopled, note: '<p class="hint">オフにすると、誰もいないロビーになります。</p><p class="hint" id="residentNote" role="status"></p>' })
    + field('roam', '住人の散歩', onOff, prefs.roam, { disabled: !peopled(), note: '<p class="hint" id="roamNote"></p>' })
  const slider = (id, name, label) => `<div class="fld"><label class="fld-label" for="${id}">${label}</label><div><input class="vol" type="range" id="${id}" name="${name}" min="0" max="100" step="5" value="${prefs[name]}"></div></div>`
  const all = field('mute', '消音', onOff, prefs.mute, { note: '<p class="hint">オンにすると、音量の設定はそのままで、すべての音が消えます。</p>' })
    + slider('masterVolume', 'volMaster', '全体の音量')
  const music = field('bgm', 'BGM', onOff, prefs.bgm, { note: '<p class="hint now" id="bgmNow" role="status"></p>' })
    + slider('bgmVolume', 'volume', 'BGMの音量')
    + `<fieldset class="fld" data-field="track"><legend>BGMの曲</legend><ul class="songs">${BGM.groups.map((g) => `<li><p class="song"><b lang="en">${esc(g.name)}</b><span>${esc(g.caption)}</span></p>
      <div class="seg takes">${g.tracks.map((id, i) => `<label><input type="radio" name="track" value="${esc(id)}" aria-label="${esc(g.name)} ${i + 1}"${id === prefs.track ? ' checked' : ''}><span>${i + 1}</span></label>`).join('')}</div></li>`).join('')}</ul></fieldset>`
  const effects = field('sfx', '効果音', onOff, prefs.sfx, { note: '<p class="hint">メニューを操作したとき、ロビーに入るとき、住人が歩くときに鳴ります。</p>' })
    + slider('sfxVolume', 'volSfx', '効果音の音量')
  const around = field('air', '環境音', onOff, prefs.air, { note: '<p class="hint">波と風の音です。景色と時間帯に合わせて変わります。</p>' })
    + slider('airVolume', 'volAir', '環境音の音量')
  const away = field('away', 'このページを見ていない間', [{ key: 'stop', label: '音を止める' }, { key: 'keep', label: '流したままにする' }], prefs.away, { note: '<p class="hint">ほかのタブを開いているときや、ブラウザーを最小化しているときなどです。</p>' })
  const groups = [
    { key: 'look', label: '景色・時間', body: scene + time },
    { key: 'draw', label: '表示・画質', body: view + quality + who },
    { key: 'feel', label: '画面・動き', body: opaque + motion + hide },
    { key: 'sound', label: 'サウンド', body: all + effects + around + music + away },
  ]
  return `${sheetHead(page)}
    <div class="tabs" role="tablist" aria-label="設定の分類" aria-orientation="${low.matches ? 'vertical' : 'horizontal'}">${groups.map((g) => `<button type="button" role="tab" id="tab-${g.key}" aria-controls="panel-${g.key}" aria-selected="${g.key === settingsTab}"${g.key === settingsTab ? '' : ' tabindex="-1"'}><span>${g.label}</span></button>`).join('')}</div>
    <form class="sheet-body set" id="settings">${groups.map((g) => `<section class="set-group" role="tabpanel" id="panel-${g.key}" aria-labelledby="tab-${g.key}"${g.key === settingsTab ? '' : ' hidden'}>${g.body}</section>`).join('')}</form>`
}
// ------------------------------------------------------------------ routes
function readRoute() {
  const [area, id] = location.hash.replace(/^#\/?/, '').split('/')
  return Object.hasOwn(PAGE, area) ? { area, id: id || null } : { area: null, id: null }
}
let route = { area: null, id: null }
let lastArea = null
let shownWork = null
// `moved`: the visitor went somewhere (not: the same page is drawn again)
function applyRoute(first, moved) {
  const next = readRoute()
  const sameArea = next.area === route.area, was = route.area
  route = next
  const page = PAGE[route.area]
  root.dataset.view = page ? 'sheet' : 'lobby'
  $('lobby').inert = !!page
  topics.suspend(!!page || root.dataset.ui === 'hidden')
  const current = page?.under ?? route.area
  // (a link out of the site is never the current page: it only ever leads away)
  for (const a of AREAS) { const link = $('dock-' + a.key); if (a.key === current && !a.out) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current') }
  placePlate()
  shownWork = null
  if (page) {
    let html
    if (page.key === 'profile') html = profileSheet(page)
    else if (page.key === 'settings') html = settingsSheet(page)
    else if (page.key === 'updates') html = updatesSheet(page)
    else if (page.out) html = accountSheet(page)
    else ({ html, work: shownWork } = areaSheet(page, route.id))
    // choosing another work of the same area redraws the sheet: the list keeps its place, and the keyboard its focus
    const list = sameArea ? sheet.querySelector('.pick') : null
    const kept = list ? { left: list.scrollLeft, top: list.scrollTop, focus: sheet.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null, picked: list.contains(document.activeElement) } : null
    sheet.innerHTML = html
    sheet.dataset.area = page.key
    sheet.hidden = false
    frame(sheet, 'wing')
    if (page.key === 'settings') bindSettings()
    const now = sheet.querySelector('.pick')
    if (now) {
      if (kept) { now.scrollLeft = kept.left; now.scrollTop = kept.top }
      now.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    // from the row of pictures the focus goes to the work now shown (after Back that is not the link last used)
    if (kept?.picked) now?.querySelector('[aria-current]')?.focus({ preventScroll: true })
    else if (kept?.focus) [...sheet.querySelectorAll('a[href]')].find((a) => a.getAttribute('href') === kept.focus)?.focus({ preventScroll: true })
    scrollCue()
    // a sheet slides in once; going from one sheet to another only changes what is on it
    if (!sheet.classList.contains('is-in')) { void sheet.offsetWidth; sheet.classList.add('is-in') }
    else if (!sameArea) { sheet.classList.remove('is-swap'); void sheet.offsetWidth; sheet.classList.add('is-swap') }
    if (!first && !sameArea) $('sheetTitle').focus({ preventScroll: true })
    lastArea = current
    if (openedFrom?.area !== current) openedFrom = null   // gone on to another page: the terminal is no longer where this one was opened from
  } else {
    sheet.classList.remove('is-in', 'is-swap')
    sheet.hidden = true
    if (!first && lastArea) {
      // the focus goes back to where the sheet was opened from: the terminal's sign, or else the dock's entry
      // (also when the sign cannot take it: the room may have gone since)
      openedFrom?.el.focus({ preventScroll: true })
      if (document.activeElement !== openedFrom?.el) $('dock-' + lastArea)?.focus({ preventScroll: true })
    }
    lastArea = null
    openedFrom = null
  }
  // the tab, the history and a bookmark say what is open: the work, or else the page
  const open = shownWork?.title ?? page?.label
  document.title = `${open ? `${open} - ` : ''}ロビー | Pirafu2411 Playground`
  syncStage()
  applyAir()
  if (moved) {
    // one thing is said for one step: a sheet opens, another page takes its place, another work is shown, or it closes
    if (page) cue(!was ? 'open' : sameArea ? 'item' : 'nav', { area: route.area }); else if (was) cue('close')
    if (!sameArea && root.dataset.space === 'ready') cue('camera', { area: route.area })
  }
}
addEventListener('hashchange', () => applyRoute(false, true))
// Tells the sheet whether more of its body lies above or below, so that its edges can say so.
let cueOff = null
function scrollCue() {
  cueOff?.()
  const body = sheet.querySelector('.sheet-body')
  if (!body) return
  const update = () => { sheet.toggleAttribute('data-more', body.scrollHeight - body.scrollTop - body.clientHeight > 6); sheet.toggleAttribute('data-scrolled', body.scrollTop > 2) }
  const watch = new ResizeObserver(update)
  watch.observe(body)
  body.addEventListener('scroll', update, { passive: true })
  cueOff = () => watch.disconnect()
  update()
}

// ------------------------------------------------------------------ settings form
function bindSettings() {
  $('settings').addEventListener('change', (e) => {
    const { name, value } = e.target
    if (name === 'opaque') prefs.opaque = value === 'on'
    else if (LEVELS.includes(name)) prefs[name] = +value
    else if (name in prefs) prefs[name] = value
    if (name === 'track') prefs.bgm = 'on'   // a track that is chosen is played
    save(); applyPrefs(name)
    // (a switch says which way it went; the one that silences everything is "on" when the sound comes back)
    cue(name === 'mute' ? (value === 'on' ? 'off' : 'on') : ['bgm', 'opaque', 'sfx', 'air', 'resident', 'roam'].includes(name) ? value : 'change', { name, value })
    if (name === 'scene') saySky()
    if (name === 'quality') {
      for (const row of $('qualityAbout').children) row.classList.toggle('is-on', row.dataset.q === value)
      $('settings').querySelector('input[name="view"]').closest('fieldset').disabled = value === 'still'
    }
    settingsStatus()
  })
  $('hideUi').addEventListener('click', () => setUiHidden(true))
  // the track that is chosen already says nothing when it is pressed again: pressed while the music is off, it starts it,
  // as every other track does
  $('settings').addEventListener('click', (e) => {
    if (e.target.name !== 'track' || e.target.value !== prefs.track || prefs.bgm === 'on') return
    prefs.bgm = 'on'; save(); applyBgm(true)
  })
  // a level follows its slider while it moves (it is kept once it is let go), and the slider is filled up to its knob
  for (const input of $('settings').querySelectorAll('.vol')) {
    const fill = () => input.style.setProperty('--v', `${input.value}%`)
    input.addEventListener('input', () => { prefs[input.name] = +input.value; fill(); applyBgm(true) })
    fill()
  }
  showBgm()
  showLevel()
  settingsStatus()
  // what a level does can be read before choosing it: under the pointer, or on the way through with the keyboard
  const quality = $('settings').querySelector('[data-field="quality"]')
  const preview = (e) => { const input = e.target.closest?.('label')?.querySelector('input'); if (input) settingsStatus(input.value) }
  quality.addEventListener('pointerover', preview)
  quality.addEventListener('focusin', preview)
  quality.addEventListener('pointerleave', () => settingsStatus())
  quality.addEventListener('focusout', () => settingsStatus())
  // tabs: arrow keys move between them, as the pattern asks (up and down as well where they stand in a column)
  const tabs = [...sheet.querySelectorAll('[role="tab"]')]
  const show = (tab) => {
    if (settingsTab !== tab.id.slice(4)) cue('tick')
    settingsTab = tab.id.slice(4)
    for (const t of tabs) { const on = t === tab; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; $(t.getAttribute('aria-controls')).hidden = !on }
    $('settings').scrollTop = 0
    scrollCue()
  }
  for (const [i, tab] of tabs.entries()) {
    tab.addEventListener('click', () => show(tab))
    tab.addEventListener('keydown', (e) => {
      const next = tabs[(i + 1) % tabs.length], prev = tabs[(i - 1 + tabs.length) % tabs.length]
      const to = { ArrowRight: next, ArrowLeft: prev, Home: tabs[0], End: tabs.at(-1), ...(low.matches && { ArrowDown: next, ArrowUp: prev }) }[e.key]
      if (!to) return
      e.preventDefault(); show(to); to.focus()
    })
  }
}
// The lines of the settings that say what is in force right now.
function settingsStatus(previewQuality) {
  if (!$('settings')) return
  const phase = phaseOf(hour())
  $('timeNow').textContent = fixedHour !== null ? '確認用のURLで時刻を固定しているため、ここでは変えられません。'
    : prefs.time === 'auto' ? `いまは${phase.label}です。` : ''
  $('viewNote').textContent = prefs.quality === 'still' ? '画質が「静止画」のときは選べません。' : '「自動」は、スマートフォンでは空だけを表示します。'
  const q = QUALITIES.find((x) => x.key === (previewQuality ?? prefs.quality))
  // the pictures of the scenes follow the hour that is being drawn
  for (const img of $('settings').querySelectorAll('img[data-scene]')) { const src = `${BASE_URL}assets/stills/${phase.key}-${img.dataset.scene}-t.webp`; if (img.getAttribute('src') !== src) img.src = src }
  $('qualityDesc').innerHTML = `<b>${q.label}</b>${esc(q.about)}`
  // the resident is only ever in the 3D room
  $('residentNote').textContent = unpeopled ? '確認用のURLで住人を外しているため、ここでは変えられません。'
    : prefs.resident === 'on' && spaceMode() !== 'room' ? 'いまは3D空間を表示していないので、住人は現れません。'
    : prefs.resident === 'on' && residentLost ? '住人を表示できませんでした。オフにしてからオンに戻すと、もう一度読み込みます。' : ''
  $('settings').querySelector('[data-field="roam"]').disabled = !peopled()
  $('roamNote').textContent = peopled() ? 'オフにすると、住人はいまいる場所で過ごします。' : '住人がいないときは選べません。'
  $('qualityDesc').classList.toggle('is-preview', !!previewQuality && previewQuality !== prefs.quality)
}
const LEVEL_LABEL = { high: '高品質', standard: '標準', low: '軽量' }
let levelInUse = null
function showLevel() {
  const el = $('qualityNow')
  if (!el) return
  el.textContent = prefs.quality === 'auto' && levelInUse && spaceMode() === 'room' ? `いまは「${LEVEL_LABEL[levelInUse]}」で描いています。` : ''
}
function applyPrefs(changed) {
  if (prefs.opaque) root.dataset.opaque = ''; else delete root.dataset.opaque
  if (reduced()) root.dataset.motion = 'reduce'; else delete root.dataset.motion
  root.dataset.scene = prefs.scene
  tickBar()
  if (!changed || changed === 'motion') topics.refresh()
  if (!changed || changed === 'scene') { stage?.setScene(SCENES.findIndex((s) => s.key === prefs.scene), !changed); syncBackdrop() }
  if (!changed || changed === 'view' || changed === 'quality') applySpace()
  if (changed === 'time') stage?.wake()
  if (changed === 'resident') { residentLost = false; stage?.setResident(peopled()) }
  if (changed === 'roam') stage?.setStrolls(prefs.roam === 'on')
  if (changed === 'track' || changed in SOUND) applyBgm(true)
}

// ------------------------------------------------------------------ hiding the UI
function setUiHidden(hidden) {
  if (!(hidden && route.area)) cue(hidden ? 'close' : 'open')   // (with a sheet open, its closing says it)
  if (hidden) { if (route.area) location.hash = '#/'; root.dataset.ui = 'hidden' } else delete root.dataset.ui
  $('ui').inert = hidden
  $('restore').hidden = !hidden || shoot
  if (hidden) $('restore').focus({ preventScroll: true }); else $('dock-settings').focus({ preventScroll: true })
  topics.suspend(hidden || !!route.area)
  syncStage()
}
$('restore').addEventListener('click', () => setUiHidden(false))
// a link that opens another tab: a work is opened, or the visitor leaves for another site
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[target="_blank"]')
  if (a) cue(a.classList.contains('go') && !PAGE[route.area]?.out ? 'confirm' : 'out')
})
// the pointer of a mouse comes over an entry of the dock
let over = null
$('dock').addEventListener('pointerover', (e) => {
  const a = e.pointerType === 'mouse' ? e.target.closest('a') : null
  if (a && a !== over) cue('hover')
  over = a
})
$('dock').addEventListener('pointerleave', () => { over = null })
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  if (root.dataset.ui === 'hidden') setUiHidden(false)
  else if (route.area) location.hash = PAGE[route.area].under ? `#/${PAGE[route.area].under}` : '#/'
})

// ------------------------------------------------------------------ backdrop: a still of the room
// The still is what the visitor sees first, and what stays when real-time 3D is off, unavailable or broken.
// It is photographed from the lobby's own camera for each time of day and scene, and laid out so that it lines
// up with the live view (view.js), so the room does not jump when the 3D takes over.
function syncBackdrop() {
  const img = $('still')
  const name = `${root.dataset.phase ?? phaseOf(hour()).key}-${prefs.scene}`
  const mode = spaceMode()
  const want = (mode === 'room' || mode === 'still') && (DATA.stills ?? []).includes(name) && !shoot
  $('backdrop').hidden = !want
  if (!want) return
  const src = `${BASE_URL}assets/stills/${name}${innerWidth * (window.devicePixelRatio || 1) <= 1300 ? '-s' : ''}.webp`
  if (img.dataset.src !== src) { img.dataset.src = src; img.src = src }
  const size = stillSize(innerWidth, innerHeight)
  img.style.width = `${size.width.toFixed(1)}px`
  img.style.height = `${size.height.toFixed(1)}px`
}
addEventListener('resize', syncBackdrop)
$('still').addEventListener('load', () => $('still').classList.add('is-in'))

// ------------------------------------------------------------------ what the visitor is told about the 3D space
// Nothing here blocks the lobby: the note sits in a corner, and every work can be opened while it shows.
// A percentage appears only while bytes of known total are arriving; the other steps just say what is going on.
const STEP_TEXT = { sky: 'ロビーを準備しています', download: '3D空間を読み込んでいます', build: '端末を準備しています' }
let slowTimer = 0, noteKey = ''
function setNote(key, text, action) {
  const note = $('spaceNote')
  note.hidden = !text || shoot
  if (!text) { noteKey = ''; return }
  if (noteKey === key) return
  noteKey = key
  $('spaceText').textContent = text
  const button = $('spaceAction')
  button.hidden = !action
  if (action) { button.innerHTML = `${action.icon ? icon(action.icon, 16) : ''}<span>${action.label}</span>`; button.onclick = action.run }
  frame(note, 'tabLeft')
}
function setSpace(status, detail) {
  root.dataset.space = status
  const loading = status === 'loading'
  if (!loading) { clearTimeout(slowTimer); slowTimer = 0; delete root.dataset.slow }
  const known = loading && detail?.step === 'download' && detail.total > 0
  root.style.setProperty('--load', known ? (detail.loaded / detail.total).toFixed(3) : '0')
  if (known) root.dataset.load = 'known'; else delete root.dataset.load
  $('spacePct').textContent = known ? `${Math.round(detail.loaded / detail.total * 100)}%` : ''
  if (loading) {
    // after a while, say that waiting is optional
    if (!slowTimer) slowTimer = setTimeout(() => { root.dataset.slow = ''; setSpace('loading', detail) }, 9000)
    const slow = 'slow' in root.dataset
    setNote(detail.step + (slow ? '-slow' : ''), STEP_TEXT[detail.step] + (slow ? '。このままでも作品は開けます。' : ''),
      slow ? { label: '静止画のままにする', run() { prefs.quality = 'still'; save(); applyPrefs('quality'); if (route.area === 'settings') applyRoute() } } : null)
  } else if (status === 'failed') setNote(status, '3D空間を読み込めませんでした。メニューから作品を開けます。', { label: 'もう一度読み込む', icon: 'retry', run() { stage?.retry() } })
  else if (status === 'lost') setNote(status, '3Dの表示が止まりました。', { label: '再開する', icon: 'retry', run() { location.reload() } })
  else if (status === 'none') setNote(status, 'この端末では3Dを表示できないため、静止画で表示しています。')
  else setNote('', '')
  showLevel()
}

// ------------------------------------------------------------------ 3D stage
// Every terminal of the room has a small sign that rises from it: its picture, its name, what is on it now, and
// that it opens. The sign is a button, so the keyboard reaches a terminal as the pointer does: Tab goes to it (the
// sign shows and the terminal lights up, as under the pointer), Enter or Space opens it. The signs can be reached
// only while the room is on screen and nothing covers it (style.css); the pointer still presses the terminal itself.
// What a sign shows is also its name for assistive technology, inside the group "部屋の端末" (index.html).
const tags = {}
const tagList = $('tags').appendChild(document.createElement('ul'))
for (const a of TERMINALS) {
  const first = worksIn(a.key)[0]
  const el = document.createElement('li')
  el.className = 'tag'
  el.innerHTML = `<span class="tag-in"><button type="button" class="tag-plate" id="term-${a.key}">${art(a.key, 30)}<span class="tag-text"><span class="tag-area">${a.label}</span><span class="tag-work">${a.out ? '@' + HANDLE : first ? esc(first.title) : 'まだ何もありません'}</span></span><span class="tag-go">ひらく${icon('next', 14)}</span></button><i class="tag-stem"></i></span>`
  tagList.appendChild(el)
  const button = el.querySelector('button')
  frame(button, 'soft')
  button.addEventListener('click', () => openTerminal(a.term))
  // Focus that the keyboard did not bring, as when a sheet is closed with the pointer, shows nothing: not until a
  // key is pressed, which brings the sign up (style.css) and with it the rest
  const keyed = () => { const on = button.matches(':focus-visible'); el.classList.toggle('is-key', on); stage?.mark(on ? a.term : null) }
  button.addEventListener('focus', keyed)
  button.addEventListener('keyup', keyed)
  button.addEventListener('blur', () => { el.classList.remove('is-key'); stage?.mark(null) })
  tags[a.term] = el
}
// A sheet opened from a terminal gives the focus back to that terminal's sign when it closes (applyRoute).
let openedFrom = null
function openTerminal(term) {
  openedFrom = { area: areaOfTerm[term], el: tags[term].querySelector('button') }
  location.hash = `#/${openedFrom.area}`
}
// What each terminal of the room shows at first: the first work of its area, or a dark screen while the area is empty.
// The terminals of X and YouTube show a standby screen of their own, drawn in the room (space/room.js).
const terminalWorks = Object.fromEntries(TERMINALS.map((a) => {
  const first = worksIn(a.key)[0]
  if (a.out) return [a.term, { title: a.label, color: '#9fb4d6', img: null, link: a.key, handle: HANDLE }]
  return [a.term, { title: first?.title ?? null, color: first?.color ?? '#9fb4d6', img: first?.image?.src ?? null }]
}))
const areaOfTerm = Object.fromEntries(TERMINALS.map((a) => [a.term, a.key]))

let stage = null, stagePromise = null
function ensureStage() {
  stagePromise ??= import('./stage.js').then(({ createStage }) => {
    stage = createStage({
      canvas: $('gl'), terminals: terminalWorks, order: TERMINALS.map((a) => a.term), tags, hour, reduced,
      shoot: shoot ? { fov: STILL.fov } : null,
      uncapped: query.has('bench'),   // for scripts/measure.mjs: draw as often as possible
      resident: peopled(),
      strolls: prefs.roam === 'on',
      roams: query.get('roam') !== 'off',           // ?roam=off: she stands before the dais, for the tools that move her
      seed: query.has('seed') ? Number(query.get('seed')) >>> 0 : undefined,   // ?seed=7: the same strolls again
      onHover(key) { for (const k in tags) tags[k].classList.toggle('is-on', k === key) },
      onPick: openTerminal,
      // Tab goes through the signs from left to right, as the terminals stand in the lobby view
      onOrder(keys) { for (const k of keys) tagList.appendChild(tags[k]) },
      onStatus(status, detail) {
        if (spaceMode() === 'still') return
        const arrived = status === 'ready' && root.dataset.space !== 'ready'
        setSpace(status, detail)
        if (arrived) { syncStage(); applyAir(); greet() }   // the room is there now: show the open work on its terminal
      },
      onLevel(level) { levelInUse = level; if (prefs.quality === 'auto') store('sessionStorage', 'pirafu-lobby-level', level); showLevel() },
      onCharacter(she) { resident = !!she; residentLost = !she; if (she) steps.warm(); settingsStatus() },
      // her steps are heard once the lobby is on screen, not under the way in
      onFeet(what, heard) { if (!settled) return; if (what === 'walk') steps.ahead(); else cue('step', heard) },
    })
    stage.setScene(SCENES.findIndex((s) => s.key === prefs.scene), true)
    if (query.has('debug') || import.meta.env.DEV || shoot) window.__lobby = { stage, prefs, DATA, debug: stage.debug, bgm, TUNES, audio, sfx, air }
  }).catch((err) => {
    // Without WebGL the lobby still works as a page: the still stays, and every work is a link away.
    console.error(err)
    setSpace('none')
  })
  return stagePromise
}
function applySpace() {
  const mode = spaceMode()
  root.dataset.mode = mode
  applyAir()
  syncBackdrop()
  if (mode === 'still') { stage?.pause(true); setSpace('still'); return }
  if (!stage && !stagePromise) setSpace('loading', { step: 'sky', loaded: 0, total: 0 })
  ensureStage().then(() => {
    if (!stage || spaceMode() === 'still') return
    stage.pause(false)
    stage.setQuality(prefs.quality, prefs.quality === 'auto' ? store('sessionStorage', 'pirafu-lobby-level') : null)
    stage.setRoom(spaceMode() === 'room')
    syncStage()
  })
}
function syncStage() {
  if (!stage) return
  const page = PAGE[route.area]
  const docked = !!page && (!narrow.matches || low.matches)
  stage.setSheet(docked ? sheet.offsetWidth : 0)
  stage.focus(page?.term ?? null)
  stage.setPicking(!page && root.dataset.ui !== 'hidden')
  // the terminal of the open area shows the work that is open
  if (page?.term) stage.setScreen(page.term, shownWork?.image ? BASE_URL + shownWork.image.src : null)
}

// ------------------------------------------------------------------ start
// The UI goes on screen first; only then is the 3D side asked for.
renderUpdates()
renderDock()
applyRoute(true)
tickBar()
if (prefs.opaque) root.dataset.opaque = ''
if (reduced()) root.dataset.motion = 'reduce'
root.dataset.scene = prefs.scene
// The sound. With a way in that has its notes, the context is made at once (the browser then says whether the page
// may sound yet) and the notes are asked for; the music waits until the way in has landed, or was cut short, and
// comes in under the last note. Without one, the music is asked for at once. The sounds of the controls are
// fetched once the lobby is shown (`settle`).
if (intro && prefs.sfx === 'on' && !reduced()) {
  applySound()
  showBgm()
  audio.context()
  sfx.warm('boot', root.dataset.intro === 'short')
  let begun = false
  const begin = () => { if (begun) return; begun = true; deaf(); applyBgm(false); setTimeout(() => sfx.forget('boot'), 5000) }
  const deaf = onCue((name) => { if (name === 'boot-land') setTimeout(begin, 400); else if (name === 'boot-skip') begin() })
  setTimeout(begin, 8000)   // (should the way in never say how it ended)
} else applyBgm(false)
const settle = () => { if (settled) return; settled = true; sfx.warm('ui'); greet() }
// On a first visit the four terminals light up one after the other, once the lobby and its room are both there: they
// are more than furniture. Not for whoever has gone somewhere already.
let greets = root.dataset.intro === 'full'
function greet() {
  if (!greets || !settled || root.dataset.space !== 'ready') return
  greets = false
  setTimeout(() => { if (!route.area && root.dataset.ui !== 'hidden') stage.greet() }, 900)
}
setInterval(tickBar, 1000)
for (const shape of [narrow, low]) shape.addEventListener('change', () => { redrawFrames(); sheet.querySelector('.tabs')?.setAttribute('aria-orientation', low.matches ? 'vertical' : 'horizontal'); syncStage() })
phone.addEventListener('change', () => { if (prefs.view === 'auto') applySpace(); settingsStatus() })
systemReduced.addEventListener('change', () => applyPrefs('motion'))
if (query.get('ui') === 'hidden' || shoot) setUiHidden(true)
requestAnimationFrame(() => requestAnimationFrame(() => {
  if (!intro) { root.dataset.ready = ''; applySpace(); setTimeout(settle, 600); return }
  // the room loads as always; the intro only holds the UI back until its veil opens
  const sceneReady = new Promise((resolve) => {
    // there is something to show once the still is on screen (it was asked for when the page began, and may be
    // there already), or once the 3D side has said how it went
    const still = $('still')
    const there = () => (!$('backdrop').hidden && still.complete && still.naturalWidth > 0) || ['ready', 'sky', 'failed', 'none'].includes(root.dataset.space)
    if (there()) { resolve(); return }
    const watch = new MutationObserver(look)
    function look() { if (there()) { watch.disconnect(); still.removeEventListener('load', look); resolve() } }
    still.addEventListener('load', look)
    watch.observe(root, { attributes: true, attributeFilter: ['data-space'] })
  })
  applySpace()
  // what the intro shows of the lobby is what the lobby itself shows: the room, its picture or the sky; the hour, the view
  intro.run({ sceneReady, reduced: reduced(), showUi() { root.dataset.ready = ''; settle() }, view: spaceMode(), sky: [phaseOf(hour()).label, SCENES.find((x) => x.key === prefs.scene).label] })
}))

// Photographing stills (scripts/render-stills.mjs): draws a given hour and scene and resolves once it is on screen.
if (shoot) {
  window.__shoot = async (h, sceneKey) => {
    fixedHour = h
    prefs.scene = sceneKey
    await ensureStage()
    stage.setScene(SCENES.findIndex((s) => s.key === sceneKey), true)
    stage.wake(2000)
    for (let i = 0; i < 12; i++) await new Promise((r) => requestAnimationFrame(r))
  }
}
