// TRIAL (Phase 7.3.1) c: retro-future terminal. The visitor is in front of one of the room's own kind of
// machine: a cream case, a dark screen. The screen switches on, types the name, lists the four areas with the
// number of works in each, and waits for the room. When the room is there, the screen shows it (the lobby's real
// picture, small), and the view goes into the screen until the screen is all there is.
import { E, cut, h, shown, wipe } from './kit.js'
import { MARK } from '../icons.js'

const WORD = { games: 'Game', tools: 'Tool', lab: 'Lab', media: 'Media' }   // as on the signposts in the room

export function build({ el, tl, W, H, hint, lobby, show, short, phone, ready }) {
  const K = phone ? 0.8 : 0.6
  const sw = Math.round(W * K), sh = Math.round(H * K), sx = Math.round((W - sw) / 2), sy = Math.round((H - sh) / 2 - H * 0.035)
  const place = (node) => Object.assign(node.style, { left: sx + 'px', top: sy + 'px', width: sw + 'px', height: sh + 'px' })
  // the case is everything around the screen; the screen is a hole in it
  const hole = h('div', 'c-hole', '<i class="c-rim"></i><i class="c-led"><b></b></i><span class="c-plate" lang="en">Playground</span>')
  const screen = h('div', 'c-screen', `<div class="c-on" lang="en">
    <p class="c-l1 bt-wipe"><span>Pirafu2411 Playground</span></p><p class="c-l2">Creative Lobby</p>
    <ul class="c-rows">${lobby.areas.filter((a) => a.count !== null).map((a) => `<li><span>${WORD[a.key] ?? a.key}</span><i></i><b>${a.count}</b></li>`).join('')}</ul>
    <p class="c-space"><span>Space</span><i class="c-busy"></i><b>OK</b></p>
    <span class="c-mark bt-wipe"><span class="bt-mark">${MARK}</span></span></div>`)
  place(hole); place(screen)
  el.append(hole, screen)
  const q = (sel) => screen.querySelector(sel)
  const on = q('.c-on')
  // the lobby itself, small, behind the screen
  const picture = [document.getElementById('gl'), document.getElementById('backdrop')].filter(Boolean)
  tl.finished.then(() => { for (const part of picture) part.style.transformOrigin = '' })

  const G = short ? 200 : 1180
  cut(tl, hole.querySelector('.c-led b'), short ? 0 : 100)
  if (!short) {
    tl.add(on, [{ transform: 'scaleY(.004)' }, { transform: 'none' }], { at: 180, dur: 220, ease: E.arrive })
    wipe(tl, q('.c-l1'), 'left', { at: 400, dur: 290, ease: 'steps(21, end)' })
    cut(tl, q('.c-l2'), 720)
    screen.querySelectorAll('.c-rows li').forEach((li, i) => cut(tl, li, 800 + i * 70))
    wipe(tl, q('.c-mark'), 'top', { at: 760, dur: 250, ease: 'steps(9, end)' })
    cut(tl, q('.c-space'), 1090)
    tl.cue(G + 1, () => { if (tl.late) screen.dataset.late = '' })
    cut(tl, q('.c-space b'), G + 40)
    cut(tl, q('.c-busy'), G + 40, false)
    shown(tl, hint, 600, G + 100, { rise: 200, fall: 150, to: .8 })
  } else on.remove()
  tl.gate(G, ready)

  // the screen changes over to the room, holds it for a beat, and then the view goes in
  const I = G + (short ? 0 : 240)
  if (!short) cut(tl, on, I, false)
  cut(tl, screen, I + (short ? 0 : 80), false)
  const Z = I + (short ? 220 : 340), D = short ? 640 : 820
  const grow = `translate(${(W / 2 - sx - sw / 2).toFixed(1)}px, ${(H / 2 - sy - sh / 2).toFixed(1)}px) scale(${(1 / K).toFixed(4)})`
  // the screen and the picture in it grow as one; the screen's corners square off as they reach the corners of the view
  tl.add(hole, [{ transform: 'none', borderRadius: '18px' }, { transform: grow, borderRadius: '0px' }], { at: Z, dur: D, ease: E.open })
  for (const part of picture) { part.style.transformOrigin = '0 0'; tl.addReal(part, [{ transform: `translate(${sx}px, ${sy}px) scale(${K})` }, { transform: 'none' }], { at: Z, dur: D, ease: E.open }) }
  tl.cue(Z + D - 300, show)
  tl.hold(Z + D + 140)
}
