// TRIAL (Phase 7.3.1) e: an eyecatch, as between two parts of an animated programme. One bold card is thrown
// together in a few hard moves (two coloured fields, a band across them, the mark stamped on, the name from both
// sides), holds its pose for a beat while it drifts a little, and is cut away along its own diagonal.
// It is the shortest of the sketches, and the one that says least about the room.
import { E, cut, h, inOut, shown } from './kit.js'
import { MARK } from '../icons.js'

export function build({ el, tl, W, H, hint, show, short, phone, ready }) {
  const A = phone ? 12 : 9                                   // how many degrees the band climbs to the right
  const rad = A * Math.PI / 180, tan = Math.tan(rad), T = H * (phone ? 0.3 : 0.36), m = W * 0.2
  const yc = (x) => H / 2 - (x - W / 2) * tan                // the middle of the band at x
  const poly = (pts) => `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ')})`
  const base = h('i', 'e-piece e-base'), top = h('i', 'e-piece e-top'), bot = h('i', 'e-piece e-bot')
  const band = h('div', 'e-piece e-band', `<div class="e-in"><div class="e-drift"><span class="e-mark bt-mark">${MARK}</span>
    <p class="e-w1" lang="en">Pirafu2411</p><p class="e-w2" lang="en">Playground</p><p class="e-sub" lang="en"><i></i><span>Creative Lobby</span></p></div></div>`)
  top.style.clipPath = poly([[0, 0], [W, 0], [W, yc(W) - T / 2 + 1], [0, yc(0) - T / 2 + 1]])
  band.style.clipPath = poly([[-m, yc(-m) - T / 2], [W + m, yc(W + m) - T / 2], [W + m, yc(W + m) + T / 2], [-m, yc(-m) + T / 2]])
  bot.style.clipPath = poly([[0, yc(0) + T / 2 - 1], [W, yc(W) + T / 2 - 1], [W, H], [0, H]])
  band.querySelector('.e-in').style.transform = `translate(-50%, -50%) rotate(${-A}deg)`
  el.append(base, top, bot, band)
  const q = (sel) => band.querySelector(sel)
  const along = (d) => `translate(${(d * Math.cos(rad)).toFixed(1)}px, ${(-d * Math.sin(rad)).toFixed(1)}px)`   // d px along the band, to the right

  // ---------------------------------------------------------------- thrown together
  // the pieces come in here and are cut away further down: one animation each (kit.js inOut)
  const G = short ? 800 : 1180, X = G + 130
  inOut(tl, top, 'transform', ['translateY(-102%)', 'none', 'translateY(-102%)'], [0, 260, E.arrive], [X + 60, 380, E.leave])
  inOut(tl, bot, 'transform', ['translateY(102%)', 'none', 'translateY(102%)'], [50, 260, E.arrive], [X + 110, 380, E.leave])
  inOut(tl, band, 'transform', [along(W * 1.45), 'none', along(-W * 1.45)], [150, 320, E.arrive], [X, 330, E.leave])
  cut(tl, base, 470, false)
  // the mark is stamped: it comes down fast and gives a little
  tl.add(q('.e-mark'), [{ transform: 'scale(2.6)', opacity: 0, offset: 0, easing: E.leave }, { opacity: 1, offset: .16 }, { transform: 'scale(1)', opacity: 1, offset: .47, easing: 'linear' }, { transform: 'scale(.86)', offset: .68 }, { transform: 'scale(1)', opacity: 1, offset: 1 }], { at: 360, dur: 320 })
  tl.add(q('.e-w1'), [{ transform: `translateX(${-W}px)` }, { transform: 'none' }], { at: 420, dur: 280, ease: E.arrive })
  tl.add(q('.e-w2'), [{ transform: `translateX(${W}px)` }, { transform: 'none' }], { at: 480, dur: 280, ease: E.arrive })
  if (short) q('.e-sub').remove()
  else {
    cut(tl, q('.e-sub span'), 780)
    tl.add(q('.e-sub i'), [{ transform: 'scaleX(0)' }, { transform: 'none' }], { at: 760, dur: 240, ease: E.arrive })
    shown(tl, hint, 560, G, { rise: 200, fall: 100, to: .75 })
  }

  // ---------------------------------------------------------------- the pose, then the cut
  tl.gate(G, ready)
  tl.add(q('.e-drift'), [{ transform: 'none' }, { transform: 'translateX(18px)' }], { at: 760, dur: X - 760 })
  tl.cue(X + 90, show)
  tl.hold(X + 560)
}
