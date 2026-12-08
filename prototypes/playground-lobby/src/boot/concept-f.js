// TRIAL (Phase 7.3.1) f: multi-window boot. Windows open one after another on a dark desktop, each holding
// something the lobby really has: its name, its areas with the number of works in each, the hour, and the room.
// The room's window shows the whole lobby small (the real picture, scaled down, not a copy); once the room is
// there it is opened, and then it grows until it is the screen. The other windows do not simply close: their
// contents go where the lobby keeps them, the name and the hour to the title bar, the areas into the dock.
import { E, cut, fadeOut, fly, frameIn, h, shown, swapIn } from './kit.js'
import { MARK } from '../icons.js'

export function build({ el, tl, W, H, hint, lobby, show, short, ui, phone, ready }) {
  const K = phone ? 0.55 : 0.54   // how small the lobby is shown in its window
  const V = (phone ? [W * 0.4, H * 0.2] : [W * 0.39, H * 0.17]).map(Math.round).concat([Math.round(W * K), Math.round(H * K)])
  const [vx, vy, vw, vh] = V
  const BOX = phone
    ? { title: [W * 0.05, H * 0.085, W * 0.9, 62], works: [W * 0.05, H * 0.24, W * 0.31, 232], time: [W * 0.05, H * 0.24 + 262, W * 0.31, 84] }
    : { title: [W * 0.06, H * 0.17, Math.max(300, W * 0.29), 96], works: [W * 0.095, H * 0.17 + 96 + 44, Math.max(230, W * 0.2), 206], time: [vx + vw - Math.max(210, W * 0.17) + 46, vy - 66, Math.max(210, W * 0.17), 100] }

  // the desktop: one sheet with a hole where the room's window is
  const hole = (x0, y0, x1, y1) => `polygon(evenodd, 0px 0px, ${W}px 0px, ${W}px ${H}px, 0px ${H}px, 0px 0px, ${x0}px ${y0}px, ${x0}px ${y1}px, ${x1}px ${y1}px, ${x1}px ${y0}px, ${x0}px ${y0}px)`
  const veil = h('div', 'f-veil')
  veil.style.clipPath = hole(vx, vy, vx + vw, vy + vh)
  // the hole is plugged until the room is there
  const plug = h('i', 'f-plug')
  Object.assign(plug.style, { left: vx + 'px', top: vy + 'px', width: vw + 'px', height: vh + 'px' })
  el.append(veil, plug)

  const win = (name, [x, y, w, hh], label, html) => {
    const e = h('div', `f-win f-${name}`, `<span class="f-tab" lang="en">${label}</span><div class="f-pane"><i class="f-bg"></i>${html}</div><div class="f-cover"><i></i><i></i></div>`)
    Object.assign(e.style, { left: Math.round(x) + 'px', top: Math.round(y) - 22 + 'px', width: Math.round(w) + 'px', height: Math.round(hh) + 22 + 'px' })
    el.append(e)
    return e
  }
  // A window is uncovered from its top left corner: two slabs of the desk lie on it, and one slides off to the
  // right, the other downwards. The window itself is not clipped, so what stands in it is painted from the start
  // and can appear on time even while the page is busy setting up the room.
  const T = short ? { view: 80, gate: 420 } : { title: 120, works: 250, time: 370, view: 470, gate: 1080 }
  const G = T.gate, I = G + (short ? 300 : 520), D = short ? 620 : 760, land = I + 640
  const open = (e, at, dur = 260, fall = 140) => {
    const [right, down] = e.querySelector('.f-cover').children
    tl.add(right, [{ transform: 'none' }, { transform: 'translateX(101%)' }], { at, dur, ease: E.arrive })
    tl.add(down, [{ transform: 'none' }, { transform: 'translateY(101%)' }], { at, dur, ease: E.arrive })
    // the tab is there from just after the window opens until the windows hand their contents over
    shown(tl, e.querySelector('.f-tab'), at + 70, I, { fall })
  }
  // what stands in a window: the parts that fly on to the lobby stay until they land, the small print goes when they leave
  const fill = (e, at) => {
    for (const part of e.querySelectorAll('.f-fly')) shown(tl, part, at, land)
    for (const part of e.querySelectorAll('.f-sub')) shown(tl, part, at, I, { fall: 140 })
  }
  const areas = lobby.areas.filter((a) => a.count !== null)
  const view = win('view', V, 'Lobby', '<i class="f-shut"><b></b></i>')
  const title = short ? null : win('title', BOX.title, 'Playground', `<span class="f-fly f-mark"><span class="bt-mark">${MARK}</span></span><span class="f-fly f-name" lang="en">Pirafu2411 Playground</span><span class="f-sub" lang="en">Creative Lobby</span>`)
  const works = short ? null : win('works', BOX.works, 'Works', `<ul>${areas.map((a) => `<li><img class="f-fly" src="${a.art}" alt="" width="34" height="34"><span>${a.label}</span><b>${a.count}</b></li>`).join('')}</ul>`)
  const time = short ? null : win('time', BOX.time, 'Time', `<span class="f-fly f-time">${lobby.time}</span><span class="f-sub">${phone ? '' : lobby.date + '<i></i>'}${lobby.phase.label}<i></i>${lobby.scene.label}</span>`)

  // the lobby itself, small, inside its window
  const small = `translate(${vx}px, ${vy}px) scale(${K})`
  const picture = [document.getElementById('gl'), document.getElementById('backdrop')].filter(Boolean)

  // ---------------------------------------------------------------- the windows open
  if (!short) {
    open(title, T.title)
    fill(title, T.title + 170)
    open(works, T.works)
    works.querySelectorAll('li').forEach((li, i) => cut(tl, li, T.works + 170 + i * 50))
    open(time, T.time)
    fill(time, T.time + 170)
    shown(tl, hint, 560, G + 200, { rise: 200, fall: 150, to: .8 })
  }
  open(view, T.view, 340, 1)

  // ---------------------------------------------------------------- the room's window is opened only when the room is there
  const shut = view.querySelector('.f-shut')
  tl.gate(G, ready, { onWait(on) { shut.classList.toggle('is-waiting', on) } })
  for (const part of [shut, plug]) tl.add(part, [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }], { at: G, dur: 320, ease: E.move })

  // ---------------------------------------------------------------- it grows into the screen; the others hand their contents over
  tl.add(veil, [{ clipPath: hole(vx, vy, vx + vw, vy + vh) }, { clipPath: hole(0, 0, W, H) }], { at: I, dur: D, ease: E.open })
  tl.finished.then(() => { for (const part of picture) part.style.transformOrigin = '' })
  for (const part of picture) { part.style.transformOrigin = '0 0'; tl.addReal(part, [{ transform: small }, { transform: 'none' }], { at: I, dur: D, ease: E.open }) }
  const pane = view.querySelector('.f-pane')
  pane.style.transformOrigin = '0 0'
  tl.add(pane, [{ transform: 'none' }, { transform: `translate(${-vx}px, ${-vy}px) scale(${(1 / K).toFixed(4)})` }], { at: I, dur: D, ease: E.open })
  fadeOut(tl, pane, I + D - 240, 240)

  const S = I + 120
  tl.cue(S, show)
  frameIn(tl, ui, H, S)
  if (!short) {
    for (const w of [title, works, time]) for (const part of w.querySelectorAll('.f-bg, li > span, li > b')) fadeOut(tl, part, I, 140)
    const size = (node) => parseFloat(getComputedStyle(node).fontSize)
    if (ui.mark) { fly(tl, title.querySelector('.f-mark'), ui.mark, { at: I + 40, dur: 600, anchor: 'center' }); swapIn(tl, document.getElementById('mark'), land) }
    if (ui.name) { const n = title.querySelector('.f-name'); fly(tl, n, ui.name, { at: I + 40, dur: 600, scale: ui.nameSize / size(n) }); swapIn(tl, document.querySelector('.bar-name'), land) }
    if (ui.time) { const n = time.querySelector('.f-time'); fly(tl, n, ui.time, { at: I + 90, dur: 550, scale: ui.timeSize / size(n) }); swapIn(tl, document.getElementById('barTime'), land) }
    // the areas drop into their places in the dock; the one with the longest way to go leaves first, so that they do not bunch up on the way
    const real = [...document.querySelectorAll('#dock .dk-art img')]
    works.querySelectorAll('img').forEach((img, i) => {
      if (!ui.icons[i]) return
      fly(tl, img, ui.icons[i], { at: I + 60 + (3 - i) * 35, dur: 520, anchor: 'center', ease: E.move })
      swapIn(tl, real[i], land)
    })
    for (const img of works.querySelectorAll('img')) cut(tl, img, land, false)
  }
  tl.hold(I + (short ? 800 : 960))
}
