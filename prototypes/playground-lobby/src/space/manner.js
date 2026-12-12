// How the things the resident does look. roam.js says what she is doing and where ("looking out at the sea, at
// the place on the left"); this makes it something to see: where her eyes go, how she holds herself, and the
// small things she does now and then while she stands. It works through what body.js offers (look, hold, turn)
// and through her eyelids. Nothing here is a recorded motion, and none of it is needed for her to walk: on her way
// all of it is let go, at once and without waiting for anything to finish.
import { PLACES, SIGHTS, groundAt } from './places.js'
import { seeded } from './roam.js'

const DEG = Math.PI / 180
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI }

// eye: metres from the floor to her eyes; reach: degrees to either side her head and eyes turn to something
// without her body turning; camera: where the lobby's camera stands (she does not turn to face it: seen full
// face she reads as something to press, which she is not), and `away`: degrees she keeps her front from it.
// settle: seconds after she arrives until she takes up the way she holds herself there.
//
// For each thing she does (the names are roam.js's ACTS):
//   poise  how she holds herself through it. stand: the chance that she puts her weight on one leg; hands: the
//          chance that she joins her hands before her
//   gaze   where she looks. hold: seconds on one point; on: the share of her glances that go to what she is
//          there for (the place's `looks`; simply standing somewhere without one, anything of SIGHTS she can
//          see); the rest go side: degrees to either side of straight ahead, and down: from..to degrees below
//          level (above it when negative); wide: the share of those that go further, up to `far` degrees to the side
//   every  seconds between the small things she does; does: how readily each (see `does` below)
export const MANNER = {
  eye: 1.7, reach: 62, camera: { x: 0.9, z: 9.6 }, away: 40, settle: [0.5, 1.6],
  idle: {
    poise: { stand: 0.6, hands: 0.2 },
    gaze: { hold: [2.2, 6.5], on: 0.45, side: 12, down: [-6, 4], wide: 0.3, far: 34 },
    every: [4, 9], does: { shift: 1, tilt: 0.8, around: 1, up: 0.5, hands: 0.5, turn: 0.5 },
  },
  sea: {
    poise: { stand: 0.85, hands: 0.45 },
    gaze: { hold: [4, 10], on: 0, side: 24, down: [-3, 6], wide: 0.12, far: 42 },
    every: [6, 13], does: { shift: 1, breath: 1, up: 0.7, hands: 0.6, tilt: 0.3 },
  },
  terminal: {
    poise: { stand: 0.5, hands: 0.25 },
    gaze: { hold: [1.6, 4.5], on: 0.8, side: 10, down: [-2, 8], wide: 0.15, far: 30 },
    every: [3, 6.5], does: { peer: 1.6, tilt: 1, shift: 0.5 },
  },
  rest: {
    poise: { stand: 0.9, hands: 0.55 },
    gaze: { hold: [4, 9], on: 0, side: 14, down: [5, 15], wide: 0.2, far: 36 },
    every: [5, 11], does: { shift: 1, breath: 1.2, stretch: 0.8, around: 0.5, hands: 0.5 },
  },
}

/**
 * @param {object} body the body that is held and turned (body.js)
 * @param {object} o
 * @param {number} [o.seed] the same seed gives the same doings again
 * @param {(yaw: number, pitch: number) => void} o.see turns her eyes and her head: radians from straight ahead of
 *   her body, to her left and downward
 * @param {(on: boolean) => void} o.shut closes her eyes for a while, or lets them open
 */
export function createManner(body, { seed = (Math.random() * 2 ** 32) >>> 0, see, shut }) {
  const random = seeded((seed ^ 0x9e3779b9) >>> 0)
  const draw = ([a, b]) => a + random() * (b - a)
  const spread = (a) => (random() * 2 - 1) * a
  const either = () => (random() < 0.5 ? -1 : 1)

  let stay = -1                       // the stay she is in, by roam's count
  let act = null, place = null        // what she is doing, and the place she is at (PLACES[..], or null)
  const base = { stand: 0, hands: 0 } // how she holds herself between the small things
  let settle = 0                      // seconds until she takes that up
  let wait = 0                        // seconds until she looks somewhere else
  let pinned = false                  // a small thing has her eyes
  let next = 0                        // seconds until the next small thing
  let now = null                      // the small thing she is doing: { name, t, steps, end, done }
  let last = null                     // the one before
  const once = new Set()              // those she does not do twice in one stay
  let going = false                   // she is looking the way she is about to go
  const told = []                     // what she did, for the tools: the names of the small things, the last ones
  const counts = {}                   // and how often she has done each

  /** Where a point of the room is from her eyes: radians to her left and downward, and metres away. */
  function toward(point) {
    const r = body.root, dx = point.x - r.x, dz = point.z - r.z, far = Math.hypot(dx, dz)
    return { yaw: wrap(Math.atan2(dx, dz) - r.yaw), pitch: -Math.atan2(point.y - groundAt(r.x, r.z) - MANNER.eye, far), far }
  }
  const look = (yaw, pitch) => see(clamp(yaw, -MANNER.reach * DEG, MANNER.reach * DEG), pitch)
  /** What she is there for, if she can see it from where she stands, the way she faces now. */
  function thing() {
    const names = place?.looks ? [place.looks] : act === 'idle' ? Object.keys(SIGHTS) : []
    const seen = names.map((name) => toward(SIGHTS[name])).filter((to) => Math.abs(to.yaw) <= MANNER.reach * DEG && to.far > 0.8)
    return seen.length ? seen[Math.floor(random() * seen.length)] : null
  }

  /** She looks somewhere else, as what she is doing has her look. */
  function glance() {
    const gaze = MANNER[act].gaze
    wait = draw(gaze.hold)
    const at = random() < gaze.on ? thing() : null
    if (at) look(at.yaw + spread(4) * DEG, at.pitch + spread(3) * DEG)
    else look(spread(random() < gaze.wide ? gaze.far : gaze.side) * DEG, draw(gaze.down) * DEG)
  }

  // The small things. Each begins at once and returns how it goes on: end: seconds until it is over; steps: what
  // happens at which second; done: instead of `end`, a test for its being over. None of them keeps her from
  // walking off: `cancel` drops what is left of one.
  const does = {
    /** Her weight goes to the other leg. */
    shift() {
      base.stand = (base.stand > 0 ? -1 : base.stand < 0 ? 1 : either()) * draw([0.7, 1])
      body.hold({ stand: base.stand })
      return { end: 2.6 }
    },
    /** Her head to one side for a moment, as over a thought. */
    tilt() {
      const held = draw([1.6, 3.2])
      body.hold({ tilt: either() * draw([0.1, 0.17]) })
      return { end: held + 1, steps: [[held, () => body.hold({ tilt: 0 })]] }
    },
    /** A deep breath; at rest she often shuts her eyes over it. */
    breath() {
      const closes = act === 'rest' && random() < 0.6
      body.hold({ lift: 1 })
      return { end: 4.4, steps: [[0.3, () => { if (closes) shut(true) }], [2, () => body.hold({ lift: 0 })], [2.7, () => shut(false)]] }
    },
    /** Up at the sky. */
    up() {
      pinned = true
      look(spread(14) * DEG, -draw([15, 25]) * DEG)
      return { end: draw([2.5, 5]) }
    },
    /** A look about her: far to one side, then to the other. */
    around() {
      const side = either(), first = draw([1.3, 2.2])
      pinned = true
      look(side * draw([40, 56]) * DEG, spread(4) * DEG)
      return { end: first + draw([1.2, 2]), steps: [[first, () => look(-side * draw([28, 48]) * DEG, spread(4) * DEG)]] }
    },
    /** She leans toward what she is looking at, the more the nearer it is. */
    peer() {
      const at = thing()
      if (!at) return null
      const held = draw([2.5, 5])
      pinned = true
      look(at.yaw, at.pitch)
      body.hold({ lean: clamp(0.36 - at.far * 0.06, 0.12, 0.28) })
      return { end: held + 1.4, steps: [[held, () => { body.hold({ lean: 0 }); pinned = false; wait = 0.4 }]] }
    },
    /** A small stretch: her joined hands pushed down before her, her shoulders up, her eyes shut. Once a stay. */
    stretch() {
      once.add('stretch')
      body.hold({ hands: 1 })
      return {
        end: 5.8,
        steps: [
          [1, () => { body.hold({ reach: 1, lift: 1 }); pinned = true; look(0, -8 * DEG); shut(true) }],
          [3.3, () => { body.hold({ reach: 0, lift: 0 }); shut(false) }],
          [4.7, () => body.hold({ hands: base.hands })],
        ],
      }
    },
    /** Her hands come together before her, or go back to her sides. */
    hands() {
      base.hands = base.hands ? 0 : 1
      body.hold({ hands: base.hands })
      return { end: 2.4 }
    },
    /** She turns on the spot to something else in the room, though never to face the lobby's camera. Once a stay. */
    turn() {
      const r = body.root, camera = Math.atan2(MANNER.camera.x - r.x, MANNER.camera.z - r.z)
      const ways = Object.values(SIGHTS).map((point) => Math.atan2(point.x - r.x, point.z - r.z) + spread(8) * DEG)
        .filter((way) => Math.abs(wrap(way - r.yaw)) > 35 * DEG && Math.abs(wrap(way - camera)) > MANNER.away * DEG)
      if (!ways.length) return null
      once.add('turn')
      body.turn(ways[Math.floor(random() * ways.length)])
      return { done: () => !body.moving, steps: [] }
    },
  }

  function cancel() {
    now = null
    pinned = false
  }
  function begin(doing) {
    stay = doing.n
    act = doing.act
    place = doing.at ? PLACES[doing.at] : null
    const manner = MANNER[act]
    cancel()
    once.clear()
    going = false
    base.stand = random() < manner.poise.stand ? either() * draw([0.6, 1]) : 0
    base.hands = random() < manner.poise.hands ? 1 : 0
    settle = draw(MANNER.settle)
    next = settle + draw(manner.every) * 0.7
    wait = draw([0.3, 1.2])
    body.hold({ lean: 0, tilt: 0, lift: 0, reach: 0 })
    shut(false)
  }

  return {
    MANNER,
    /** What she is doing, for the tools: act, small: the small thing in hand, told: the last ones done, counts: how often each. */
    get state() { return { act, small: now?.name ?? null, told, counts, stand: base.stand, hands: base.hands } },
    /** With `still` set she keeps the way she holds herself and does none of the small things (for the tools). */
    still: false,
    /**
     * @param {number} dt seconds; none pass while she is to keep still (reduced motion)
     * @param {{ act: string | null, at: string | null, n: number, going: { x: number, z: number } | null }} doing
     *   what she is doing (roam.js: `doing`); act is null on her way somewhere
     */
    update(dt, doing) {
      if (dt <= 0 || this.still) return
      if (!doing.act) {
        // on her way: nothing is held, and she looks where she is going
        if (act) { act = null; stay = -1; cancel(); body.hold({ stand: 0, lean: 0, tilt: 0, lift: 0, hands: 0, reach: 0 }); shut(false) }
        return
      }
      if (doing.n !== stay) begin(doing)
      if (doing.going) {
        // about to set off: she lets go of what she was doing, and looks the way she will go
        if (!going) {
          going = true
          cancel()
          body.hold({ lean: 0, tilt: 0, lift: 0, hands: 0, reach: 0 })
          shut(false)
          look(toward({ x: doing.going.x, y: 0, z: doing.going.z }).yaw, 3 * DEG)
        }
        return
      }
      // (she did not go after all, a terminal having been opened across her way: she is as she was)
      if (going) { going = false; wait = 0; next = Math.max(next, 2); body.hold({ hands: base.hands }) }
      if (settle > 0 && (settle -= dt) <= 0) body.hold({ stand: base.stand, hands: base.hands })
      // the small things, one at a time
      if (now) {
        now.t += dt
        while (now && now.steps.length && now.steps[0][0] <= now.t) now.steps.shift()[1]()
        if (now && (now.done ? now.t > 1 && now.done() : now.t >= now.end)) { cancel(); wait = Math.min(wait, 0.3); next = draw(MANNER[act].every) }
      } else if ((next -= dt) <= 0 && !body.moving) {
        const all = Object.entries(MANNER[act].does).filter(([name]) => !once.has(name)).map(([name, weight]) => [name, weight * (name === last ? 0.2 : 1)])
        let pick = random() * all.reduce((sum, [, weight]) => sum + weight, 0), name = all[all.length - 1][0]
        for (const [n, weight] of all) { pick -= weight; if (pick <= 0) { name = n; break } }
        const goes = does[name]()
        if (goes) {
          now = { name, t: 0, steps: goes.steps ?? [], end: goes.end ?? Infinity, done: goes.done }
          last = name
          told.push(name)
          counts[name] = (counts[name] ?? 0) + 1
          if (told.length > 40) told.shift()
        } else next = 2
      }
      // her eyes
      if (!pinned && (wait -= dt) <= 0) glance()
    },
  }
}
