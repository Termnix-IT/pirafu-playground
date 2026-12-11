// What the resident does with her time: she stands somewhere for a while, then strolls to another place.
// A few states and a weighted draw. Where she can stand and how she gets there is in places.js; how she walks
// is in body.js. Nothing here moves her at a jump: whatever happens, she walks, or stays where she is.
//
//   stay    standing at a place (or wherever she stopped) until her time there is up
//   walk    on her way to a place; body.js tells when her feet have come together there
//   recover she did not arrive when she should have, or was stopped on her way: she stands, and then makes for a
//           place again
//
// The lobby's own view matters to her in one way. While a terminal is opened, the camera stands before its
// screen, and she keeps out of the line between the two (`sight`): she does not choose a way across it, turns
// off a way that crosses it, and steps aside if she stands in it.
import { PLACES, PAD, routeTo, bent, lengthOf, offLine, sideOf, clearLine } from './places.js'

const DEG = Math.PI / 180

// first: seconds she stands before her first stroll, so that the room is seen at rest first.
// near: metres of walking at which a place is half as likely to be chosen as one next to her; twice as far it is
// a fifth as likely (a stroll, not a march).
// recent: how much less readily she goes back to the places she was at before this one (the last, the one before
// it, and the one before that).
// sway: degrees by which the way she faces at a place differs from one visit to the next.
// keep: metres she keeps from the line of sight of an opened terminal; aside: how soon she steps out of it (s).
// late: a walk that has not ended this many seconds after it should have has gone wrong; rest: seconds she then
// stands before she tries again, and how long she waits when no place can be reached.
export const HABIT = { first: [5, 11], near: 6, recent: [0.1, 0.4, 0.7], sway: 9, keep: 0.85, aside: [0.5, 1.1], late: 6, rest: [3, 6] }

/** A source of numbers from 0 to 1 that gives the same ones again for the same seed (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * @param {object} body the body that walks (body.js)
 * @param {object} [o]
 * @param {number} [o.seed] the same seed gives the same strolls again; without one they differ every time
 * @param {string} [o.at] the place she stands at to begin with
 */
export function createRoam(body, { seed = (Math.random() * 2 ** 32) >>> 0, at = 'home' } = {}) {
  const random = seeded(seed)
  const draw = ([a, b]) => a + random() * (b - a)
  let clock = 0
  let state = { name: 'stay', at, until: draw(HABIT.first) }
  const visited = [at]          // the places she was at, the last one first
  const log = []                // what she did, for the tools: { t, did, place }
  const note = (did, place) => { log.push({ t: +clock.toFixed(2), did, place }); if (log.length > 400) log.shift() }

  /**
   * Whether a way from where she is passes through the line of sight. A way that begins near the line may leave
   * it, on the side she is on: it may not go over the line, nor come near it again.
   */
  const here = { x: 0, z: 0 }
  function crosses(sight, points) {
    if (!sight?.on) return false
    const a = { x: sight.ax, z: sight.az }, b = { x: sight.bx, z: sight.bz }
    let side = Math.sign(sideOf(here, a, b))
    let from = here, walked = 0, inside = offLine(here, a, b) < HABIT.keep
    for (const p of points) {
      const length = Math.hypot(p.x - from.x, p.z - from.z), n = Math.max(1, Math.ceil(length / 0.2))
      for (let i = 1; i <= n; i += 1) {
        const at = { x: from.x + (p.x - from.x) * i / n, z: from.z + (p.z - from.z) * i / n }
        const near = offLine(at, a, b) < HABIT.keep
        const sign = Math.sign(sideOf(at, a, b))
        if (side === 0) side = sign          // (on the line itself, either side is the one she leaves by)
        if (near && !(inside && walked + length * i / n < 2.2 && sign === side)) return true
        if (!near) inside = false
      }
      walked += length; from = p
    }
    return false
  }

  /** The point a few steps on the way she is going, if she can go on to it: where she comes round, or stops. */
  function ahead(sight) {
    if (body.root.v <= 0.2) return null
    const on = { x: here.x + Math.sin(body.root.yaw) * 0.45, z: here.z + Math.cos(body.root.yaw) * 0.45 }
    // not on the steps of the dais, where a straight line is no way; and not toward the line of sight
    if (!clearLine(here, on, PAD) || crosses(sight, [on])) return null
    if (sight?.on) {
      const a = { x: sight.ax, z: sight.az }, b = { x: sight.bx, z: sight.bz }, off = offLine(here, a, b)
      if (off < HABIT.keep && offLine(on, a, b) < off) return null
    }
    return on
  }
  /** She stops where she is, by the shortest way her feet allow, and stands for a while. */
  function halt(sight) {
    const on = ahead(sight)
    body.walk(on ? [on] : [])
    state = { name: 'recover', until: clock + draw(HABIT.rest) }
  }

  /** Picks where to go next and sets off. Returns false when there is nowhere she can go now. */
  function leave(sight, turning = false) {
    here.x = body.root.x; here.z = body.root.z
    // turned off a way she was on, she first goes on a little the way she was going, and comes round from there:
    // her way is found from that point, with more room about it, since she rounds the corner she makes there
    let on = turning ? ahead(sight) : null
    const choices = []
    let total = 0
    const gather = () => {
      const from = on ?? (state.name === 'stay' && state.at && !turning ? state.at : here)
      for (const [name, place] of Object.entries(PLACES)) {
        if (name === visited[0] && state.name === 'stay' && state.at) continue
        let points = on ? routeTo(from, name, PAD, true) : routeTo(from, name)
        if (!points || !points.length) continue
        if (on) points = [on, ...points]
        if (crosses(sight, points)) continue
        const metres = lengthOf(here, points)
        // (visited[0] is where she is now, or the place she left last if she stands somewhere between places)
        const again = visited.indexOf(name) - 1
        const weight = place.weight / (1 + (metres / HABIT.near) ** 2) * (again >= 0 && again < HABIT.recent.length ? HABIT.recent[again] : 1)
        choices.push({ name, points, weight, metres })
        total += weight
      }
    }
    gather()
    // no way on from the point ahead: she turns where she is
    if (!choices.length && on) { on = null; gather() }
    if (!choices.length) return false
    let pick = random() * total, chosen = choices[choices.length - 1]
    for (const c of choices) { pick -= c.weight; if (pick <= 0) { chosen = c; break } }
    const place = PLACES[chosen.name]
    const points = on ? [on, ...bent(on, chosen.points.slice(1))] : bent(here, chosen.points)
    const face = (place.face + (random() * 2 - 1) * HABIT.sway) * DEG
    const seconds = body.walk(points, { face })
    state = { name: 'walk', to: chosen.name, points: chosen.points, next: 0, due: clock + seconds, sight: sight?.n }
    note('walk', chosen.name)
    return true
  }

  body.on((type) => {
    if (type !== 'arrive' || state.name !== 'walk') return
    const place = PLACES[state.to]
    visited.unshift(state.to)
    visited.length = Math.min(visited.length, HABIT.recent.length + 1)
    state = { name: 'stay', at: state.to, until: clock + draw(place.stay) }
    note('stay', state.at)
  })

  return {
    seed,
    HABIT,
    log,
    get state() { return state },
    /**
     * @param {number} dt seconds; none pass while she is to keep still (reduced motion)
     * @param {{ on: boolean, n: number, ax: number, az: number, bx: number, bz: number }} [sight] the line from
     *   the lobby's camera to the screen of the terminal that is opened, on the floor; n changes whenever it does
     * @param {boolean} [still] motion is to be reduced: she stops where she is, and sets off nowhere
     */
    update(dt, sight, still = false) {
      if (dt <= 0) return
      clock += dt
      here.x = body.root.x; here.z = body.root.z
      if (still) {
        if (state.name === 'walk') { note('stop', state.to); halt(sight) }
        return
      }
      const inSight = sight?.on && offLine(here, { x: sight.ax, z: sight.az }, { x: sight.bx, z: sight.bz }) < HABIT.keep
      if (state.name === 'stay') {
        // standing in the way of an opened terminal, she steps aside soon; otherwise she leaves when her time is up
        if (inSight && !state.aside) { state.aside = true; state.until = Math.min(state.until, clock + draw(HABIT.aside)) }
        if (clock >= state.until && !body.moving && !leave(sight)) state.until = clock + draw(HABIT.rest)
      } else if (state.name === 'walk') {
        // the points of her way that she has passed are behind her
        while (state.next < state.points.length - 1 && Math.hypot(here.x - state.points[state.next].x, here.z - state.points[state.next].z) < 0.5) state.next += 1
        if (clock > state.due + HABIT.late) {
          // her feet never came together: she stops where she is and starts afresh from there
          note('recover', state.to)
          body.walk([])
          state = { name: 'recover', until: clock + draw(HABIT.rest) }
        } else if (sight?.on && state.sight !== sight.n) {
          // a terminal was opened: if what is left of her way crosses its view, she goes somewhere else, or stops
          // short of it (near the line already, she may go on only if her way leaves it without going over it)
          state.sight = sight.n
          if (!crosses(sight, state.points.slice(state.next))) return
          const to = state.to
          if (!leave(sight, true)) halt(sight)
          note('turn', to)
        }
      } else if (clock >= state.until && !body.moving) {
        state = { name: 'stay', at: null, until: clock }
      }
    },
  }
}
