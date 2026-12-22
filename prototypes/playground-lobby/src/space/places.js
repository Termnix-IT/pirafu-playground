// The room as the resident knows it: where the floor is, what stands on it, where she likes to stand, and how
// she gets from one place to another. Plain numbers and plain functions, with nothing of three.js in them: the
// lobby uses them to move her (roam.js), and the tools use them to check her paths against the room as it is
// drawn (scripts/check.mjs) and to draw the plan (prototypes/playground-character/tools/plan.mjs).
//
// Coordinates are the room's: x to the right of the lobby's view, z toward its camera, metres. A heading of 0
// faces +z, toward the camera; a positive one turns to +x.
//
// The numbers of DAIS and SOLIDS are read off the room itself (tools/plan.mjs measures it from above). When the
// 3D space is rebuilt, plan.mjs and check.mjs say which of them no longer fits.

const DEG = Math.PI / 180

/** The dais in the middle of the room: two low steps, each a disc. [radius, height of its top]. */
export const DAIS = { x: 1.1, z: -0.8, top: [2.5, 0.24], step: [2.95, 0.12] }

/** How high the floor is at a place: the floor, the step of the dais, or its top. */
export function groundAt(x, z) {
  const r = Math.hypot(x - DAIS.x, z - DAIS.z)
  return r < DAIS.top[0] ? DAIS.top[1] : r < DAIS.step[0] ? DAIS.step[1] : 0
}

/**
 * The part of the floor she keeps to. Beyond it are the walls and their planters, the far end of the hall where
 * she would be a speck, and the strip before the lobby's camera, where she would fill the picture and the menu
 * along the bottom of the screen would cover her feet.
 */
export const RANGE = { x: [-7.2, 7.2], z: [-7.4, 3.7] }

/**
 * What stands on the floor, as simple shapes that hold all of it: a disc (r) or a box (half sizes a and b, turned
 * by `turn` degrees from the x axis toward z). These are the only colliders the lobby has.
 * The lobby no longer shows the signposts of the terminals; the three spots they stood on are still kept free, since
 * her ways through the room were laid round them.
 */
export const SOLIDS = [
  { name: 'media', x: -3.89, z: -5.19, a: 0.95, b: 0.34, turn: -38.9 },
  { name: 'media sign', x: -2.39, z: -6.04, a: 0.4, b: 0.2, turn: -24.9 },
  { name: 'lamp', x: -6.7, z: -3.9, r: 0.42 },
  { name: 'tree', x: -5.9, z: -2.2, r: 1.08 },
  { name: 'tool', x: 1.35, z: -0.84, a: 1.33, b: 0.6, turn: -17.8 },
  { name: 'curtain', x: 6.7, z: 0.78, a: 2.28, b: 0.14, turn: 74.2 },
  { name: 'x', x: 3.7, z: 2.42, r: 0.68 },
  { name: 'x sign', x: 3.13, z: 1.7, r: 0.36 },
  { name: 'game', x: -2.1, z: 3.0, a: 0.88, b: 0.44, turn: -5.7 },
  { name: 'game sign', x: -0.55, z: 3.45, a: 0.33, b: 0.13, turn: 0 },
  { name: 'orb', x: 5.3, z: 3.6, r: 0.37 },
  { name: 'stool', x: -1.75, z: 3.92, r: 0.22 },
  { name: 'sofa', x: 3.17, z: 4.9, r: 0.98 },
  { name: 'side table', x: 1.65, z: 5.15, r: 0.32 },
]

/** How far a place is from the edge of a solid (negative inside it). */
export function distanceTo(solid, x, z) {
  const dx = x - solid.x, dz = z - solid.z
  if (solid.r !== undefined) return Math.hypot(dx, dz) - solid.r
  const cos = Math.cos(solid.turn * DEG), sin = Math.sin(solid.turn * DEG)
  const u = Math.abs(dx * cos + dz * sin) - solid.a, v = Math.abs(-dx * sin + dz * cos) - solid.b
  return u > 0 && v > 0 ? Math.hypot(u, v) : Math.max(u, v)
}

/** How far a place is from the nearest thing she could walk into: a solid, or the edge of her part of the floor. */
export function clearanceAt(x, z) {
  let nearest = Math.min(x - RANGE.x[0], RANGE.x[1] - x, z - RANGE.z[0], RANGE.z[1] - z)
  for (const solid of SOLIDS) nearest = Math.min(nearest, distanceTo(solid, x, z))
  return nearest
}

// PAD: the room a link keeps from things (from the middle of her body). She rounds the corners of her way, by up
// to BEND / 4, so she herself passes things PAD - BEND / 4 away at the least: SLIM, which is also what is asked of
// a line from wherever she happens to be. RIM: how far a link stays from the rim of the dais.
export const PAD = 0.48
const BEND = 0.5
export const SLIM = 0.34
const RIM = 0.34

/**
 * Whether she can walk straight from a to b: nothing nearer than `pad` all the way, and the rim of the dais not
 * crossed (it is crossed only on a ramp: see RAMPS).
 */
export function clearLine(a, b, pad = PAD) {
  const length = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(length / 0.08))
  const level = groundAt(a.x, a.z)
  if (groundAt(b.x, b.z) !== level || (level !== 0 && level !== DAIS.top[1])) return false
  for (let i = 0; i <= n; i += 1) {
    const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n
    if (clearanceAt(x, z) < pad) return false
    const r = Math.hypot(x - DAIS.x, z - DAIS.z)
    if (level === 0 ? r < DAIS.step[0] + RIM : r > DAIS.top[0] - RIM) return false
  }
  return true
}

/** A place on the ring around the dais: `angle` degrees round from the side of the lobby's camera, toward +x. */
const ring = (angle, r) => ({ x: +(DAIS.x + Math.sin(angle * DEG) * r).toFixed(2), z: +(DAIS.z + Math.cos(angle * DEG) * r).toFixed(2) })

/**
 * Things in the room she looks at: a point of each (y: metres over the floor). The four terminals are named as in
 * SOLIDS; floor.mjs holds their points against the screens of the room as it is drawn (`misfits`).
 */
export const SIGHTS = {
  game: { x: -2.2, y: 1.1, z: 3.0 },
  tool: { x: 1.1, y: 1.5, z: -0.95 },
  x: { x: 3.75, y: 1.5, z: 2.35 },
  media: { x: -3.8, y: 1.05, z: -5.05 },
  tree: { x: -5.9, y: 2.5, z: -2.2 },      // up in its crown, where the oranges are
}

/**
 * Where she stands. face: the heading she takes there (degrees), which is toward something worth looking at and
 * never simply toward the camera; acts: what she does there and how readily (see ACTS in roam.js: looking out at
 * the sea, looking at a terminal, resting, or simply standing; how long each lasts is there too); looks: the
 * thing of SIGHTS she has come to look at, if any; weight: how readily she picks the place. None of them hides
 * the screen of a terminal from the lobby's view, and none is before a terminal, where the camera comes to stand when the
 * terminal is opened (plan.mjs checks both).
 * They are also chosen for being seen: from the lobby's camera much of the floor lies behind the furniture in
 * the foreground (plan.mjs draws how much of her is seen from where). Beside the film terminal she would be out
 * of sight behind the GAME desk, and beside the X terminal behind the sofa and at the edge of the picture: she
 * looks at those two from further off, where she is seen. The two places that are seen least have the smallest
 * weight.
 */
export const PLACES = {
  // Before the dais, beside the GAME desk: where she stands if she does not go about by herself. Far enough
  // back that the menu along the bottom of the screen does not cover her feet, on wide screens and on low ones
  // (at z 3.9 it did). She is turned half away from the lobby's camera, toward the middle of the room: seen full
  // face in the middle of the picture she read as something to press, which she is not.
  home: { x: 0.1, z: 2.7, face: 34, acts: { idle: 1, rest: 0.5 }, weight: 1.2 },
  // at the end of the GAME desk, looking along it (at the left edge of the picture on a wide screen)
  game: { x: -3.75, z: 2.9, face: 96, acts: { terminal: 1, idle: 0.4 }, looks: 'game', weight: 0.6 },
  // the open floor on the left, looking out at the sea through the glass
  seaLeft: { x: -4.4, z: 0.9, face: -78, acts: { sea: 1, rest: 0.35 }, weight: 1.2 },
  // by the orange tree, looking up into it
  tree: { x: -5.0, z: -0.5, face: -152, acts: { idle: 1, rest: 0.45 }, looks: 'tree', weight: 0.9 },
  // behind the dais, looking over at the film terminal
  media: { x: -0.8, z: -4.4, face: -104, acts: { terminal: 1, idle: 0.4 }, looks: 'media', weight: 1 },
  // further back, looking down the hall to the far sea
  farLeft: { x: -0.7, z: -6.3, face: 174, acts: { sea: 1, rest: 0.3 }, weight: 1 },
  // behind the dais on the right, looking out at the sea past the end of the curtain
  right: { x: 3.7, z: -3.6, face: 112, acts: { sea: 1, rest: 0.35 }, weight: 1.1 },
  // the far right of the room, by the glass (the X terminal hides her legs from the lobby's camera)
  seaRight: { x: 5.6, z: -5.4, face: 96, acts: { sea: 1, rest: 0.3 }, weight: 0.6 },
  // on the dais, at the end of the long desk, looking at the TOOL terminal
  dais: { x: -0.28, z: 0.1, face: 127, acts: { terminal: 1, idle: 0.5 }, looks: 'tool', weight: 1.1 },
  // on the dais, to the right of the desk, looking over at the X terminal: she is seen from the front here
  daisRight: { x: 2.8, z: 0.3, face: 23, acts: { terminal: 0.8, idle: 0.5, rest: 0.3 }, looks: 'x', weight: 1.1 },
}

/**
 * Points she passes through without stopping: a ring around the dais, open at the front right, where the X
 * terminal stands against the rim. The ramp is the one way onto the dais: a straight line from outside to the
 * place on it, so that she meets the two steps squarely. On the dais she goes round the front of the long desk.
 */
export const WAYS = {
  ringFrontLeft: ring(-45, 3.75),
  ringLeft: ring(-90, 3.75),
  ringBackLeft: ring(-135, 3.75),
  ringBack: ring(180, 3.75),
  ringBackRight: ring(135, 3.75),
  ringRight: ring(90, 3.75),
  rampFoot: { x: -2.04, z: 1.25 },
  rampStart: { x: -1.62, z: 0.97 },
  daisFront: { x: 0.0, z: 0.95 },
}
/** The ways onto the dais: [from outside, where the straight line begins, the place on the dais]. */
export const RAMPS = [['rampFoot', 'rampStart', 'dais']]

const NODES = { ...PLACES, ...WAYS }
const between = (a, b) => Math.hypot(b.x - a.x, b.z - a.z)

/** Every pair of points she can walk between in a straight line: [a, b, metres]. Worked out once. */
export const LINKS = (() => {
  const links = []
  const ramp = new Set(RAMPS.map(([, start]) => start))
  const names = Object.keys(NODES)
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      // where a ramp begins, she goes on along the ramp and nowhere else (a straight line joins only points on
      // one level anyway: the floor, or the top of the dais)
      if (ramp.has(names[i]) || ramp.has(names[j])) continue
      const metres = between(NODES[names[i]], NODES[names[j]])
      if (metres < 9 && clearLine(NODES[names[i]], NODES[names[j]])) links.push([names[i], names[j], metres])
    }
  }
  for (const [foot, start, top] of RAMPS) {
    links.push([foot, start, between(NODES[foot], NODES[start])], [start, top, between(NODES[start], NODES[top])])
  }
  return links
})()

const NEAR = {}
for (const name of Object.keys(NODES)) NEAR[name] = []
for (const [a, b, metres] of LINKS) { NEAR[a].push([b, metres]); NEAR[b].push([a, metres]) }

/** The shortest way to a point by the links, from any of the starts ([name, metres to it]): names, or null. */
function wayFrom(starts, to) {
  const best = {}, came = {}, open = new Set()
  for (const [name, metres] of starts) { best[name] = metres; open.add(name) }
  while (open.size) {
    let at = null
    for (const name of open) if (at === null || best[name] < best[at]) at = name
    if (at === to) break
    open.delete(at)
    for (const [next, metres] of NEAR[at]) {
      // a turn costs a little, so that of two ways about as long the straighter one is taken
      const cost = best[at] + metres + 0.25
      if (best[next] === undefined || cost < best[next]) { best[next] = cost; came[next] = at; open.add(next) }
    }
  }
  if (best[to] === undefined) return null
  const way = [to]
  while (came[way[0]] !== undefined) way.unshift(came[way[0]])
  return way
}

/** The shortest way between two points by the links: their names, both ends included, or null. */
export const wayBetween = (from, to) => wayFrom([[from, 0]], to)

/**
 * The points to walk through to a place: [{ x, z }], the place itself last, or null if there is no way. `from` is
 * the name of the point she stands at, or where she is ({ x, z }) when she is between points: she then joins the
 * links at whichever point makes the whole way shortest, among those she can reach in a straight line that keeps
 * `pad` from things. If she can reach none so, she is given a way all the same (see below), unless `strict`.
 */
export function routeTo(from, to, pad = SLIM, strict = false) {
  let starts
  if (typeof from === 'string') starts = [[from, 0]]
  else {
    const names = Object.keys(NODES)
    const reach = (room) => names.filter((name) => clearLine(from, NODES[name], room)).map((name) => [name, between(from, NODES[name])])
    starts = reach(pad)
    if (!starts.length && strict) return null
    if (!starts.length) {
      // On the steps of the dais she is on a ramp, and goes on to either end of it. Anywhere else she has no
      // straight line to a point she should not be: she takes one that passes things closer, but through nothing;
      // and if there is none, makes for the nearest point all the same, rather than stand where she is for good.
      const ramp = RAMPS.find(([, start, top]) => offLine(from, NODES[start], NODES[top]) < 0.3)
      if (ramp) starts = [ramp[1], ramp[2]].map((name) => [name, between(from, NODES[name])])
      else starts = reach(0.2)
      if (!starts.length) starts = [names.reduce((a, b) => (between(from, NODES[a]) <= between(from, NODES[b]) ? a : b))].map((name) => [name, between(from, NODES[name])])
    }
  }
  const way = wayFrom(starts, to)
  if (!way) return null
  const points = way.map((name) => ({ x: NODES[name].x, z: NODES[name].z }))
  // standing on the first point already, she does not walk to it
  return typeof from === 'string' || between(from, points[0]) < 0.05 ? points.slice(1) : points
}

/** Which side of the line from a to b a place is on: positive on one side, negative on the other. */
export const sideOf = (p, a, b) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)

/** How far a place is from the line between two others (from the nearest part of it). */
export function offLine(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, d = dx * dx + dz * dz
  const k = d ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / d)) : 0
  return Math.hypot(p.x - a.x - dx * k, p.z - a.z - dz * k)
}

/**
 * The same way with a point put in shortly before and after each corner. She rounds the corners of the way she
 * is given (body.js), and with these points she rounds them near the corner only: without them the curve of a
 * long way strays from the links by a quarter of their length, into whatever stands beside them.
 */
export function bent(from, points) {
  const all = [from, ...points], out = []
  for (let i = 1; i < all.length; i += 1) {
    const a = all[i - 1], b = all[i], length = between(a, b)
    const d = Math.min(BEND, length / 3)
    if (length > 0.3) {
      if (i > 1) out.push({ x: a.x + (b.x - a.x) * d / length, z: a.z + (b.z - a.z) * d / length })
      if (i < all.length - 1) out.push({ x: b.x - (b.x - a.x) * d / length, z: b.z - (b.z - a.z) * d / length })
    }
    out.push({ x: b.x, z: b.z })
  }
  return out
}

/** Metres along a way from where it starts. */
export function lengthOf(from, points) {
  let at = from, metres = 0
  for (const p of points) { metres += between(at, p); at = p }
  return metres
}

/** The point with this name (a place or a point she passes). */
export const pointOf = (name) => NODES[name]
