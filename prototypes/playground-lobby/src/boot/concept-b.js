// TRIAL (Phase 7.3.1) b: graphic assembly. Flat shapes arrive one after another and put together a sign of the
// lobby: the horizon, an arch, a disc with the mark in it, and the four areas standing on the horizon. The name
// drops out of the horizon below it.
// The sign is not drawn anywhere it likes: each part lies exactly on what it stands for. The bar is on the sea's
// horizon and the arch on the far arch of the vault, so when the sheet splits along the horizon (the upper half
// upwards, the lower half downwards) those two are left for a moment on the real ones. The disc goes to the ring
// light, the mark to the title bar, and each area to its own terminal in the room.
// Under the open sky (a phone) there is no room to match: the arch is a plain one and the areas go to the dock.
import { E, cut, fadeOut, fly, frameIn, h, inOut, letters, roomLines, shown, swapIn } from './kit.js'
import { MARK } from '../icons.js'

const TERMINAL = { games: 'game', tools: 'tool', lab: 'experiment', media: 'media' }   // which terminal an area stands at

export function build({ el, tl, W, H, cam, hint, lobby, show, short, ui, ready }) {
  const HY = Math.round(cam.horizon)
  const art = cam.room ? roomLines(cam) : null
  // the arch: in the room, the far arch of the vault as the camera sees it (down to the horizon)
  let cx, aw, s, path
  if (art) {
    const rib = art.ribPoints[4].filter(Boolean), over = rib.filter((p) => p[1] <= HY)
    const xs = over.map((p) => p[0])
    cx = (Math.min(...xs) + Math.max(...xs)) / 2; aw = (Math.max(...xs) - Math.min(...xs)) / 2; s = HY - Math.min(...over.map((p) => p[1]))
    path = art.ribs[4]
  } else {
    s = Math.min(W * 0.5, HY * 0.8, 430); cx = W / 2; aw = s * 0.78
    path = `M${cx - aw} ${HY}A${aw} ${s} 0 0 1 ${cx + aw} ${HY}`
  }
  const sw = Math.max(9, s * 0.06), bw = aw * 2 + s * 0.7
  for (const [k, v] of Object.entries({ hy: HY, s, cx, aw, bw })) el.style.setProperty('--b-' + k, v.toFixed(1) + 'px')

  const areas = short ? [] : lobby.areas.filter((a) => a.count !== null)
  const top = h('div', 'b-top', short ? '' : '<i class="b-dot"></i><i class="b-chip"></i>')
  const bottom = h('div', 'b-bottom', short ? '' : `<p class="b-name" lang="en"><span>${letters('Pirafu2411')}</span> <span>${letters('Playground')}</span></p><p class="b-sub" lang="en">Creative Lobby</p>`)
  // what stays where it is when the sheet leaves: the arch (cut off at the horizon) and the bar
  const keep = h('div', 'b-keep', `<svg width="${W}" height="${HY}" viewBox="0 0 ${W} ${HY}"><path class="b-arch" d="${path}" stroke-width="${sw.toFixed(1)}"/></svg>`)
  const bar = h('i', 'b-bar')
  // what goes somewhere: each is carried in a box of its own
  const disc = h('span', 'b-fly b-at-disc', '<i class="b-disc"></i>')
  const mark = h('span', 'b-fly b-at-mark', `<span class="b-mark bt-mark">${MARK}</span>`)
  const row = h('div', 'b-row', areas.map((a) => `<span class="b-fly"><img src="${a.art}" alt=""></span>`).join(''))
  el.append(top, bottom, keep, bar, disc, mark, row)
  const q = (sel) => el.querySelector(sel)

  // ---------------------------------------------------------------- the shapes arrive
  const k = short ? 0.35 : 1
  tl.add(keep.firstElementChild, [{ transform: `translateY(${(s + sw).toFixed(0)}px)` }, { transform: 'none' }], { at: 180 * k, dur: 520 * k, ease: E.arrive })
  tl.add(q('.b-disc'), [{ transform: 'translateY(-340%) scale(.7)' }, { transform: 'none' }], { at: 330 * k, dur: 460 * k, ease: E.pop })
  tl.add(q('.b-mark'), [{ transform: 'scale(0) rotate(-14deg)' }, { transform: 'none' }], { at: 540 * k, dur: 320 * k, ease: E.pop })
  if (!short) {
    row.querySelectorAll('img').forEach((img, i) => tl.add(img, [{ transform: 'scale(0)' }, { transform: 'none' }], { at: 620 + i * 60, dur: 340, ease: E.pop }))
    tl.add(q('.b-dot'), [{ transform: 'scale(0)' }, { transform: 'none' }], { at: 720, dur: 300, ease: E.pop })
    tl.add(q('.b-chip'), [{ transform: 'scale(0) rotate(45deg)' }, { transform: 'rotate(12deg)' }], { at: 800, dur: 300, ease: E.pop })
    // the letters fall out of the horizon, the way the arch rose out of it
    el.querySelectorAll('.b-name i').forEach((c, i) => tl.add(c, [{ transform: 'translateY(-210%)' }, { transform: 'none' }], { at: 720 + i * 16, dur: 420, ease: E.arrive }))
    tl.add(q('.b-sub'), [{ transform: 'scaleX(1.7)', opacity: 0 }, { opacity: 1, offset: .01 }, { transform: 'none', opacity: 1 }], { at: 1060, dur: 380, ease: E.arrive })
  }

  // ---------------------------------------------------------------- the split, on the horizon
  const G = short ? 420 : 1380
  tl.gate(G, ready)
  if (!short) shown(tl, hint, 600, G, { rise: 200, fall: 120, to: .7 })
  // the bar is laid on the horizon first of all; a breath before the sheet goes, it reaches out to the edges of the screen
  inOut(tl, bar, 'transform', ['scaleX(0)', 'scaleX(1)', `scaleX(${(2 * Math.max(cx, W - cx) / bw * 1.02).toFixed(3)})`], [80 * k, 400 * k, E.arrive], [G + 60, 220, E.move])
  const I = G + 240, up = { at: I, dur: 640, ease: E.open }
  tl.add(top, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], up)
  tl.add(bottom, [{ transform: 'none' }, { transform: 'translateY(101%)' }], { ...up, at: I + 70 })
  fadeOut(tl, bar, I + 300, 380)
  const S = I + 140
  tl.cue(S, show)
  frameIn(tl, ui, H, S)

  // ---------------------------------------------------------------- each part goes to what it stood for
  const centre = (node) => { const r = node.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height] }
  if (art) {
    fadeOut(tl, keep, I + 340, 420)   // the arch is lying on the far arch of the vault
    const [x, y, w, hh] = centre(disc), ring = art.ringBox
    tl.add(disc, [{ transform: 'none', opacity: 1 }, { opacity: .9, offset: .6 }, { transform: `translate(${(ring.cx - x).toFixed(1)}px, ${(ring.cy - y).toFixed(1)}px) scale(${(2 * ring.rx / w).toFixed(3)}, ${(2 * ring.ry / hh).toFixed(3)})`, opacity: 0 }], { at: I + 20, dur: 640, ease: E.move })
    row.querySelectorAll('.b-fly').forEach((node, i) => {
      const p = art.terminals[TERMINAL[areas[i].key]], size = Math.max(34, s * 0.16), at = I + 60 + i * 45
      if (!p) return
      fly(tl, node, { left: p[0] - size / 2, top: p[1] - size / 2, width: size, height: size }, { at, dur: 560, anchor: 'center' })
      fadeOut(tl, node, at + 560 + 150, 200)
    })
  } else {
    tl.add(keep, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], up)
    tl.add(disc, [{ transform: 'none' }, { transform: `translateY(${(-HY * 1.01).toFixed(0)}px)` }], up)
    const real = [...document.querySelectorAll('#dock .dk-art img')]
    row.querySelectorAll('.b-fly').forEach((node, i) => {
      if (!ui.icons[i]) return
      fly(tl, node, ui.icons[i], { at: I + 60 + i * 40, dur: 560, anchor: 'center' })
      swapIn(tl, real[i], I + 660)
      cut(tl, node, I + 660, false)
    })
  }
  if (ui.mark) { fly(tl, mark, ui.mark, { at: I + 40, dur: 620, anchor: 'center' }); swapIn(tl, document.getElementById('mark'), I + 660); cut(tl, mark, I + 660, false) }
  else tl.add(mark, [{ transform: 'none' }, { transform: `translateY(${(-HY * 1.01).toFixed(0)}px)` }], up)
  tl.hold(I + (art && !short ? 1040 : 960))
}
