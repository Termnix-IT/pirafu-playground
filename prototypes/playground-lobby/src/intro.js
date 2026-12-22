// The way into the lobby: a system starts on a dark veil, shows the world through a porthole, and the porthole grows.
// It is a layer of plain HTML, CSS and a little SVG over the lobby. The lobby loads behind it exactly as it does
// without it: the still, then the live room. The layer only decides when the veil opens and when the UI comes in.
// What is played is in intro/system.js; this file decides who sees it, lets it be cut short, and hands over.
//
// Who sees what:
//   the first visit                         the whole of it (about 2.5 s; any click or key cuts it short)
//   a later visit, in a new tab             the brief version, about 1 s (the line, the ring, and the porthole opens at once)
//   again in the same tab, a reload,
//   back/forward, a link to a work or page  nothing: the lobby is there at once
//   reduced motion                          the veil only fades
// ?intro=full|short|off chooses by hand, for trying it and for the checks. ?shoot, ?debug and ?ui=hidden go without.
// With ?intro=full or short, &slow=3000 lets the room seem to arrive that much later, and &at=1200 stops at that
// moment (ms) and stays there.
import { camera, h, timeline, uiRects } from './intro/kit.js'
import { cue } from './cues.js'
import { build } from './intro/system.js'

const root = document.documentElement
const SEEN = 'pirafu-lobby-entered'
// the storage is named, not handed over: where it is blocked, even reaching for it throws
const read = (area) => { try { return window[area].getItem(SEEN) } catch { return null } }
const write = (area) => { try { window[area].setItem(SEEN, '1') } catch { /* storage may be unavailable */ } }
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function kind(query) {
  // only on the way into the lobby itself: a link to a work or a page opens that at once
  if (location.hash.replace(/^#\/?/, '') !== '') return null
  const asked = query.get('intro')
  // the scripts that take pictures of the room want the room alone (and leave no mark of a visit)
  if (asked === 'off' || query.has('shoot') || query.has('debug') || query.get('ui') === 'hidden') return null
  const seenHere = read('sessionStorage'), seenBefore = read('localStorage')
  write('sessionStorage'); write('localStorage')
  if (asked === 'full' || asked === 'short') return asked
  const nav = performance.getEntriesByType('navigation')[0]?.type
  if (seenHere || nav === 'reload' || nav === 'back_forward') return null
  return seenBefore ? 'short' : 'full'
}

function create() {
  const query = new URLSearchParams(location.search)
  const which = kind(query)
  if (!which) return null
  // (a window too low for the name and the entries gets the brief version as well)
  const short = which === 'short' || innerHeight < 300, byHand = query.has('intro')
  root.dataset.intro = short ? 'short' : 'full'
  const el = h('div')
  el.id = 'intro'
  el.setAttribute('aria-hidden', 'true')
  if (short) el.dataset.short = ''
  document.body.appendChild(el)

  let tl = null, over = false, showUi = () => { root.dataset.ready = '' }, shown = false, size = null
  // Nothing may leave the visitor behind the veil. Until the way in begins (`run`), a page that stops on an error,
  // or takes far too long, shows what there is of the lobby; after that the watchdog knows how long it may take.
  let watchdog = setTimeout(skip, 30000)
  addEventListener('error', skip)
  addEventListener('unhandledrejection', skip)
  // once the lobby is shown it can be used: the layer no longer takes the pointer (a click then both reaches the
  // lobby and cuts the rest of the intro short)
  const show = () => { if (!shown) { shown = true; showUi(); el.style.pointerEvents = 'none' } }
  function end() {
    removeEventListener('error', skip)
    removeEventListener('unhandledrejection', skip)
    removeEventListener('pointerdown', skip, true)
    removeEventListener('keydown', onKey, true)
    removeEventListener('focusin', skip, true)
    removeEventListener('resize', onResize)
    document.removeEventListener('visibilitychange', onHide)
    clearTimeout(watchdog)
    el.remove()
    delete root.dataset.intro
  }
  // cutting it short: the lobby is there at once, and the layer fades over it
  function skip() {
    if (over) return
    over = true
    root.dataset.intro = 'cut'   // the panels come in at once, not after the wait the porthole asked of them
    cue('boot-skip')
    try { tl?.skip() } catch (err) { console.error(err) }
    show()
    // whatever has gone wrong with the intro, the layer goes
    try { el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }); setTimeout(end, 220) } catch { end() }
  }
  // It is laid out for the window as it was when it began, and a hidden tab plays nothing: either way the lobby
  // is simply there. (The address bar of a phone coming and going changes the height a little; that is let be.)
  function onResize() { if (size && (innerWidth !== size[0] || Math.abs(innerHeight - size[1]) > 120)) skip() }
  function onHide() { if (document.hidden) skip() }
  // Tab is left alone: it moves the focus into the lobby, and focus arriving there cuts the intro short as well
  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
    skip()
  }
  addEventListener('pointerdown', skip, true)
  addEventListener('keydown', onKey, true)
  addEventListener('focusin', skip, true)
  addEventListener('resize', onResize)
  document.addEventListener('visibilitychange', onHide)

  return {
    /** Takes the layer away at once: there is no lobby to show behind it. */
    leave() { over = true; end() },
    /**
     * Plays it. `sceneReady` resolves once there is something of the room to show; the porthole waits for it, but
     * not for long. `view` says what the lobby shows ('room', 'still' or 'sky'), `sky` names the hour and the view.
     */
    async run({ sceneReady, reduced, showUi: showLobby, view, sky }) {
      showUi = showLobby
      clearTimeout(watchdog)
      removeEventListener('error', skip)
      removeEventListener('unhandledrejection', skip)
      // cut short before the lobby could be shown (a key pressed while the page was still starting): it is shown now
      if (over) { showLobby(); return }
      // (a tab opened in the background plays nothing either: the lobby is simply there when it is looked at)
      if (reduced || document.hidden) { skip(); return }
      try {
        let ready = false
        const slow = byHand ? +query.get('slow') || 0 : 0
        Promise.all([sceneReady, slow ? wait(slow) : null]).then(() => { ready = true })
        // letters are measured and carried onto the title bar, so their face should be there first
        await Promise.race([document.fonts?.load('600 16px Sora'), wait(300)])
        if (over) return
        const W = innerWidth, H = innerHeight
        size = [W, H]
        tl = timeline()
        const hint = short ? null : h('p', 'in-hint', `<span>${matchMedia('(pointer: coarse)').matches ? 'タップでスキップ' : 'クリックかキーでスキップ'}</span>`)
        if (hint) el.append(hint)
        build({ el, tl, W, H, hint, show, short, cam: camera(view, W, H), ui: uiRects(), ready: () => ready, time: document.getElementById('barTime')?.textContent ?? '', sky })
        el.dataset.on = ''   // the veil with the porthole is in place: the plain cover under it goes
        if (byHand && query.has('at')) { tl.seek(+query.get('at')); return }   // one frame, kept on screen
        // should the clock never get going, the lobby is not left behind the veil
        watchdog = setTimeout(skip, tl.total + tl.cap + 2500)
        await tl.play()
        if (over) return
        over = true
        show()
        end()
      } catch (err) {
        // an intro that breaks must not keep anybody out of the lobby
        console.error(err)
        over = false
        skip()
      }
    },
  }
}

// built at once, so that the veil is what the first paint shows
export const intro = create()
