// The way in, as it is played: a system starts, and the world inside it unfolds.
//   power     a point becomes the horizon, exactly where the sea's horizon will be
//   system    a ring is drawn on it; the name and the hour rise out of the line, the six entries appear
//   world     once there is something of the room to show, the ring opens like an eye: it is a porthole onto it
//   lobby     the porthole grows into the whole screen, and what the system showed becomes the lobby's own:
//             the ring goes up to the ring light, the name and the hour to the title bar, the entries into the dock
// Nothing says "ready" before the room is there: the porthole only opens when it is.
// Until the porthole opens, everything moves by transform and opacity alone, one animation to an element: the page
// is busy setting up the room for about half a second then, and only such movements keep going (see kit.js).
// What comes after the porthole opens is started only once the room is known to be there (the timeline's gate).
import { E, cut, fadeIn, fadeOut, fly, frameIn, h, letters, roomLines, sv, swapIn, wipe } from './kit.js'
import { cue } from '../cues.js'
import { MARK } from '../icons.js'

export function build({ el, tl, W, H, cam, hint, show, short, ui, ready, time, sky }) {
  const narrow = W <= 700
  const CX = W / 2, HY = Math.round(cam.horizon)
  const R = Math.max(12, Math.round(Math.min(W, H) * (narrow ? 0.2 : 0.17)))
  const art = cam.room ? roomLines(cam) : null
  // as far as the porthole has to grow to leave the screen
  const far = Math.ceil(Math.hypot(Math.max(CX, W - CX), Math.max(HY, H - HY))) + 4
  el.style.setProperty('--in-cx', CX + 'px')
  el.style.setProperty('--in-cy', HY + 'px')
  el.style.setProperty('--in-r', R + 'px')
  el.style.setProperty('--in-far', far + 'px')

  // the veil is a ring so wide that it covers the screen, with the porthole as its hole, and two lids that keep
  // the porthole shut until the world is there
  const veil = h('div', 'in-veil')
  const lid = h('div', 'in-lid', '<b></b><b></b>')
  const horizon = h('i', 'in-horizon')
  const fig = sv('svg', { class: 'in-fig', viewBox: `0 0 ${W} ${H}`, width: W, height: H })
  // the lines of the room, drawn faintly on the veil just before the porthole passes over them
  const ghost = art ? [...art.ribs.slice(1), ...art.floor].map((d) => `<path class="in-ghost" d="${d}" pathLength="1"/>`).join('') : ''
  fig.innerHTML = `${ghost}<circle class="in-wait" cx="${CX}" cy="${HY}" r="${R}" pathLength="1"/><circle class="in-ring" cx="${CX}" cy="${HY}" r="${R}"/>`
  // the ring as it is first seen: the same circle on a sheet of its own, which can be uncovered without drawing
  const B = R + 3
  const first = h('div', 'in-first in-wipe', `<svg viewBox="${CX - B} ${HY - B} ${2 * B} ${2 * B}" width="${2 * B}" height="${2 * B}"><circle class="in-ring" cx="${CX}" cy="${HY}" r="${R}"/></svg>`)
  Object.assign(first.style, { left: CX - B + 'px', top: HY - B + 'px', width: 2 * B + 'px', height: 2 * B + 'px' })
  el.append(veil, lid, horizon, fig, first)
  const ring = fig.querySelector('.in-ring')

  // ---------------------------------------------------------------- what stands on the line
  const riser = (html, cls) => `<span class="in-fly ${cls}"><span class="in-rise">${html}</span></span>`
  const left = h('div', 'in-left', `${riser(`<span class="in-mark">${MARK}</span>`, 'in-at-mark')}${riser(`<span lang="en">${letters('Pirafu2411 Playground')}</span>`, 'in-name')}<span class="in-sub" lang="en"><span>Creative Lobby</span></span>`)
  const right = h('div', 'in-right', `${riser(letters(time), 'in-time')}<span class="in-sub"><span>${sky[0]}<i></i>${sky[1]}</span></span>`)
  let stacked = narrow
  if (!short) {
    el.append(left)
    // where the name does not fit beside the ring, it stands under it, and the hour is left to the title bar
    if (!stacked && left.getBoundingClientRect().left < 20) stacked = true
    if (stacked) el.classList.add('is-stacked'); else el.append(right)
  }
  // The six entries wait above their places in the dock, where there is room for them under the ring. With the
  // name under the ring (a tall screen) they wait further up, close under the name, so that the line, the ring,
  // the name and the entries are one group and not two ends of the screen.
  const room = ui.icons.length ? ui.icons[0].rect.top - (HY + R) - (stacked ? 96 : 14) : 0
  const lift = Math.min(stacked ? Math.max(56, Math.floor(room) - 100) : 84, Math.floor(room))
  const icons = h('div', 'in-icons', ui.icons.map(({ src, rect }) => `<img src="${src}" alt="" width="${rect.width}" height="${rect.height}">`).join(''))
  const entries = !short && lift >= 20
  if (entries) {
    el.append(icons)
    ;[...icons.children].forEach((img, i) => Object.assign(img.style, { left: ui.icons[i].rect.left + 'px', top: ui.icons[i].rect.top - lift + 'px' }))
  }

  // ---------------------------------------------------------------- power, system
  const T = short ? { line: 0, ring: 40, gate: 260 } : { line: 60, ring: 280, gate: 1100 }
  // what a sound of the way in may answer (cues.js). The brief version says only that it begins, opens and lands.
  const say = (name, at) => tl.cue(at, () => cue('boot-' + name, { short }))
  say('power', T.line)
  if (!short) say('ring', T.ring)
  tl.add(horizon, [{ transform: 'scaleX(.004)' }, { transform: 'scaleX(1)' }], { at: T.line, dur: short ? 180 : 420, ease: E.open })
  // The ring comes from the left. The one that can be stretched (in the figure) takes its place later, at the
  // gate: a part of an SVG is switched on by the page itself, and until the gate the page may be busy with the room.
  wipe(tl, first, 'left', { at: T.ring, dur: short ? 200 : 400, ease: E.move })
  cut(tl, first, T.gate, false)
  cut(tl, ring, T.gate)
  if (!short) {
    const up = [{ transform: 'translateY(108%)' }, { transform: 'none' }]
    say('name', 520)
    if (entries) say('icons', 840)
    tl.add(left.querySelector('.in-mark'), up, { at: 520, dur: 340, ease: E.arrive })
    left.querySelectorAll('.in-name i').forEach((c, i) => tl.add(c, up, { at: 550 + i * 12, dur: 400, ease: E.arrive }))
    if (!stacked) right.querySelectorAll('.in-time i').forEach((c, i) => tl.add(c, up, { at: 680 + i * 26, dur: 380, ease: E.arrive }))
    // the six entries come up from the middle outwards
    if (entries) [2, 3, 1, 4, 0, 5].forEach((n, i) => { const img = icons.children[n]; if (img) tl.add(img, [{ transform: 'translateY(22px) scale(.4)', opacity: 0 }, { opacity: 1, offset: .3 }, { transform: 'none', opacity: 1 }], { at: 840 + i * 38, dur: 320, ease: E.pop }) })
  }

  // ---------------------------------------------------------------- world: the porthole opens only when there is something to see
  const G = T.gate
  tl.gate(G, ready, { onWait(on) { fig.classList.toggle('is-waiting', on) } })
  say('open', G + 1)   // (a cue at the gate itself would be called on reaching it, before it is passed)
  const [top, bottom] = lid.children, blink = short ? 200 : 340
  tl.add(top, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], { at: G, dur: blink, ease: E.arrive })
  tl.add(bottom, [{ transform: 'none' }, { transform: 'translateY(101%)' }], { at: G, dur: blink, ease: E.arrive })
  // how to cut it short is said while the system starts, and for as long as the room is waited for
  if (hint) { fadeIn(tl, hint.firstElementChild, 460, 200, .8); fadeOut(tl, hint, G + 200, 150) }
  fig.querySelectorAll('.in-ghost').forEach((p, i) => tl.add(p, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { at: G + 60 + i * 40, dur: 380, ease: E.draw }))

  // ---------------------------------------------------------------- lobby: everything goes to its place
  const I = G + (short ? 160 : 440), D = short ? 560 : 760
  if (!short) say('expand', I)
  say('land', I + (short ? 380 : 660))
  tl.add(veil, [{ transform: 'none' }, { transform: `scale(${(far / R).toFixed(3)})` }], { at: I, dur: D, ease: E.open })
  fadeOut(tl, horizon, I + 60, 260)
  fig.querySelectorAll('.in-ghost').forEach((p) => fadeOut(tl, p, I + (short ? 260 : 440), short ? 300 : 400))
  // the ring: up onto the ring light where the room has one, otherwise out with the porthole's edge
  const to = art ? art.ringBox : { cx: CX, cy: HY, rx: far, ry: far }
  tl.add(ring, [{ transform: 'none' }, { transform: `translate(${(to.cx - CX).toFixed(1)}px, ${(to.cy - HY).toFixed(1)}px) scale(${(to.rx / R).toFixed(4)}, ${(to.ry / R).toFixed(4)})` }], { at: I, dur: art ? (short ? 540 : 700) : D, ease: art ? E.move : E.open })
  fadeOut(tl, ring, I + (art ? (short ? 440 : 720) : 260), art ? (short ? 160 : 240) : 360)

  const S = I + (short ? 60 : 120)
  tl.cue(S, show)
  frameIn(tl, ui, H, S)
  if (!short) {
    for (const sub of el.querySelectorAll('.in-sub')) { cut(tl, sub.firstElementChild, 820); cut(tl, sub, I, false) }
    // the name and the hour travel to the title bar and are swapped for the bar's own the moment they land
    const land = I + 660
    const size = (node) => parseFloat(getComputedStyle(node).fontSize)
    const name = left.querySelector('.in-name'), hour = right.querySelector('.in-time')
    if (ui.mark) { fly(tl, left.querySelector('.in-at-mark'), ui.mark, { at: I + 60, dur: 600, anchor: 'center' }); swapIn(tl, document.getElementById('mark'), land, G) }
    if (ui.name) { fly(tl, name, ui.name, { at: I + 60, dur: 600, scale: ui.nameSize / size(name) }); swapIn(tl, document.querySelector('.bar-name'), land, G) }
    if (ui.time && !stacked) { fly(tl, hour, ui.time, { at: I + 100, dur: 560, scale: ui.timeSize / size(hour) }); swapIn(tl, document.getElementById('barTime'), land, G) }
    for (const part of el.querySelectorAll('.in-fly')) cut(tl, part, land, false)
    // the entries settle into the dock as its slab comes up under them
    if (entries) {
      tl.add(icons, [{ transform: 'none' }, { transform: `translateY(${lift}px)` }], { at: S, dur: 440, ease: E.arrive })
      cut(tl, icons, S + 440, false)
      for (const img of document.querySelectorAll('#dock .dk-art img')) swapIn(tl, img, S + 440, G)
    }
  }
  tl.hold(I + (short ? 600 : 980))
}
