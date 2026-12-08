// The way into the lobby: a veil with the site's mark, a line of light on the horizon, and the line opening into the room.
// It is a layer of plain HTML and CSS over the lobby. The lobby loads behind it exactly as it does without it:
// the still, then the live room. The layer only decides when the veil opens and when the UI comes in.
//
// Who sees what:
//   the first visit                         the whole of it (about 2.5 s; any click or key cuts it short)
//   a later visit, in a new tab             the brief version (no mark; the glint opens at once)
//   again in the same tab, a reload,
//   back/forward, a link to a work or page  nothing: the lobby is there at once
//   reduced motion                          the veil only fades
// ?intro=full|short|off chooses by hand, for trying it and for the checks. ?shoot, ?debug and ?ui=hidden go without.
import { MARK } from './icons.js'

const root = document.documentElement
const SEEN = 'pirafu-lobby-entered'
const read = (storage) => { try { return storage.getItem(SEEN) } catch { return null } }
const write = (storage) => { try { storage.setItem(SEEN, '1') } catch { /* storage may be unavailable */ } }

function kind() {
  // only on the way into the lobby itself: a link to a work or a page opens that at once
  if (location.hash.replace(/^#\/?/, '') !== '') return null
  const seenHere = read(sessionStorage), seenBefore = read(localStorage)
  write(sessionStorage); write(localStorage)
  const query = new URLSearchParams(location.search)
  const asked = query.get('intro')
  // the scripts that take pictures of the room want the room alone
  // TRIAL: ?boot plays a sketch of another way in instead (boot/gate.js)
  if (asked === 'off' || query.has('boot') || query.has('shoot') || query.has('debug') || query.get('ui') === 'hidden') return null
  if (asked === 'full' || asked === 'short') return asked
  const nav = performance.getEntriesByType('navigation')[0]?.type
  if (seenHere || nav === 'reload' || nav === 'back_forward') return null
  return seenBefore ? 'short' : 'full'
}

function create() {
  const which = kind()
  if (!which) return null
  const short = which === 'short'
  root.dataset.intro = 'hold'
  const el = document.createElement('div')
  el.id = 'intro'
  el.setAttribute('aria-hidden', 'true')
  if (short) el.dataset.short = ''
  const hint = matchMedia('(pointer: coarse)').matches ? 'タップでスキップ' : 'クリックかキーでスキップ'
  el.innerHTML = `<div class="in-veil"></div><i class="in-line"></i>
    <p class="in-brand"><span class="in-mark">${MARK}</span><span class="in-name" lang="en">Pirafu2411 Playground</span></p>
    ${short ? '' : `<p class="in-hint">${hint}</p>`}`
  document.body.appendChild(el)

  let over = false, timers = [], showUi = () => {}
  const set = (step) => { root.dataset.intro = step }
  const wait = (ms) => new Promise((resolve) => timers.push(setTimeout(resolve, ms)))
  function end() {
    over = true
    for (const t of timers) clearTimeout(t)
    removeEventListener('pointerdown', skip, true)
    removeEventListener('keydown', onKey, true)
    removeEventListener('focusin', skip, true)
    el.remove()
    delete root.dataset.intro
  }
  // cutting it short: the veil goes at once and the lobby is there
  function skip() {
    if (over) return
    over = true
    for (const t of timers) clearTimeout(t)
    el.dataset.cut = ''
    set('open')
    showUi()
    setTimeout(end, 240)
  }
  // Tab is left alone: it moves the focus into the lobby, and focus arriving there cuts the intro short as well
  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
    skip()
  }
  addEventListener('pointerdown', skip, true)
  addEventListener('keydown', onKey, true)
  addEventListener('focusin', skip, true)

  return {
    /** Plays it. `sceneReady` resolves once there is something of the room to show; it is waited for, but not for long. */
    async run({ sceneReady, reduced, showUi: show }) {
      showUi = show
      if (reduced) { skip(); return }
      if (!short) {
        await wait(650); if (over) return
        set('line')
        await wait(480); if (over) return
      }
      await Promise.race([sceneReady, wait(short ? 500 : 1500)]); if (over) return
      set('open')
      await wait(short ? 220 : 480); if (over) return
      show()
      await wait(short ? 380 : 760); if (over) return
      end()
    },
  }
}

// built at once, so that the veil is what the first paint shows
export const intro = create()
