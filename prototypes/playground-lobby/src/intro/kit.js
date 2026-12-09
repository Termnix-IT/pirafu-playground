// What the way in (intro.js, intro/system.js) is made with: one timeline for everything that moves, small helpers
// for building its layer, and the lobby's own camera worked out without three.js, so that what is drawn on the
// veil can sit exactly where the room will be.
import { STILL, roomFov, stillSize } from '../view.js'

const root = document.documentElement
const NS = 'http://www.w3.org/2000/svg'
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// One easing for each kind of movement, so that things do not all move alike.
export const E = {
  arrive: 'cubic-bezier(.16, 1, .3, 1)',    // comes in fast and settles
  move: 'cubic-bezier(.65, 0, .35, 1)',     // travels from one place to another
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

/**
 * Everything the intro moves is put on one of these, at a time in ms from its start, and then played together.
 *   add      something of the intro's own layer         addReal  something of the lobby (it is let go when the intro is cut short)
 *   cue      a function to call at a time               gate     a moment that is not passed before `ready()` is true (or `cap` ms have gone by)
 * What is put after the gate is started by the page itself once the gate is passed, never by the browser on its
 * own: a transform or an opacity would otherwise run through the gate while the page is too busy to hold it. So
 * nothing that begins before the gate may change after it (system.js splits such things over two elements).
 * A hidden tab runs no frames, so the clock is also checked by a timer.
 */
export function timeline() {
  const own = [], real = [], cues = []
  let total = 0, t = 0, playing = false, over = false, raf = 0, poll = 0, settle
  let gate = null
  const finished = new Promise((resolve) => { settle = resolve })
  // The timeline's clock is an animation that does nothing. The browser starts it together with the others, which
  // can be a moment after play() when the page is busy; the cues and the gate read their time from it, so they
  // keep step with what is seen.
  const clock = new Animation(new KeyframeEffect(root, [], { duration: 3600000 }))
  clock.pause()
  const parts = () => [...own, ...real]
  const after = (a) => !!gate && a.effect.getTiming().delay >= gate.at
  // play() on an animation that is over would start it again from the beginning
  const go = (a) => { if (Number(a.currentTime) < a.effect.getComputedTiming().endTime) a.play(); else a.pause() }
  const put = (a, ms, run) => { a.currentTime = ms; if (run) go(a); else a.pause() }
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
    if (gate && !gate.passed && !gate.reached && gate.ready()) {
      // The room is there before the gate is seen to be reached: the rest is handed to the browser now, and
      // nothing waits. Should the page have been too busy to see the gate go by, what comes after it still
      // begins at the gate, and the clock is put back there: the porthole opens from the start, late, not half way.
      gate.passed = true
      const now = Number(clock.currentTime ?? t), at = Math.min(now, gate.at)
      for (const a of parts()) if (after(a)) put(a, at, true)
      if (at < now) put(clock, at, true)
    }
    if (gate && !gate.passed) {
      const now = performance.now()
      if (!gate.reached) {
        t = Math.min(Number(clock.currentTime ?? t), gate.at)
        fire()
        if (t < gate.at) return
        // the clock is at the gate, or past it if the page was busy just then
        gate.reached = true
        gate.since = now
        put(clock, gate.at, false)
        if (!gate.ready()) {
          // what was on its way stops where it is, and goes on from there
          for (const a of parts()) if (!after(a)) a.pause()
          gate.waiting = true
          gate.onWait?.(true)
        }
      }
      if (!gate.ready() && now - gate.since < gate.cap) return
      gate.passed = true
      if (gate.waiting) { gate.onWait?.(false); for (const a of parts()) if (!after(a)) go(a) }
      for (const a of parts()) if (after(a)) put(a, gate.at, true)
      put(clock, gate.at, true)
      return
    }
    t = Number(clock.currentTime ?? t)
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
    /** The longest the gate may keep the timeline waiting. */
    get cap() { return gate?.cap ?? 0 },
    play() {
      if (over || playing) return finished
      cues.sort((a, b) => a.at - b.at)
      playing = true
      // with the room already there, nothing has to wait for it: the whole of it is handed to the browser at once
      if (gate?.ready()) gate.passed = true
      for (const a of parts()) put(a, 0, !gate || gate.passed || !after(a))
      put(clock, 0, true)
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
      for (const a of [...parts(), clock]) put(a, ms, false)
      fire()
    },
    /** Cut short: the intro's own layer freezes where it is (the caller fades it out), the lobby's parts are let go. */
    skip() { if (over) return; for (const a of own) a.pause(); for (const a of real) a.cancel(); stop('skipped') },
    finished,
  }
}

// ---------------------------------------------------------------- the lobby's camera
// stage.js keeps these as BASE; the numbers are repeated here so that the intro never has to load three.js.
// (x to the right, y up, z towards the viewer.)
const VIEWS = { room: [[0.9, 1.72, 9.6], [-0.2, 2.0, -6]], sky: [[0, 1.7, 0], [0, 2.85, -10]], skyTall: [[0, 1.7, 0], [0, -0.5, -10]] }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l] }

/**
 * The view the lobby shows on a screen of W x H: 'room' the live room, 'still' the picture of it, 'sky' the sky
 * alone as on a phone.
 * `point` gives where a place of the space falls on the screen, in CSS px, or null behind the camera;
 * `horizon` is the height of the sea's horizon.
 */
export function camera(view, W, H) {
  const room = view !== 'sky'
  const [pos, look] = VIEWS[room ? 'room' : W < H ? 'skyTall' : 'sky']
  // a still is the room through the lens it was photographed with, as much of it as the screen holds; on a tall
  // screen that is less than the live room shows (view.js)
  const fov = view === 'still' ? 2 * Math.atan(Math.tan(STILL.fov * Math.PI / 360) * H / stillSize(W, H).height) * 180 / Math.PI
    : room ? roomFov(W / H) : W < H ? 64 : 52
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

const d = (pts) => pts.filter(Boolean).map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('')
/** The lines of the room as the camera sees them (SVG path data in CSS px), and the box the ring light fills. */
export function roomLines(cam) {
  const { a, b, spring } = VAULT
  const arch = (z, off = -0.2, n = 64) => Array.from({ length: n + 1 }, (_, k) => { const t = Math.PI * k / n; return cam.point((a + off) * Math.cos(t), spring + (b + off) * Math.sin(t), z) })
  const ring = Array.from({ length: 97 }, (_, k) => { const t = 2 * Math.PI * k / 96; return cam.point(RING.c[0] + RING.r * Math.cos(t), RING.c[1], RING.c[2] + RING.r * Math.sin(t)) }).filter(Boolean)
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  return {
    ribs: VAULT.ribs.map((z) => d(arch(z))),
    // the foot of the wall on either side, from the viewer to the far end
    floor: [-1, 1].map((s) => d([cam.point(s * 8.1, 0, 8.6), cam.point(s * 8.1, 0, -16.5)])),
    ringBox: { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2 },
  }
}

// ---------------------------------------------------------------- the lobby's own parts
/** Where the parts of the lobby's UI will stand once they are in: read with their entrance undone for a moment. */
export function uiRects() {
  root.dataset.introMeasure = ''
  const rect = (sel) => { const e = document.querySelector(sel); return e && e.getClientRects().length ? e.getBoundingClientRect() : null }
  const size = (sel) => { const e = document.querySelector(sel); return e ? parseFloat(getComputedStyle(e).fontSize) : 0 }
  const out = {
    mark: rect('#mark'), name: rect('.bar-name'), time: rect('#barTime'), dock: rect('#dock'),
    nameSize: size('.bar-name'), timeSize: size('#barTime'),
    icons: [...document.querySelectorAll('#dock .dk-art img')].map((e) => ({ src: e.currentSrc || e.src, rect: e.getBoundingClientRect() })),
  }
  delete root.dataset.introMeasure
  return out
}

/**
 * Carries a piece of the intro onto a rect of the lobby: it is moved and scaled as a whole, from where it lies.
 * `node` must not be moved by anything else; put what arrives or leaves inside it.
 */
export function fly(tl, node, to, { at, dur, ease = E.move, anchor = 'left', scale = null }) {
  const from = node.getBoundingClientRect()
  const k = scale ?? to.height / from.height
  const dx = anchor === 'left' ? to.left - from.left : to.left + to.width / 2 - (from.left + from.width / 2)
  const dy = to.top + to.height / 2 - (from.top + from.height / 2)
  node.style.transformOrigin = anchor === 'left' ? '0 50%' : '50% 50%'
  return tl.add(node, [{ transform: 'none' }, { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${k.toFixed(4)})` }], { at, dur, ease })
}

/**
 * Uncovers a box from one side. The box (overflow hidden, one child as large as itself: class in-wipe) comes in
 * from that side while its child moves back against it, so what is in it stands still and is only uncovered.
 * Nothing but transforms: these keep going while the page is busy setting up the room (about half a second in the
 * middle of the intro), which a stroke being drawn or a clip being changed does not.
 */
export function wipe(tl, box, side, { at, dur, ease = E.draw }) {
  const [x, y] = { left: [-100, 0], right: [100, 0], top: [0, -100], bottom: [0, 100] }[side]
  tl.add(box, [{ transform: `translate(${x}%, ${y}%)` }, { transform: 'none' }], { at, dur, ease })
  tl.add(box.firstElementChild, [{ transform: `translate(${-x}%, ${-y}%)` }, { transform: 'none' }], { at, dur, ease })
}

// One element carries at most one animation of a property. Two of them cannot both run on the compositor: the
// browser then runs both itself, and they stand still while the page is busy setting up the room. So what comes
// and later goes is two elements, one in the other: the inner one comes, the outer one goes.
/** Fades something in. */
export const fadeIn = (tl, el, at, dur = 200, to = 1) => tl.add(el, [{ opacity: 0 }, { opacity: to }], { at, dur })
/** Switches something on (or off) at a moment, with no fade: a cut. */
export const cut = (tl, el, at, on = true) => tl.add(el, [{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { at, dur: 1, fill: on ? 'both' : 'forwards' })
/** Fades something out. */
export const fadeOut = (tl, el, at, dur = 200) => tl.add(el, [{ opacity: 1 }, { opacity: 0 }], { at, dur, fill: 'forwards' })

/**
 * Keeps a part of the lobby out of sight until a moment, then shows it at once (a part of the intro has just landed
 * on it). `from` is the gate the moment lies behind, so that the two stay in step.
 */
export function swapIn(tl, el, at, from = 0) {
  if (el) tl.addReal(el, [{ opacity: 0 }, { opacity: 0 }], { at: from, dur: at - from })
}

/**
 * The frame of the lobby's screen comes in under what the intro carries onto it: the title bar is wiped in from
 * the left, the dock's slab rises. (Their own entrance is switched off while the intro is on: style.css.)
 */
export function frameIn(tl, ui, H, at) {
  const bar = document.querySelector('.bar'), dock = document.getElementById('dock')
  if (bar) tl.addReal(bar, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { at: at + 40, dur: 480, ease: E.move })
  if (dock) tl.addReal(dock, [{ transform: `translateY(${(ui.dock ? H - ui.dock.top + 40 : 120).toFixed(0)}px)` }, { transform: 'none' }], { at, dur: 440, ease: E.arrive })
}
