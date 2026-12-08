// TRIAL (Phase 7.3.1). Plays one boot sketch: builds it, lets it be cut short, and hands the lobby over at the end.
// Who sees it, and when it is left out, is not decided here: a sketch that is adopted takes the rules of intro.js.
import './boot.css'
import { camera, h, timeline, uiRects } from './kit.js'

const root = document.documentElement
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fade = (el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished.catch(() => {})

export async function play(el, concept, ctx) {
  const { sceneReady, reduced, showUi, query, lobby } = ctx
  let shown = false
  // once the lobby is shown it can be used: the sketch's layer no longer takes the pointer (a click then both
  // reaches the lobby and cuts the rest of the sketch short)
  const show = () => { if (!shown) { shown = true; showUi(); el.style.pointerEvents = 'none' } }
  const close = () => { el.remove(); delete root.dataset.boot }
  // reduced motion: no sketch at all, the cover only fades
  if (reduced) { show(); await fade(el); close(); return }

  // letters are measured and carried onto the title bar, so their face should be there first
  await Promise.race([document.fonts?.load('600 16px Sora'), wait(300)])

  let ready = false
  Promise.all([sceneReady, wait(+query.get('slow') || 0)]).then(() => { ready = true })
  const W = innerWidth, H = innerHeight
  const tl = timeline()
  const hint = h('p', 'bt-hint', matchMedia('(pointer: coarse)').matches ? 'タップでスキップ' : 'クリックかキーでスキップ')
  el.append(hint)
  concept.build({
    el, tl, W, H, hint, lobby, show,
    phone: W <= 700,
    short: query.get('intro') === 'short',
    cam: camera(lobby.mode !== 'sky', W, H),
    ui: uiRects(),
    ready: () => ready,
  })
  el.style.background = 'none'   // the sketch's own veil is in place

  if (query.has('at')) { tl.seek(+query.get('at')); return }   // one frame, kept on screen

  const skip = (e) => { if (!e.target?.closest?.('#boot-panel')) tl.skip() }
  const onKey = (e) => { if (!(e.metaKey || e.ctrlKey || e.altKey || ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key))) skip(e) }
  addEventListener('pointerdown', skip, true)
  addEventListener('keydown', onKey, true)
  addEventListener('focusin', skip, true)
  const how = await tl.play()
  removeEventListener('pointerdown', skip, true)
  removeEventListener('keydown', onKey, true)
  removeEventListener('focusin', skip, true)
  show()
  if (how === 'skipped') await fade(el)
  close()
}
