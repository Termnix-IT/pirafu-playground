// Entry point of the lobby prototype: the web UI, its routes, settings and the backdrop. The 3D side lives in
// stage.js and is loaded after the UI is on screen; the lobby is usable without it.
//
// Routes are kept in the hash:  #/  (lobby)   #/games  #/tools  (an area, with #/<area>/<work id> for one work)
// #/x  #/youtube  (the maker's account there, with the way out)   #/profile   #/updates   #/settings.
// #/lab and #/media were areas of the dock once; their addresses still open. Every work can be opened from a link alone.
//
// Where each piece of state lives:
//   URL (shareable)            the open area and work
//   localStorage (kept)        settings: scene, time of day, display mode, quality, the resident, UI background, motion, and the
//                              sound (the music, its track, the sounds of the controls and the air: on or off, and
//                              their levels)
//                              (and that this browser has been here before)
//   sessionStorage (this tab)  the topic on show, whether its turning is paused, the quality the automatic choice settled on
//   memory (this page)         the camera, the loaded 3D space, whether the UI is hidden
//
// For checking screens the query accepts  ?t=<hour 0-24>  ?scene=sky|cloud|water  ?quality=<level>  ?ui=hidden
// ?bgm=off  ?sound=off  (the music alone, or every sound) and overrides the saved settings;  ?bgm=seam  makes each
// track begin 8 seconds before its loop goes round (for hearing the seam);  ?greet=off  keeps the terminals from
// lighting up one after the other on a first visit;  ?debug  exposes the renderer;  ?shoot
// is used by scripts/render-stills.mjs.
import '@fontsource/sora/400.css'
import '@fontsource/sora/600.css'
import './style.css'
import BGM from '../bgm/tracks.json'
import SOUNDS from '../sound/sounds.json'
import { createAir } from './ambient.js'
import { createAudio } from './audio.js'
import { createBgm } from './bgm.js'
import { cue, onCue } from './cues.js'
import { icon } from './icons.js'
import { createSfx } from './sfx.js'
import { createFootsteps } from './footsteps.js'
import { readPrefs } from './prefs.js'
import { createTopics } from './topics.js'
import { STILL, stillSize } from './view.js'

const $ = (id) => document.getElementById(id)
const root = document.documentElement
const BASE_URL = import.meta.env.BASE_URL
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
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
  root.dataset.ready = ''
  $('ui').innerHTML = `<main class="broken plate"><h1 id="brokenTitle" tabindex="-1">読込失敗</h1>
    <p class="broken-do"><button class="btn primary" type="button" id="reload">再試行</button><a class="btn" href="${PORTAL}">作品一覧</a></p></main>`
  $('reload').addEventListener('click', () => location.reload())
  $('brokenTitle').focus()
}
const WORKS = DATA.works

// The Japanese font is large (hundreds of @font-face rules). It is fetched after the first paint, like on the portal.
import('./fonts-ja.js')

// The entries of the dock, in its order. Games and Tools are areas of works, each tied to one terminal of the 3D room.
// X and YouTube are the maker's accounts on those services. Their entries in the dock are plain links that open
// the service in a new tab; their terminals in the room open a page of the lobby first (#/x and #/youtube), from
// which the same link leads out.
const HANDLE = 'Pirafu2411'
const AREAS = [
  { key: 'games', label: 'ゲーム', term: 'game' },
  { key: 'tools', label: 'ツール', term: 'tool' },
  { key: 'profile', label: 'プロフィール' },
  { key: 'settings', label: '設定' },
  { key: 'x', label: 'X', term: 'experiment', out: `https://x.com/${HANDLE}` },
  { key: 'youtube', label: 'YouTube', term: 'media', out: `https://www.youtube.com/@${HANDLE}` },
]
// Pages that open as a sheet but have no entry of their own in the dock. Lab and Media stood in the dock until
// X and YouTube took their places: the data contract has no category that maps to them yet, so they have always
// been empty, and their addresses keep opening the same (empty) lists for links that still point at them.
const PAGES = [...AREAS, { key: 'updates', label: '更新履歴', under: 'profile' }, { key: 'lab', label: 'ラボ' }, { key: 'media', label: 'メディア' }]
const PAGE = Object.fromEntries(PAGES.map((a) => [a.key, a]))
const TERMINALS = AREAS.filter((a) => a.term)
const worksIn = (key) => WORKS.filter((w) => w.area === key)
const hrefOf = (work) => `#/${work.area}/${work.id}`

const SCENES = [{ key: 'sky', label: '空' }, { key: 'cloud', label: '雲' }, { key: 'water', label: '水面' }]
const TIMES = [{ key: 'auto', label: '自動' }, { key: 'morning', label: '朝', hour: 7.6 }, { key: 'noon', label: '昼', hour: 12.5 }, { key: 'evening', label: '夕方', hour: 18.2 }, { key: 'night', label: '夜', hour: 22 }]
const QUALITIES = [{ key: 'auto', label: '自動' }, { key: 'still', label: '静止画' }, { key: 'low', label: '低' }, { key: 'standard', label: '中' }, { key: 'high', label: '高' }]
const VIEWS = [{ key: 'auto', label: '自動', title: 'スマートフォンでは空だけを表示します' }, { key: 'room', label: '3D' }, { key: 'sky', label: '空' }]
const MOTIONS = [{ key: 'system', label: '自動', title: '端末の設定に合わせます' }, { key: 'reduce', label: '減らす', title: 'カメラの動きと、トピックの自動切り替えを止めます' }]
// The music. bgm/tracks.json names the tracks in the groups the settings show them in (two takes of each of five
// pieces) and the loop of each: the moments its playing goes back from and to. Their files are made by
// scripts/bgm.mjs, which cuts each for its loop, and bundled from bgm/.
const TUNES = import.meta.glob('../bgm/*.mp3', { eager: true, query: '?url', import: 'default' })
const TRACKS = BGM.groups.flatMap((g) => g.tracks.map((id, i) => ({ id, title: `${g.name} ${i + 1}` })))
// The short sounds and the air. sound/sounds.json names them; their files are made by scripts/sound.mjs and
// bundled from sound/.
const NOISES = import.meta.glob('../sound/*.mp3', { eager: true, query: '?url', import: 'default' })
const LINKS = [
  { label: '作品一覧', href: PORTAL },
  { label: '更新履歴', href: '#/updates' },
  { label: 'GitHub', href: 'https://github.com/Termnix-IT' },
]

// ------------------------------------------------------------------ settings
const STORE = 'pirafu-lobby-prefs'
// How the lobby sounds to somebody who has never changed anything. The sounds of the controls are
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
// What the address asks for (?scene=, ?quality=, ?sound=off, ?bgm=off) holds for this visit alone. `own` keeps the
// visitor's own setting of whatever is lent another value here: that is what is saved, until the visitor changes
// that very setting.
const own = {}
function lend(name, value) { own[name] ??= prefs[name]; prefs[name] = value }
function pick(name, value) { delete own[name]; prefs[name] = value }
if (SCENES.some((s) => s.key === query.get('scene'))) lend('scene', query.get('scene'))
if (QUALITIES.some((q) => q.key === query.get('quality'))) lend('quality', query.get('quality'))
if (shoot) { lend('quality', 'high'); lend('view', 'room'); root.dataset.shoot = '' }
// ?character=off: the room without its resident, to compare (the setting is left as it is, and cannot be changed meanwhile)
const unpeopled = query.get('character') === 'off'
const peopled = () => !unpeopled && prefs.resident === 'on'
const silent = query.get('sound') === 'off' || shoot
if (query.get('bgm') === 'off' || silent) lend('bgm', 'off')
if (silent) for (const name of ['sfx', 'air']) lend(name, 'off')
function save() { store('localStorage', STORE, JSON.stringify({ ...prefs, ...own })) }

const systemReduced = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = () => prefs.motion === 'reduce' || systemReduced.matches
const narrow = matchMedia('(max-width: 700px)')
// a screen too low for a sheet that stacks everything: a phone on its side (the same query as in style.css)
const low = matchMedia('(max-height: 460px) and (min-width: 501px) and (orientation: landscape)')
// A phone, whichever way it is held: narrow, or worked by a finger and low. (A phone that was only turned on its side
// used to be taken for a desktop, and fetched the whole room: 12 MB. A tablet and a laptop with a touch screen are taller.)
const phone = matchMedia('(max-width: 700px), (pointer: coarse) and (max-height: 500px)')
const nowHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 }
const hour = () => fixedHour ?? TIMES.find((t) => t.key === prefs.time)?.hour ?? nowHour()
const phaseOf = (h) => (h < 5.2 || h >= 19.3 ? 'night' : h < 10 ? 'morning' : h < 16.5 ? 'day' : 'evening')
// 'room' the 3D room, 'sky' the live sky alone (the light view of phones), 'still' no real-time 3D at all
const spaceMode = () => (prefs.quality === 'still' ? 'still' : prefs.view === 'room' || (prefs.view === 'auto' && !phone.matches) ? 'room' : 'sky')

// ------------------------------------------------------------------ the hour
// The lobby follows the hour that is drawn: its colours (style.css: light by day, navy from the evening on), the still
// behind the room, the pictures of the settings and the air.
function tick() {
  const phase = phaseOf(hour())
  if (root.dataset.phase === phase) return
  root.dataset.phase = phase
  syncBackdrop(); settingsStatus(); saySky()
}
// (the hour and the view that are drawn: the air around the lobby follows them)
function saySky() { cue('sky', { phase: root.dataset.phase, scene: prefs.scene }); applyAir() }

// ------------------------------------------------------------------ sound
// Everything that sounds goes through audio.js. The sounds of the controls answer the cues
// (cues.js), and so do the steps of the resident; the air follows the hour, the view and the terminal the camera
// is at.
const audio = createAudio()
const noiseOf = (file) => NOISES[`../sound/${file}`]
// (the short sounds sit in the key of the music while it plays)
const sfx = createSfx({ audio, list: SOUNDS, urlOf: noiseOf, shift: () => (prefs.bgm === 'on' && bgm.state() === 'playing' ? SOUNDS.keys[prefs.track] ?? 0 : 0) })
const air = createAir({ audio, list: SOUNDS.air, urlOf: noiseOf })
const steps = createFootsteps({ sfx, list: SOUNDS.step })
// (held in a frame by the page that compares candidate sounds, the lobby leaves its short sounds to that page: cues.js)
const handed = import.meta.env.DEV && new URLSearchParams(location.search).has('cues') && parent !== window
function applyAir() {
  const page = PAGE[route.area]
  air.set({ on: prefs.air === 'on', phase: root.dataset.phase ?? phaseOf(hour()), scene: prefs.scene, near: !!page?.term && root.dataset.space === 'ready' && root.dataset.mode === 'room' })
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
  if (name === 'step') steps.step(detail); else sfx.ui(name)
})

// ------------------------------------------------------------------ music
// Off until the visitor turns it on, with the key at the top of the screen or in the settings. The key says by its
// picture whether the music is on. In the settings the row of the chosen track says what keeps it from sounding, and
// nothing while all is well: that the browser waits for a press, that the track is on its way, that it failed.
const BGM_TEXT = { waiting: matchMedia('(pointer: coarse)').matches ? 'タップで再生' : 'クリックで再生', loading: '読込中', failed: '再生失敗' }
const bgm = createBgm({
  audio,
  urlOf: (id) => TUNES[`../bgm/${id}.mp3`],
  titleOf: (id) => TRACKS.find((t) => t.id === id).title,
  loopOf: (id) => BGM.loops[id] ?? null,
  nearSeam: query.get('bgm') === 'seam',
  // a track that cannot be played leaves the music off for now; the visitor's choice stays "on", and the next visit tries again
  onState(state) { if (state === 'failed') lend('bgm', 'off'); showBgm(); cue('bgm', { state, track: prefs.track }) },
  onToggle(on) { pick('bgm', on ? 'on' : 'off'); save(); applyBgm(true) },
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
    button.innerHTML = icon(on ? 'music' : 'musicOff', 22)   // (a note: the loudspeaker in the settings is for every sound)
    button.hidden = false   // (not there before it can be pressed)
  }
  const form = $('settings')
  if (!form) return
  form.elements.bgm.checked = on
  form.elements.track.value = prefs.track
  // the words stand in the row of the chosen track; a status of its own (never moved) says them to assistive technology
  const now = $('bgmNow'), text = BGM_TEXT[state] ?? '', row = form.querySelector('input[name="track"]:checked')?.closest('li')
  for (const el of form.querySelectorAll('.song-now')) {
    const mine = el.closest('li') === row
    el.className = `song-now${mine && text ? ` is-${state}` : ''}`
    el.textContent = mine && state !== 'loading' ? text : ''
  }
  if (now.textContent !== text) now.textContent = text   // (a status that is written again is read out again)
}
$('barBgm').addEventListener('click', () => { pick('bgm', prefs.bgm === 'on' ? 'off' : 'on'); save(); applyBgm(true); cue(prefs.bgm) })

// ------------------------------------------------------------------ lobby: the topics
const topics = createTopics({ host: $('topics'), topics: DATA.topics ?? [], baseUrl: BASE_URL, reduced })
// ------------------------------------------------------------------ dock
const NEW_TAB = '<span class="sr">（新しいタブで開きます）</span>'
function renderDock() {
  // The links that leave the site stand at the end, behind a line: a name and an arrow, no picture, and never current.
  const entry = (a) => (a.out
    ? `<li class="out"><a href="${a.out}" target="_blank" rel="noopener" id="dock-${a.key}" data-out><span>${a.label}</span>${icon('out', 12)}${NEW_TAB}</a></li>`
    : `<li><a href="#/${a.key}" id="dock-${a.key}">${icon(a.key, 26)}<span>${a.label}</span></a></li>`)
  $('dock').innerHTML = `<ul class="dock-list">${AREAS.map(entry).join('')}</ul>`
}

// ------------------------------------------------------------------ sheets
const sheet = $('sheet')
function sheetHead(page) {
  const title = `<h2 id="sheetTitle" tabindex="-1"><span>${page.label}</span></h2>`
  if (page.under) { const back = `${PAGE[page.under].label}へ戻る`; return `<header class="sheet-head"><a class="close" href="#/${page.under}" id="sheetClose" aria-label="${back}" title="${back}">${icon('prev', 16)}</a>${title}</header>` }
  return `<header class="sheet-head">${title}<a class="close" href="#/" id="sheetClose" aria-label="閉じる" title="閉じる（Esc）">${icon('close', 16)}</a></header>`
}
// The works of an area, by name, across the top of its sheet. One work alone needs no choosing.
function picker(area, works, work) {
  if (works.length < 2) return ''
  return `<nav class="pick" aria-label="${area.label}の一覧"><ul>${works.map((w) => `<li><a href="${hrefOf(w)}"${w === work ? ' aria-current="true"' : ''}><span>${esc(w.title)}</span></a></li>`).join('')}</ul></nav>`
}
// What a work says here: its name, and what it is in a few words. Everything else (its state, how it works, its source)
// is on the portal's page of the work, one press away. Where the names of the works stand above, the name is not
// written a second time: the heading is then there for assistive technology alone.
function workBody(work, picked) {
  const visual = work.image && !picked ? `<img class="work-visual" src="${esc(BASE_URL + work.image.src)}" alt="${esc(work.image.alt)}" width="${work.image.width}" height="${work.image.height}">` : ''
  return `<article class="work" data-work="${esc(work.id)}">${visual}<h3 class="work-title${picked ? ' sr' : ''}">${esc(work.title)}</h3><p class="work-lead">${esc(work.lead)}</p></article>`
}
const wayIn = (href, label) => `<a class="btn primary go" href="${esc(href)}" target="_blank" rel="noopener"><span>${esc(label)}</span>${icon('out', 18)}${NEW_TAB}</a>`
function workFoot(work) {
  const page = `projects/${esc(work.id)}`
  return `<footer class="sheet-foot">${work.launchUrl ? wayIn(work.launchUrl, work.launchLabel) : ''}
      ${PORTAL === '/' ? `<a class="btn more" href="/${page}">詳細${icon('next', 12)}</a>` : `<a class="btn more" href="${PORTAL}${page}" target="_blank" rel="noopener">詳細${icon('next', 12)}${NEW_TAB}</a>`}
    </footer>`
}
function areaSheet(area, id) {
  const works = worksIn(area.key)
  if (!works.length) return { html: `${sheetHead(area)}<div class="sheet-body"><p class="empty">準備中</p></div>`, work: null }
  const work = works.find((w) => w.id === id) ?? works[0]
  // The key visual is shown here only where no 3D terminal is showing it (CSS decides), and never where
  // the works are chosen by name.
  return { html: `${sheetHead(area)}${picker(area, works, work)}<div class="sheet-body">${workBody(work, works.length > 1)}</div>${workFoot(work)}`, work }
}
// What the terminal of X or YouTube opens: whose account it is, and the way out. Nothing is fetched from the service.
function accountSheet(page) {
  return `${sheetHead(page)}<div class="sheet-body"><p class="who-name">@${HANDLE}</p></div><footer class="sheet-foot">${wayIn(page.out, 'ひらく')}</footer>`
}
function profileSheet(page) {
  const link = (l) => (l.href.startsWith('http')
    ? `<a href="${l.href}" target="_blank" rel="noopener"><span>${esc(l.label)}</span>${icon('out', 14)}${NEW_TAB}</a>`
    : `<a href="${l.href}"><span>${esc(l.label)}</span>${icon('next', 14)}</a>`)   // a page of this site opens in this tab
  return `${sheetHead(page)}<div class="sheet-body"><p class="who-name">${HANDLE}</p>
    <nav aria-label="リンク"><ul class="rows">${LINKS.map((l) => `<li>${link(l)}</li>`).join('')}</ul></nav></div>`
}
// The history, newest first.
function updatesSheet(page) {
  const row = (u) => `<li><time datetime="${u.date}">${u.date.replaceAll('-', '.')}</time><span>${u.workId ? `<a href="#/${u.area}/${u.workId}">${esc(u.text)}</a>` : esc(u.text)}</span></li>`
  return `${sheetHead(page)}<div class="sheet-body"><ol class="upd-list">${DATA.updates.map(row).join('')}</ol></div>`
}
// The settings, on four tabs. A choice of a few is a row of keys (radio buttons), one of two is a switch (a checkbox
// with that role). What a setting does beyond its name is said in its tooltip, which is also its description for
// assistive technology; names that the tab or the choices already give are there for that alone (class "sr").
const TIME_PHASE = { morning: 'morning', noon: 'day', evening: 'evening', night: 'night' }
let settingsTab = 'look'
function field(name, legend, options, value, { cls = 'seg', disabled = false, bare = false, option = (o) => `<span>${o.label}</span>` } = {}) {
  return `<fieldset class="fld" data-field="${name}"${disabled ? ' disabled' : ''}><legend class="${bare ? 'sr' : 'fld-name'}">${legend}</legend>
    <div class="${cls}">${options.map((o) => `<label><input type="radio" name="${name}" value="${o.key}"${o.key === value ? ' checked' : ''}${o.title ? ` title="${o.title}"` : ''}>${option(o)}</label>`).join('')}</div></fieldset>`
}
const flip = (name, on, title = '') => `<input class="sw" type="checkbox" role="switch" id="set-${name}" name="${name}"${on ? ' checked' : ''}${title ? ` title="${title}"` : ''}>`
const toggle = (name, label, on, { title = '', extra = '' } = {}) => `<div class="fld" data-field="${name}"><label class="fld-name" for="set-${name}">${label}</label>${extra}${flip(name, on, title)}</div>`
function settingsSheet(page) {
  const phase = root.dataset.phase ?? phaseOf(hour())
  const has = (name) => (DATA.stills ?? []).includes(name)
  // the pictures are the lobby's own view out of the window at this hour (scripts/render-stills.mjs): what is
  // chosen is what is seen
  const look = field('scene', '景色', SCENES, prefs.scene, { bare: true, cls: 'tiles tiles-scene', option: (o) => `<span class="tile">${has(`${phase}-${o.key}`) ? `<img src="${BASE_URL}assets/stills/${phase}-${o.key}-t.webp" alt="" data-scene="${o.key}" width="320" height="200" loading="lazy" decoding="async">` : ''}<span class="tile-name">${o.label}</span></span>` })
    + field('time', '時間帯', TIMES, prefs.time, { bare: true, disabled: fixedHour !== null, cls: 'tiles tiles-time', option: (o) => `<span class="tile" data-sky="${TIME_PHASE[o.key] ?? 'auto'}"><span class="tile-sky"></span><span class="tile-name">${o.label}</span></span>` })
  const draw = field('view', '表示', VIEWS, prefs.view, { bare: true }) + field('quality', '画質', QUALITIES, prefs.quality)
    + toggle('resident', '住人', prefs.resident === 'on', { extra: `<span class="fld-now" id="residentLost" role="status"></span>` })
    + toggle('roam', '散歩', prefs.roam === 'on')
  const feel = toggle('glass', '背景透過', !prefs.opaque) + field('motion', '動き', MOTIONS, prefs.motion)
    + `<div class="fld"><button class="btn" type="button" id="hideUi">UIを隠す</button></div>`
  // The sound: a row to each kind, with its switch and its level; the first row is everything, and its switch the mute.
  // A take of a piece is named in full for assistive technology ("Ocean Atelier 1"), and choosing one plays it.
  const mix = (id, name, label, of, key) => `<div class="fld mix">${key}<input class="vol" type="range" id="${id}" name="${name}" aria-label="${of}の音量" min="0" max="100" step="5" value="${prefs[name]}"></div>`
  const kind = (name, label, id, level) => mix(id, level, label, label, `<label class="fld-name" for="set-${name}">${label}</label>${flip(name, prefs[name] === 'on')}`)
  const sound = mix('masterVolume', 'volMaster', '全体', '全体', '<span class="fld-name">全体</span><button class="mute" type="button" id="mute" aria-label="消音"></button>')
    + kind('sfx', '効果音', 'sfxVolume', 'volSfx') + kind('air', '環境音', 'airVolume', 'volAir') + kind('bgm', 'BGM', 'bgmVolume', 'volume')
    + `<fieldset class="fld" data-field="track"><legend class="sr">BGMの曲</legend><ul class="songs">${BGM.groups.map((g) => `<li><b class="song" lang="en">${esc(g.name)}</b><span class="song-now" aria-hidden="true"></span>
      <div class="seg takes">${g.tracks.map((id, i) => `<label><input type="radio" name="track" value="${esc(id)}" aria-label="${esc(g.name)} ${i + 1}"${id === prefs.track ? ' checked' : ''}><span>${i + 1}</span></label>`).join('')}</div></li>`).join('')}</ul></fieldset><p class="sr" id="bgmNow" role="status"></p>`
    + toggle('away', '非表示時再生', prefs.away === 'keep', { title: 'ほかのタブを開いているときや、ブラウザーを最小化しているときも、音を流します' })
  const groups = [{ key: 'look', label: '景色', body: look }, { key: 'draw', label: '表示', body: draw }, { key: 'feel', label: 'UI', body: feel }, { key: 'sound', label: 'サウンド', body: sound }]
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
  // going back to a page while the UI is hidden brings the UI back with it
  if (next.area && root.dataset.ui === 'hidden' && !shoot) setUiHidden(false)
  const sameArea = next.area === route.area, was = route.area
  route = next
  const page = PAGE[route.area]
  root.dataset.view = page ? 'sheet' : 'lobby'
  $('lobby').inert = !!page
  topics.suspend(!!page || root.dataset.ui === 'hidden')
  const current = page?.under ?? route.area
  // (a link out of the site is never the current page: it only ever leads away)
  for (const a of AREAS) { const link = $('dock-' + a.key); if (a.key === current && !a.out) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current') }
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
    if (page.key === 'settings') bindSettings()
    const now = sheet.querySelector('.pick')
    if (now) {
      if (kept) { now.scrollLeft = kept.left; now.scrollTop = kept.top }
      now.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    // from the row of names the focus goes to the work now shown (after Back that is not the link last used)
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
    const { name, type } = e.target
    const value = type === 'checkbox' ? (e.target.checked ? 'on' : 'off') : e.target.value
    if (name === 'glass') prefs.opaque = value === 'off'
    else if (name === 'away') prefs.away = value === 'on' ? 'keep' : 'stop'
    else if (LEVELS.includes(name)) prefs[name] = +value
    else if (name in prefs) pick(name, value)
    if (name === 'track') pick('bgm', 'on')   // a track that is chosen is played
    save(); applyPrefs(name)
    cue(type === 'checkbox' ? value : 'change', { name, value })   // (a switch says which way it went)
    if (name === 'scene') saySky()
    settingsStatus()
  })
  // what silences everything is "on" when the sound comes back
  $('mute').addEventListener('click', () => { prefs.mute = prefs.mute === 'on' ? 'off' : 'on'; save(); applyPrefs('mute'); cue(prefs.mute === 'on' ? 'off' : 'on'); settingsStatus() })
  $('hideUi').addEventListener('click', () => setUiHidden(true))
  // the track that is chosen already says nothing when it is pressed again: pressed while the music is off, it starts it,
  // as every other track does
  $('settings').addEventListener('click', (e) => {
    if (e.target.name !== 'track' || e.target.value !== prefs.track || prefs.bgm === 'on') return
    pick('bgm', 'on'); save(); applyBgm(true)
  })
  // a level follows its slider while it moves (it is kept once it is let go), and the slider is filled up to its knob
  for (const input of $('settings').querySelectorAll('.vol')) {
    const fill = () => input.style.setProperty('--v', `${input.value}%`)
    input.addEventListener('input', () => { prefs[input.name] = +input.value; fill(); applyBgm(true) })
    fill()
  }
  showBgm()
  settingsStatus()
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
// What in the settings follows from the rest: what cannot be chosen now, and whether the resident could not be had.
const NO_RESIDENT = '<span>読込失敗</span><button class="btn" type="button" id="residentRetry">再試行</button>'
function settingsStatus() {
  const form = $('settings')
  if (!form) return
  const phase = phaseOf(hour()), room = spaceMode() === 'room' && !flat
  // the pictures of the scenes follow the hour that is being drawn
  for (const img of form.querySelectorAll('img[data-scene]')) { const src = `${BASE_URL}assets/stills/${phase}-${img.dataset.scene}-t.webp`; if (img.getAttribute('src') !== src) img.src = src }
  const view = form.querySelector('[data-field="view"]')
  view.disabled = prefs.quality === 'still'
  view.title = view.disabled ? '画質が「静止画」のときは選べません' : ''
  // the resident is only ever in the 3D room
  const { resident: her, roam } = form.elements
  her.disabled = unpeopled || !room
  roam.disabled = !peopled() || !room
  her.title = room ? '' : '3D空間を表示しているときだけ選べます'
  roam.title = roam.disabled ? '住人がいるときだけ選べます' : ''
  const lost = prefs.resident === 'on' && room && residentLost, says = $('residentLost')
  if (!!says.firstChild !== lost) {
    says.innerHTML = lost ? NO_RESIDENT : ''
    $('residentRetry')?.addEventListener('click', () => { stage?.setResident(false); applyPrefs('resident'); settingsStatus(); her.focus() })
  }
  const muted = prefs.mute === 'on'
  $('mute').setAttribute('aria-pressed', muted)
  $('mute').innerHTML = icon(muted ? 'mute' : 'sound', 22)
}
function applyPrefs(changed) {
  if (prefs.opaque) root.dataset.opaque = ''; else delete root.dataset.opaque
  if (reduced()) root.dataset.motion = 'reduce'; else delete root.dataset.motion
  root.dataset.scene = prefs.scene
  tick()
  if (!changed || changed === 'motion') topics.refresh()
  if (!changed || changed === 'scene') { stage?.setScene(SCENES.findIndex((s) => s.key === prefs.scene), !changed); syncBackdrop() }
  if (!changed || changed === 'view' || changed === 'quality') applySpace()
  if (changed === 'time') stage?.wake()
  if (changed === 'resident') { residentLost = false; stage?.setResident(peopled()) }
  if (changed === 'roam') stage?.setStrolls(prefs.roam === 'on')
  if (changed === 'track' || changed in SOUND) applyBgm(true)
}

// ------------------------------------------------------------------ hiding the UI
$('restore').innerHTML = icon('eye', 22)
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
  const name = `${root.dataset.phase ?? phaseOf(hour())}-${prefs.scene}`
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
// Nothing here blocks the lobby. While the room is on its way only the line under the site's name shows it; the words
// are for assistive technology. The note at the foot of the screen appears when there is something to press.
const STEP_TEXT = { sky: 'ロビーを準備しています', download: '3D空間を読み込んでいます', build: '3D空間を準備しています' }
let slowTimer = 0, noteKey = '', step = null
function setNote(key, text, { quiet = false, action = null } = {}) {
  const note = $('spaceNote')
  note.toggleAttribute('data-on', !shoot && !!(action || (text && !quiet)))
  if (noteKey === key) return
  noteKey = key
  $('spaceText').textContent = text
  $('spaceText').className = quiet ? 'sr' : ''
  const button = $('spaceAction'), left = !action && document.activeElement === button
  button.hidden = !action
  if (left) ($('sheetTitle') ?? $('dock-settings')).focus({ preventScroll: true })   // the keyboard keeps its place
  if (action) { button.textContent = action.label; button.onclick = action.run }
}
function setSpace(status, detail) {
  root.dataset.space = status
  const loading = status === 'loading'
  if (!loading) { clearTimeout(slowTimer); slowTimer = 0; delete root.dataset.slow }
  const known = loading && detail?.step === 'download' && detail.total > 0
  root.style.setProperty('--load', known ? (detail.loaded / detail.total).toFixed(3) : '0')
  if (known) root.dataset.load = 'known'; else delete root.dataset.load
  if (loading) {
    // after a while, the still image is offered instead
    step = detail
    if (!slowTimer) slowTimer = setTimeout(() => { root.dataset.slow = ''; setSpace('loading', step) }, 9000)
    const slow = 'slow' in root.dataset
    setNote(detail.step + (slow ? '-slow' : ''), STEP_TEXT[detail.step],
      { quiet: true, action: slow ? { label: '静止画にする', run() { pick('quality', 'still'); save(); applyPrefs('quality'); if (route.area === 'settings') applyRoute() } } : null })
  } else if (status === 'failed') setNote(status, '3D読込失敗', { action: { label: '再試行', run() { stage?.retry() } } })
  else if (status === 'lost') setNote(status, '3D停止', { action: { label: '再開', run() { location.reload() } } })
  else setNote('', '')
}

// ------------------------------------------------------------------ 3D stage
// Every terminal of the room has a small sign that rises from it and names it, and the cursor of the lobby closes round
// its screen (stage.js places both). The sign is a button, so the keyboard reaches a terminal as the pointer does: Tab
// goes to it (the sign shows and the terminal lights up, as under the pointer), Enter or Space opens it. The signs can
// be reached only while the room is on screen and nothing covers it (style.css); the pointer still presses the terminal
// itself. The group of them is named "部屋の端末" (index.html).
const tags = {}
const tagList = $('tags').appendChild(document.createElement('ul'))
for (const a of TERMINALS) {
  const el = document.createElement('li')
  el.className = 'tag'
  el.innerHTML = `<i class="tag-aim"></i><button type="button" class="tag-plate plate" id="term-${a.key}">${a.label}</button>`
  tagList.appendChild(el)
  const button = el.querySelector('button')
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
  if (a.out) return [a.term, { title: a.label, color: '#9fb4d6', img: null, link: a.key }]
  return [a.term, { title: first?.title ?? null, color: first?.color ?? '#9fb4d6', img: first?.image?.src ?? null }]
}))
const areaOfTerm = Object.fromEntries(TERMINALS.map((a) => [a.term, a.key]))

let stage = null, stagePromise = null, flat = false   // flat: this browser draws no 3D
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
      onLevel(level) { if (prefs.quality === 'auto') store('sessionStorage', 'pirafu-lobby-level', level) },
      onCharacter(she) { resident = !!she; residentLost = !she; if (she) steps.warm(); settingsStatus() },
      // her steps are heard once the lobby is at rest
      onFeet(what, heard) { if (!settled) return; if (what === 'walk') steps.ahead(); else cue('step', heard) },
    })
    stage.setScene(SCENES.findIndex((s) => s.key === prefs.scene), true)
    if (query.has('debug') || import.meta.env.DEV || shoot) window.__lobby = { stage, prefs, DATA, debug: stage.debug, bgm, TUNES, audio, sfx, air }
  }).catch((err) => {
    // Without WebGL the lobby still works as a page: the still stays, and every work is a link away.
    console.error(err)
    flat = true
    setSpace('none')
    settingsStatus()
  })
  return stagePromise
}
function applySpace() {
  const mode = spaceMode()
  root.dataset.mode = mode
  applyAir()
  syncBackdrop()
  if (mode === 'still') { stage?.pause(true); setSpace('still'); return }
  if (flat) { setSpace('none'); return }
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
  stage.setSheet(docked ? innerWidth - sheet.offsetLeft : 0)
  stage.focus(page?.term ?? null)
  stage.setPicking(!page && root.dataset.ui !== 'hidden')
  // the terminal of the open area shows the work that is open
  if (page?.term) stage.setScreen(page.term, shownWork?.image ? BASE_URL + shownWork.image.src : null)
}

// ------------------------------------------------------------------ start
// The UI goes on screen first; only then is the 3D side asked for.
renderDock()
applyRoute(true)
tick()
if (prefs.opaque) root.dataset.opaque = ''
if (reduced()) root.dataset.motion = 'reduce'
root.dataset.scene = prefs.scene
applyBgm(false)
const settle = () => { settled = true; sfx.warm('ui'); greet() }
// On a first visit the four terminals light up one after the other, once the room is there: they are more than
// furniture. Not for whoever has gone somewhere already.
const SEEN = 'pirafu-lobby-entered'
let greets = !shoot && !reduced() && query.get('greet') !== 'off' && !store('localStorage', SEEN)
store('localStorage', SEEN, '1')
function greet() {
  if (!greets || !settled || root.dataset.space !== 'ready') return
  greets = false
  setTimeout(() => { if (!route.area && root.dataset.ui !== 'hidden' && !reduced()) stage.greet() }, 900)
}
setInterval(tick, 1000)
for (const shape of [narrow, low]) shape.addEventListener('change', () => { sheet.querySelector('.tabs')?.setAttribute('aria-orientation', low.matches ? 'vertical' : 'horizontal'); syncStage() })
phone.addEventListener('change', () => { if (prefs.view === 'auto') applySpace(); settingsStatus() })
systemReduced.addEventListener('change', () => applyPrefs('motion'))
if (query.get('ui') === 'hidden' || shoot) setUiHidden(true)
root.dataset.ready = ''
requestAnimationFrame(() => requestAnimationFrame(() => { applySpace(); setTimeout(settle, 600) }))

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
