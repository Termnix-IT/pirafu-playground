// TRIAL (Phase 7.3.1). Shared by the boot sketches: one timeline for everything that moves, small helpers for
// building their layers, and the lobby's own camera worked out without three.js, so that what a sketch draws can
// sit exactly where the room will be.
import { roomFov } from '../view.js'

const root = document.documentElement
export const NS = 'http://www.w3.org/2000/svg'
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// One easing for each kind of movement, so that things do not all move alike.
export const E = {
  arrive: 'cubic-bezier(.16, 1, .3, 1)',    // comes in fast and settles
  move: 'cubic-bezier(.65, 0, .35, 1)',     // travels from one place to another
  leave: 'cubic-bezier(.6, 0, .9, .3)',     // gathers speed on the way out
  open: 'cubic-bezier(.7, 0, .2, 1)',       // the veil opening: it holds, then goes
  pop: 'cubic-bezier(.34, 1.56, .64, 1)',   // overshoots a little
  draw: 'cubic-bezier(.4, 0, .2, 1)',       // a line being drawn
}

export function h(tag, cls, html) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html !== undefined) e.innerHTML = html
  return e
}
export function sv(tag, attrs = {}, html) {
  const e = document.createElementNS(NS, tag)
  for (const k in attrs) e.setAttribute(k, attrs[k])
  if (html !== undefined) e.innerHTML = html
  return e
}
/** Text cut into letters, each in an <i>, for type that arrives letter by letter. */
export const letters = (text) => [...text].map((c) => `<i>${c === ' ' ? '&nbsp;' : esc(c)}</i>`).join('')
export const pad = (n) => String(n).padStart(2, '0')

/**
 * Everything a sketch moves is put on one of these, at a time in ms from its start, and then played together.
 *   add      something of the sketch's own layer        addReal  something of the lobby (it is let go when the sketch is cut short)
 *   cue      a function to call at a time               gate     a moment that is not passed before `ready()` is true (or `cap` ms have gone by)
 * A hidden tab runs no frames, so the clock is also checked by a timer: the lobby can never be left behind a sketch.
 */
export function timeline() {
  const own = [], real = [], cues = []
  let total = 0, t = 0, playing = false, over = false, raf = 0, poll = 0, settle
  let gate = null
  const finished = new Promise((resolve) => { settle = resolve })
  // The timeline's clock is an animation that does nothing. The browser starts it together with the others, which
  // can be a moment after play() when the page is busy; the cues and the gate read their time from it, so they
  // keep step with what is seen.
  const clock = new Animation(new KeyframeEffect(document.documentElement, [], { duration: 3600000 }))
  clock.pause()
  const all = () => [...own, ...real, clock]
  function sync(run) {
    for (const a of all()) {
      const end = a.effect.getComputedTiming().endTime
      // play() on an animation that is over would start it again from the beginning
      a.currentTime = t
      if (run && t < end) a.play(); else a.pause()
    }
  }
  function fire() { for (const c of cues) if (!c.ran && c.at <= t) { c.ran = true; c.fn() } }
  function make(list, el, frames, { at = 0, dur = 300, ease = 'linear', fill = 'both', ...more }) {
    const a = el.animate(frames, { delay: at, duration: dur, easing: ease, fill, ...more })
    a.pause()
    list.push(a)
    total = Math.max(total, at + dur)
    return a
  }
  function stop(how) { over = true; playing = false; cancelAnimationFrame(raf); clearInterval(poll); clock.cancel(); settle(how) }
  function step() {
    if (over || !playing) return
    const now = performance.now()
    if (gate?.holding) {
      if (!gate.ready() && now - gate.since < gate.cap) return
      gate.holding = false; gate.passed = true; gate.late = !gate.ready()
      gate.onWait?.(false)
      t = gate.at
      sync(true)
    }
    t = Number(clock.currentTime ?? t)
    if (gate && !gate.passed && t >= gate.at) {
      if (gate.ready()) gate.passed = true
      else { gate.holding = true; gate.since = now; t = gate.at; sync(false); fire(); gate.onWait?.(true); return }
    }
    fire()
    if (t >= total) stop('done')
  }
  return {
    add: (el, frames, o = {}) => make(own, el, frames, o),
    addReal: (el, frames, o = {}) => make(real, el, frames, { fill: 'backwards', ...o }),
    cue(at, fn) { cues.push({ at, fn, ran: false }); total = Math.max(total, at) },
    gate(at, ready, { cap = 1500, onWait } = {}) { gate = { at, ready, cap, onWait } },
    /** Makes the whole thing last at least this long. */
    hold(ms) { total = Math.max(total, ms) },
    get total() { return total },
    /** True when the gate was passed because time ran out, not because the room was there. */
    get late() { return !!gate?.late },
    play() {
      cues.sort((a, b) => a.at - b.at)
      playing = true
      sync(true)
      const loop = () => { step(); if (!over) raf = requestAnimationFrame(loop) }
      raf = requestAnimationFrame(loop)
      poll = setInterval(step, 200)
      return finished
    },
    /** Stops at one moment, for looking at a single frame. */
    seek(ms) {
      cues.sort((a, b) => a.at - b.at)
      t = ms
      if (gate && ms >= gate.at) gate.passed = true
      sync(false)
      fire()
    },
    /** Cut short: the sketch's own layer freezes where it is (it is faded out by the caller), the lobby's parts are let go. */
    skip() { if (over) return; for (const a of own) a.pause(); for (const a of real) a.cancel(); clock.cancel(); stop('skipped') },
    finished,
  }
}

// ---------------------------------------------------------------- the lobby's camera
// stage.js keeps these as BASE; the numbers are repeated here so that a sketch never has to load three.js.
// (x to the right, y up, z towards the viewer.)
const VIEWS = { room: [[0.9, 1.72, 9.6], [-0.2, 2.0, -6]], sky: [[0, 1.7, 0], [0, 2.85, -10]], skyTall: [[0, 1.7, 0], [0, -0.5, -10]] }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l] }

/**
 * The view the lobby draws on a screen of W x H: the room, or (room false) the sky alone as on a phone.
 * `point` gives where a place of the space falls on the screen, in CSS px, or null behind the camera;
 * `horizon` is the height of the sea's horizon.
 */
export function camera(room, W, H) {
  const [pos, look] = VIEWS[room ? 'room' : W < H ? 'skyTall' : 'sky']
  const fov = room ? roomFov(W / H) : W < H ? 64 : 52
  const f = unit(sub(look, pos)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f)
  const th = Math.tan(fov * Math.PI / 360), tw = th * W / H
  return {
    room, W, H,
    point(x, y, z) {
      const d = [x - pos[0], y - pos[1], z - pos[2]], depth = dot(d, f)
      if (depth < 0.05) return null
      return [W / 2 + dot(d, r) / (depth * tw) * W / 2, H / 2 - dot(d, u) / (depth * th) * H / 2]
    },
    horizon: H / 2 + f[1] / Math.hypot(f[0], f[2]) / th * H / 2,
  }
}

// The room's main lines, from prototypes/playground-3d/blender/build_scene.py (there y runs into the room and z is up).
const VAULT = { a: 8.6, b: 7.9, spring: 0.45, ribs: [8, 2, -4, -10, -16] }
const RING = { c: [1.1, 5.5, -0.8], r: 2.35 }
const DAIS = { c: [1.1, 0.24, -0.8], r: 2.5 }
// where each terminal's screen is (read from the built room), for marks that point at them
export const TERMINALS = { game: [-2.23, 1.12, 3.05], tool: [1.11, 1.51, -0.96], experiment: [3.76, 1.5, 2.34], media: [-3.8, 1.04, -5.07] }

const d = (pts) => pts.filter(Boolean).map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('')
/** The lines of the room as the camera sees them: SVG path data in CSS px, and the boxes some of them fill. */
export function roomLines(cam) {
  const { a, b, spring } = VAULT
  const arch = (z, off = -0.2, n = 64) => Array.from({ length: n + 1 }, (_, k) => { const t = Math.PI * k / n; return cam.point((a + off) * Math.cos(t), spring + (b + off) * Math.sin(t), z) })
  const circle = ({ c, r }, n = 96) => Array.from({ length: n + 1 }, (_, k) => { const t = 2 * Math.PI * k / n; return cam.point(c[0] + r * Math.cos(t), c[1], c[2] + r * Math.sin(t)) })
  const box = (pts) => { const p = pts.filter(Boolean), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2 } }
  const ribs = VAULT.ribs.map((z) => arch(z))
  const ring = circle(RING), dais = circle(DAIS)
  // the foot of the wall on either side, from the viewer to the far end
  const floor = [-1, 1].map((s) => [cam.point(s * 8.1, 0, 8.6), cam.point(s * 8.1, 0, -16.5)])
  // the doorway in the glass at the far end
  const door = [[-1.25, 0], [-1.25, 1.9], ...Array.from({ length: 25 }, (_, k) => [-1.25 * Math.cos(Math.PI * k / 24), 1.9 + 1.25 * Math.sin(Math.PI * k / 24)]), [1.25, 1.9], [1.25, 0]].map(([x, y]) => cam.point(x, y, -16))
  return {
    ribs: ribs.map(d), ribPoints: ribs, ring: d(ring), ringBox: box(ring), dais: d(dais), floor: floor.map(d), floorPoints: floor, door: d(door),
    terminals: Object.fromEntries(Object.entries(TERMINALS).map(([k, p]) => [k, cam.point(...p)])),
  }
}

// ---------------------------------------------------------------- the lobby's own parts
/** Where the parts of the lobby's UI will stand once they are in: read with their entrance undone for a moment. */
export function uiRects() {
  root.dataset.bootMeasure = ''
  const rect = (sel) => { const e = document.querySelector(sel); return e && e.getClientRects().length ? e.getBoundingClientRect() : null }
  const size = (sel) => { const e = document.querySelector(sel); return e ? parseFloat(getComputedStyle(e).fontSize) : 0 }
  const out = {
    bar: rect('.bar'), mark: rect('#mark'), name: rect('.bar-name'), time: rect('#barTime'), sky: rect('#barSky'), dock: rect('#dock'),
    nameSize: size('.bar-name'), timeSize: size('#barTime'),
    icons: [...document.querySelectorAll('#dock .dk-art img')].map((e) => e.getBoundingClientRect()),
  }
  delete root.dataset.bootMeasure
  return out
}

/**
 * Carries a piece of the sketch onto a rect of the lobby: it is moved and scaled as a whole, from where it lies.
 * `node` must not be moved by anything else; put what arrives or leaves inside it.
 */
export function fly(tl, node, to, { at, dur, ease = E.move, anchor = 'left', scale = null, more = {} }) {
  const from = node.getBoundingClientRect()
  const k = scale ?? to.height / from.height
  const dx = anchor === 'left' ? to.left - from.left : anchor === 'right' ? to.right - from.right : to.left + to.width / 2 - (from.left + from.width / 2)
  const dy = to.top + to.height / 2 - (from.top + from.height / 2)
  node.style.transformOrigin = anchor === 'left' ? '0 50%' : anchor === 'right' ? '100% 50%' : '50% 50%'
  return tl.add(node, [{ transform: 'none' }, { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${k.toFixed(4)})` }], { at, dur, ease, ...more })
}

/**
 * Uncovers a box from one side. The box (overflow hidden, one child as large as itself: class bt-wipe) comes in
 * from that side while its child moves back against it, so what is in it stands still and is only uncovered.
 * Nothing but transforms: these keep going while the page is busy setting up the room (about half a second in the
 * middle of every sketch), which a stroke being drawn or a clip being changed does not.
 */
export function wipe(tl, box, side, { at, dur, ease = E.draw, fill = 'both' }) {
  const [x, y] = { left: [-100, 0], right: [100, 0], top: [0, -100], bottom: [0, 100], corner: [-100, -100] }[side]
  tl.add(box, [{ transform: `translate(${x}%, ${y}%)` }, { transform: 'none' }], { at, dur, ease, fill })
  tl.add(box.firstElementChild, [{ transform: `translate(${-x}%, ${-y}%)` }, { transform: 'none' }], { at, dur, ease, fill })
}

// Two animations of one property on one element: the later one wins for as long as it fills. So what makes a
// thing leave fills forwards only, and does not reach back over what brought the thing in.
/** Switches something on (or off) at a moment, with no fade: a cut. */
// One element carries at most one animation of a property. Two of them cannot both run on the compositor: the
// browser then runs both itself, and they stand still while the page is busy setting up the room.
/** A part that comes in, stays and goes, as one animation: values [before, there, after], and [at, dur, ease] for each move. */
export function inOut(tl, el, prop, [a, there, b], [inAt, inDur, inEase = 'linear'], [outAt, outDur, outEase = 'linear']) {
  const end = outAt + outDur, o = (ms) => Math.min(1, Math.max(0, (ms - inAt) / (end - inAt)))
  return tl.add(el, [{ [prop]: a, offset: 0, easing: inEase }, { [prop]: there, offset: o(inAt + inDur), easing: 'linear' }, { [prop]: there, offset: o(outAt), easing: outEase }, { [prop]: b, offset: 1 }], { at: inAt, dur: end - inAt })
}
/** Something that is to be seen from one moment to another (cut in and out, unless it is given time to fade). */
export const shown = (tl, el, on, off, { rise = 1, fall = 1, to = 1 } = {}) => inOut(tl, el, 'opacity', [0, to, 0], [on, rise], [off, fall])

export const cut = (tl, el, at, on = true) => tl.add(el, [{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { at, dur: 1, fill: on ? 'both' : 'forwards' })
/** Fades something out. */
export const fadeOut = (tl, el, at, dur = 200, from = 1) => tl.add(el, [{ opacity: from }, { opacity: 0 }], { at, dur, fill: 'forwards' })

/** Keeps a part of the lobby out of sight until a moment, then shows it at once (a part of the sketch has just landed on it). */
export function swapIn(tl, el, at) {
  if (el) tl.addReal(el, [{ opacity: 0 }, { opacity: 0 }], { at: 0, dur: at })
}

/**
 * The frame of the lobby's screen comes in under what a sketch carries onto it: the title bar is wiped in from
 * the left, the dock's slab rises. (Their own entrance is switched off for these sketches in boot.css.)
 */
export function frameIn(tl, ui, H, at) {
  const bar = document.querySelector('.bar'), dock = document.getElementById('dock')
  if (bar) tl.addReal(bar, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { at: at + 40, dur: 480, ease: E.move })
  if (dock) tl.addReal(dock, [{ transform: `translateY(${(ui.dock ? H - ui.dock.top + 40 : 120).toFixed(0)}px)` }, { transform: 'none' }], { at, dur: 440, ease: E.arrive })
}
