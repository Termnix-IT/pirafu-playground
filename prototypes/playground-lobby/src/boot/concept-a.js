// TRIAL (Phase 7.3.1) a: a fictional operating system starting up. The mark is built row by row, the name is
// typed, and three lines report what is really the case: the interface is built, how many works there are, and
// whether there is something of the room to show yet. The last one is not marked OK before it is true.
// Then the screen collapses into a line on the horizon, and the line opens.
import { E, cut, h, shown, wipe } from './kit.js'
import { MARK } from '../icons.js'

export function build({ el, tl, cam, hint, lobby, show, short, ready }) {
  el.style.setProperty('--a-hy', Math.round(cam.horizon) + 'px')
  const top = h('i', 'a-half a-top', '<b></b>'), bottom = h('i', 'a-half a-bottom', '<b></b>'), line = h('i', 'a-line')
  const works = lobby.areas.reduce((n, a) => n + (a.count ?? 0), 0)
  const box = h('div', 'a-box', `<div class="a-in">
    <i class="a-cursor"></i><span class="a-mark bt-wipe"><span class="bt-mark">${MARK}</span></span>
    <p class="a-name bt-wipe" lang="en"><span>Pirafu2411 Playground</span></p>
    <p class="a-sub" lang="en">Creative Lobby</p>
    <ul class="a-list" lang="en"><li><span>Interface</span><b>OK</b></li><li><span>Works</span><b>${works}</b></li><li class="a-space"><span>Space</span><i class="a-busy"></i><b>OK</b></li></ul>
    <div class="a-meter"><i><b></b></i><i><b></b></i><i><b></b></i></div></div>`)
  const clock = h('p', 'a-clock', `<span>${lobby.time}</span><span>${lobby.phase.label}</span><span>${lobby.scene.label}</span>`)
  el.append(top, bottom, line)
  if (!short) el.append(box, clock)
  const q = (sel) => box.querySelector(sel)
  const rows = box.querySelectorAll('.a-list li'), bars = box.querySelectorAll('.a-meter b')

  const G = short ? 60 : 1300
  if (!short) {
    shown(tl, q('.a-cursor'), 80, 300)
    // staccato: everything here arrives in steps, nothing glides
    wipe(tl, q('.a-mark'), 'top', { at: 300, dur: 230, ease: 'steps(9, end)' })
    wipe(tl, q('.a-name'), 'left', { at: 540, dur: 270, ease: 'steps(21, end)' })
    cut(tl, q('.a-sub'), 830)
    cut(tl, q('.a-meter'), 900)
    rows.forEach((li, i) => {
      cut(tl, li, 900 + i * 110)
      if (i < 2) { cut(tl, li.querySelector('b'), 960 + i * 110); tl.add(bars[i], [{ transform: 'scaleX(0)' }, { transform: 'none' }], { at: 960 + i * 110, dur: 140, ease: E.arrive }) }
    })
    // the room: marked only once the gate has been passed because it is there
    tl.cue(G + 1, () => { if (tl.late) box.dataset.late = '' })
    cut(tl, rows[2].querySelector('b'), G + 40)
    cut(tl, q('.a-busy'), G + 40, false)
    tl.add(bars[2], [{ transform: 'scaleX(0)' }, { transform: 'none' }], { at: G + 40, dur: 140, ease: E.arrive })
    shown(tl, hint, 560, G + 100, { rise: 200, fall: 150, to: .8 })
  }
  tl.gate(G, ready)

  // the screen collapses into a line on the horizon; the line opens
  const I = G + (short ? 20 : 280)
  if (!short) {
    tl.add(q('.a-in'), [{ transform: 'none' }, { transform: 'scaleY(.004)' }], { at: I, dur: 170, ease: E.leave })
    cut(tl, box, I + 170, false)
    shown(tl, clock, 80, I)
  }
  cut(tl, line, I + 130)
  tl.add(line, [{ transform: 'scaleX(.06)' }, { transform: 'none' }], { at: I + 130, dur: 240, ease: E.arrive })
  const O = I + (short ? 330 : 400)
  cut(tl, line, O, false)
  for (const edge of el.querySelectorAll('.a-half b')) cut(tl, edge, O)
  tl.add(top, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], { at: O, dur: 680, ease: E.open })
  tl.add(bottom, [{ transform: 'none' }, { transform: 'translateY(101%)' }], { at: O, dur: 680, ease: E.open })
  tl.cue(O + 120, show)
  tl.hold(O + 720)
}
