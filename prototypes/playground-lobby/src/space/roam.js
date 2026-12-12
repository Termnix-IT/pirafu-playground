// What the resident does with her time: she is somewhere for a while, doing one of the few things she does,
// then strolls to another place. A few states and weighted draws. Where she can stand, what she can do there
// and how she gets there is in places.js; how she walks is in body.js; how each thing she does looks is in
// manner.js. Nothing here moves her at a jump: whatever happens, she walks, or stays where she is.
//
//   stay    at a place (or wherever she stopped), doing one thing (`act`: see ACTS) until its time is up; then,
//           now and then, another thing at the same place; then she looks the way she will go, and sets off
//   walk    on her way to a place; body.js tells when her feet have come together there
//   recover she did not arrive when she should have, or was stopped on her way: she stands, and then makes for a
//           place again
//
// The lobby's own view matters to her in one way. While a terminal is opened, the camera stands before its
// screen, and she keeps out of the line between the two (`sight`): she does not choose a way across it, turns
// off a way that crosses it, and steps aside if she stands in it.
//
// The visitor may turn her strolls off (`linger`). She then keeps to the place she is at, doing there by turns
// the things that are done there. She still walks in two cases: stopped between places, she goes on to one; and
// she steps out of the view of an opened terminal, to another place, and keeps to that one.
import { PLACES, PAD, routeTo, bent, lengthOf, offLine, sideOf, clearLine } from './places.js'

const DEG = Math.PI / 180
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

// What she does at a place, and for how many seconds (drawn from the range). Which of them she does where, and
// how readily, is with the places (PLACES[..].acts).
//   idle      simply standing, looking about her
//   sea       looking out at the sea
//   terminal  looking at a terminal
//   rest      at ease for a good while, doing nothing much
export const ACTS = { idle: [5, 20], sea: [15, 40], terminal: [8, 20], rest: [20, 60] }

// first: seconds she stands at the least before her first stroll, so that the room is seen at rest first;
// arrived: when the room opens she is in the middle of something: the share of its time that is left.
// near: metres of walking at which a place is half as likely to be chosen as one next to her; twice as far it is
// a fifth as likely (a stroll, not a march).
// recent: how much less readily she goes back to the places she was at before this one (the last, the one before
// it, and the one before that).
// sway: degrees by which the way she faces at a place differs from one visit to the next.
// keep: metres she keeps from the line of sight of an opened terminal; aside: how soon she steps out of it (s).
// late: a walk that has not ended this many seconds after it should have has gone wrong; rest: seconds she then
// stands before she tries again, and how long she waits when no place can be reached.
// same: how much less readily she does what she did at the place before; more: the chance that, done with one
// thing, she does another at the same place before she goes on; glance: seconds she looks the way she is about
// to go before she sets off.
export const HABIT = {
  first: [5, 11], arrived: [0.3, 1], near: 6, recent: [0.1, 0.4, 0.7], sway: 9, keep: 0.85, aside: [0.5, 1.1], late: 6, rest: [3, 6],
  same: 0.35, more: 0.3, glance: [0.7, 1.5],
}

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
 * @param {string} [o.at] the place she is at when the room opens; without one it is any of her places, by its
 *   weight: a visitor finds her by the sea one time and by a terminal another
 */
export function createRoam(body, { seed = (Math.random() * 2 ** 32) >>> 0, at } = {}) {
  const random = seeded(seed)
  const draw = ([a, b]) => a + random() * (b - a)
  /** One of the names, each as likely as its weight: [[name, weight], ...]. */
  const weighed = (entries) => {
    let pick = random() * entries.reduce((sum, [, weight]) => sum + weight, 0)
    for (const [name, weight] of entries) { pick -= weight; if (pick <= 0) return name }
    return entries[entries.length - 1][0]
  }
  let clock = 0
  let state = null
  let stays = 0                 // counts her stays, so that whoever watches can tell one from the next
  let did = null                // what she did last
  let lingers = false           // she keeps to the place she is at: her strolls are turned off
  // what she did, for the tools: { t, did, place, act }. did: 'stay' she came to a place and does `act` there;
  // 'more' she does another thing at the same place; 'walk' she sets off for a place; 'turn' / 'stop' / 'recover'
  const log = []
  const note = (what, place, act) => { log.push({ t: +clock.toFixed(2), did: what, place, ...(act ? { act } : {}) }); if (log.length > 400) log.shift() }

  /**
   * She is at a place from now on (or, with none, wherever she stopped), and does one of the things done there:
   * `given`, or one drawn by the place's weights. `more`: it is the second thing she does on this visit.
   */
  function settle(place, more = false, share = 1, given = null) {
    let act = given ?? 'idle'
    if (place) {
      const acts = Object.entries(PLACES[place].acts).filter(([name]) => !(more && name === state.act))
      act = given ?? weighed(acts.map(([name, weight]) => [name, weight * (name === did ? HABIT.same : 1)]))
      did = act
    }
    // the way she faced when she came: looking about her she may have turned from it, and to look at the sea or
    // at a terminal next she turns back
    const face = more ? state.face : body.root.yaw
    if (more && (act === 'sea' || act === 'terminal') && Math.abs(wrap(body.root.yaw - face)) > 20 * DEG) body.turn(face)
    stays += 1
    state = { name: 'stay', at: place, act, until: clock + (place ? draw(ACTS[act]) * share : 0), n: stays, more, face }
    if (place) note(more ? 'more' : 'stay', place, act)
  }

  at ??= weighed(Object.entries(PLACES).map(([name, place]) => [name, place.weight]))
  body.standAt(PLACES[at].x, PLACES[at].z, (PLACES[at].face + (random() * 2 - 1) * HABIT.sway) * DEG)
  settle(at, false, draw(HABIT.arrived))
  state.until = Math.max(state.until, draw(HABIT.first))
  const visited = [at]          // the places she was at, the last one first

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

  /** Picks where to go next, and the way there. Returns null when there is nowhere she can go now. */
  function choose(sight, turning = false) {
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
    if (!choices.length) return null
    let pick = random() * total, chosen = choices[choices.length - 1]
    for (const c of choices) { pick -= c.weight; if (pick <= 0) { chosen = c; break } }
    const place = PLACES[chosen.name]
    const walk = on ? [on, ...bent(on, chosen.points.slice(1))] : bent(here, chosen.points)
    const face = (place.face + (random() * 2 - 1) * HABIT.sway) * DEG
    return { name: chosen.name, route: chosen.points, walk, face }
  }
  /** She sets off on a way that was chosen. */
  function setOff(choice, sight) {
    const seconds = body.walk(choice.walk, { face: choice.face })
    state = { name: 'walk', to: choice.name, points: choice.route, next: 0, due: clock + seconds, sight: sight?.n }
    note('walk', choice.name)
  }
  /** Picks where to go next and sets off at once. Returns false when there is nowhere she can go now. */
  function leave(sight, turning = false) {
    const choice = choose(sight, turning)
    if (choice) setOff(choice, sight)
    return !!choice
  }

  body.on((type) => {
    if (type !== 'arrive' || state.name !== 'walk') return
    visited.unshift(state.to)
    visited.length = Math.min(visited.length, HABIT.recent.length + 1)
    settle(state.to)
  })

  const doing = { act: null, at: null, n: 0, going: null }

  return {
    seed,
    HABIT,
    log,
    get state() { return state },
    /** Seconds of her time that have passed (the `t` of the log). */
    get clock() { return clock },
    /** Her strolls are turned off (she keeps to the place she is at), or on again. */
    linger(on) {
      lingers = !!on
      // about to set off, she stays after all (unless she is stepping out of the view of a terminal)
      if (lingers && state.name === 'stay' && state.at && state.go && !state.aside) { state.go = null; state.until = clock }
    },
    get lingers() { return lingers },
    /** For the tools: she is at a place at once, doing one of its things (a given one, or one drawn as usual). */
    put(place, act = null) {
      if (!PLACES[place] || (act && !ACTS[act])) throw new Error(`roam.put: no such place or thing to do (${place}, ${act})`)
      body.standAt(PLACES[place].x, PLACES[place].z, PLACES[place].face * DEG)
      visited.unshift(place)
      visited.length = Math.min(visited.length, HABIT.recent.length + 1)
      settle(place, false, 1, act)
    },
    /** For the tools: she does another thing where she is, as she does by herself now and then (a given one). */
    more(act) {
      if (state.name !== 'stay' || !state.at || !ACTS[act]) throw new Error(`roam.more: she is at no place, or there is no such thing to do (${act})`)
      settle(state.at, true, 1, act)
    },
    /**
     * What she is doing, for whoever makes it look like something (manner.js). act: the thing she does where she
     * stands (null on her way); at: the place; n: the count of her stays; going: about to set off, the first point
     * of her way.
     */
    get doing() {
      const stays = state.name === 'stay'
      doing.act = stays ? state.act : null
      doing.at = stays ? state.at : null
      doing.n = stays ? state.n : 0
      doing.going = stays && state.go ? state.go.walk[0] : null
      return doing
    },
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
        if (inSight && !state.aside) { state.aside = true; state.go = null; state.was = state.until; state.until = Math.min(state.until, clock + draw(HABIT.aside)) }
        // (the terminal was shut again before she had set off: she stays for the time she had)
        else if (!inSight && state.aside) { state.aside = false; state.go = null; state.until = state.was }
        if (state.go) {
          // a terminal was opened across the way she is about to go: she looks for another way, and does not take
          // up something else where she is instead
          if (crosses(sight, state.go.route)) { state.go = null; state.more = true; return }
          // she has looked the way she is going: she sets off
          if (clock < state.go.at || body.moving) return
          setOff(state.go, sight)
        } else if (clock >= state.until && !body.moving) {
          // keeping to her place, she does the next thing that is done there, or the same again where there is one
          if (lingers && state.at && !state.aside) {
            if (Object.keys(PLACES[state.at].acts).length > 1) settle(state.at, true)
            else state.until = clock + draw(ACTS[state.act])
            return
          }
          // done with one thing, she sometimes does another where she is
          if (state.at && !state.more && !state.aside && Object.keys(PLACES[state.at].acts).length > 1 && random() < HABIT.more) { settle(state.at, true); return }
          const choice = choose(sight)
          if (!choice) { state.until = clock + draw(HABIT.rest); return }
          choice.at = clock + (state.aside ? 0 : draw(HABIT.glance))
          state.go = choice
        }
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
        settle(null)
      }
    },
  }
}
