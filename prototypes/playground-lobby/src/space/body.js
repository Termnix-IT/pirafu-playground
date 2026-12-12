// How the resident stands, walks and turns. Nothing here is a recorded motion: the model carries no animation,
// so the movement is worked out from where her feet are.
//
// The feet come first. A foot is either planted on a print (a place on the floor, kept in the room's own
// coordinates, so a planted foot cannot slide) or swinging from one print to the next. Where the next print
// lies is read from the path she is going to follow, so the first step of a walk is short, the last one brings
// her feet together, and turning on the spot is the same stepping with no ground covered.
// The rest follows the feet: the legs are solved from hip to ankle (two-bone IK), the hips sink as far as the
// legs need, lean over the foot that carries her and turn with the stride, the chest turns against the hips,
// and the arms swing against the legs. Standing still is the same body with both feet planted.
//
// Bones are the VRM's normalised human bones: every bone is unrotated in the rest pose (a T-pose facing +Z).
import * as THREE from 'three'

const DEG = Math.PI / 180
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI }
/** Moves a value toward its target at a rate (1/s) that does not depend on the frame rate. */
const ease = (dt, rate) => 1 - Math.exp(-dt * rate)

// The walk of a calm person in no hurry.
// speed: m/s on a long straight; step: metres from one footfall to the next at that speed, and `slow`: the share
// of it that is left as she comes to rest; period: the longest a step may take (s); swing: share of a step's time
// the foot is in the air; clear: how high the ankle rises in mid-swing over a full step (m), and at least;
// width / toe: half the distance between her feet and how far they point outward, [standing, walking];
// strike: how far the toes point up when the heel lands; rollOn: seconds from heel to flat foot;
// heel: the heel leaves the floor once the hip is [from, to] metres ahead of the ankle, up to `lift` radians;
// reach: how far the leg may straighten (share of its length) - a leg at full length snaps at the knee.
// edge: how far from the edge of a step a foot is set down (m), drop: how far below a step the heel is set down
// from the step's wall where there is room (the foot comes down past the edge above it), over: how much higher a
// foot is carried across an edge,
// and stairs: the share of her speed she keeps there.
export const GAIT = {
  speed: 0.82, step: 0.5, slow: 0.4, period: 0.72, swing: 0.74,
  clear: 0.045, clearMin: 0.018,
  width: [0.078, 0.068], toe: [9 * DEG, 5 * DEG],
  strike: 13 * DEG, rollOn: 0.11,
  heel: { from: 0.11, to: 0.37, lift: 34 * DEG },
  reach: 0.994,
  edge: 0.07, drop: 0.16, over: 0.04, stairs: 0.55,
  accel: 1.1, brake: 0.95, turn: 1.9, turnStill: 1.45,
}
// The body over the feet. sink: how far the hips sit below the height of straight legs; sway: share of the way
// the hips move toward the foot that carries her; twist: radians the hips turn per metre one foot is ahead of
// the other; list: radians the hip of the lifted leg drops; lean: forward lean at full speed;
// arm: radians an arm swings per metre the opposite foot is ahead, elbow: how much more it bends going forward.
export const CARRIAGE = { sink: 0.013, sway: 0.3, twist: 0.2, list: 3.2 * DEG, lean: 2.2 * DEG, arm: 0.8, elbow: 0.55 }
// The arms at rest, from the T-pose: down: how far the upper arm comes down; fore: how far it hangs forward;
// in: how far it turns inward; elbow, wrist: bends; curl: how far the fingers close.
export const REST = { shoulder: 5 * DEG, down: 80 * DEG, fore: 2 * DEG, in: 12 * DEG, elbow: 12 * DEG, wrist: 6 * DEG, curl: 22 * DEG, thumb: 14 * DEG }

// How she holds herself while she stands, beyond the plain stance. What she is doing (manner.js) asks for it
// with body.hold(); here it comes and goes smoothly, and all of it is let go as she walks.
//   stand  the leg that carries her, -1 (right) to 1 (left): the hips go over that foot (side, metres) and turn
//          (twist), the hip of the other leg drops (list), and that leg is eased, its heel a little off the floor
//   lean   radians her trunk leans forward, to look into something: shared between hips, spine and chest; the hips
//          go back under her (back, metres per radian) and the head keeps most of its own level (head)
//   tilt   radians her head is tilted to her left
//   lift   0 to 1, a deep breath: the chest opens (chest, radians) and the shoulders rise (shoulder)
//   hands  0 to 1, her hands joined before her; reach: 0 to 1, the joined hands pushed forward and down
// time: seconds each takes to come about (a little under half of it to be let go for a walk).
export const POISE = {
  stand: { side: 0.03, twist: 3.5 * DEG, list: 5 * DEG, drop: 0.004, heel: 7 * DEG },
  lean: { hips: 0.4, spine: 0.3, chest: 0.3, back: 0.2, head: 0.85 },
  lift: { chest: 5.5 * DEG, shoulder: 3 * DEG },
  time: { stand: 1.7, lean: 1.3, tilt: 0.9, lift: 1.5, hands: 1.2, reach: 1.3 },
}
// Her hands joined before her, in the frame of her hips: x to the side of the hand in question, y up, z ahead.
// wrist: where the wrist is (metres); fingers / back: the way the fingers point and the way the back of the hand
// faces; elbow: the way the elbow is turned out. front: at rest; reach: pushed forward and down. The left hand
// lies over the right: `over` is how much further from her its wrist is.
export const HANDS = {
  front: { wrist: [0.062, -0.02, 0.15], fingers: [-0.75, -0.62, 0.1], back: [0, 0.25, 1], elbow: [1, -0.25, -0.55] },
  reach: { wrist: [0.035, -0.02, 0.215], fingers: [-0.7, -0.66, 0.2], back: [0, 0.4, 1], elbow: [1, -0.3, -0.4] },
  over: 0.022,
}

/** Follows a target without a start or a stop that can be seen (a critically damped spring). s: { x, v }. */
function follow(s, target, dt, time) {
  if (dt <= 0) return
  const w = 2 / time, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const d = s.x - target, t = (s.v + w * d) * dt
  s.v = (s.v - w * t) * e
  s.x = target + (d + t) * e
}

const FINGERS = ['Index', 'Middle', 'Ring', 'Little']
const JOINTS = ['Proximal', 'Intermediate', 'Distal']

/**
 * @param {import('@pixiv/three-vrm').VRM} vrm
 * @param {THREE.Group} figure her place on the floor and her heading; this module moves it
 * @param {object} [o]
 * @param {(x: number, z: number) => number} [o.ground] how high the floor is at a place of the room: flat, with steps
 */
export function createBody(vrm, figure, { ground: groundAt = () => 0 } = {}) {
  const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name)
  const bones = {}
  for (const name of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head']) bones[name] = bone(name)
  for (const side of ['left', 'right']) {
    for (const part of ['UpperLeg', 'LowerLeg', 'Foot', 'Toes', 'Shoulder', 'UpperArm', 'LowerArm', 'Hand']) bones[side + part] = bone(side + part)
  }

  // ---------- the measures of this body, read from its rest pose
  vrm.scene.updateMatrixWorld(true)
  const rest = {}
  const at = (name) => bones[name].getWorldPosition(new THREE.Vector3())
  rest.hips = bones.hips.position.clone()
  const legs = {}
  for (const side of ['left', 'right']) {
    const hip = at(side + 'UpperLeg'), knee = at(side + 'LowerLeg'), ankle = at(side + 'Foot'), toes = at(side + 'Toes')
    legs[side] = {
      sign: side === 'left' ? 1 : -1,
      socket: bones[side + 'UpperLeg'].position.clone(),          // from the hips to the hip joint
      thigh: bones[side + 'LowerLeg'].position.clone(),           // from the hip joint to the knee, in the thigh's frame
      shin: bones[side + 'Foot'].position.clone(),
      l1: hip.distanceTo(knee), l2: knee.distanceTo(ankle),
      ankle: ankle.y,                                             // height of the ankle over the sole
      ball: toes.z - ankle.z,                                     // the ball of the foot, ahead of the ankle
    }
  }
  const FOOT = { ankle: (legs.left.ankle + legs.right.ankle) / 2, ball: (legs.left.ball + legs.right.ball) / 2, heel: 0.05, toes: 0.06 }

  // ---------- the floor
  // Flat, with steps (the dais). A print carries its own height. A foot is set down whole on one level: a print
  // that would lie across the edge of a step is moved along its own length, the shorter way, until all of the
  // sole is on the step or off it, and a little more (GAIT.edge), so that the foot does not graze the edge.
  function settle(print) {
    const sin = Math.sin(print.yaw), cos = Math.cos(print.yaw)
    const at = (d) => groundAt(print.x + sin * d, print.z + cos * d)
    const back = -FOOT.heel - GAIT.edge, front = FOOT.ball + FOOT.toes + GAIT.edge
    const behind = at(back)
    if (behind !== at(front)) {
      let lo = back, hi = front
      for (let i = 0; i < 10; i += 1) { const mid = (lo + hi) / 2; if (at(mid) === behind) lo = mid; else hi = mid }
      const forward = hi - back, backward = lo - front
      const d = forward < -backward ? forward : backward
      print.x += sin * d; print.z += cos * d
    }
    // the height of the print is that of the highest floor under the sole. Both ends can be on one level and the
    // middle on a higher one, where the foot lies along the rim of the round dais; her ways cross the rim squarely
    // and keep clear of it otherwise, so this is for a foot that is set down where she was not meant to walk.
    print.y = Math.max(at(back), at((back + front) / 2), at(front), groundAt(print.x, print.z))
    // below a step: forward, away from its wall, as far as the level it stands on goes
    for (let d = 0; d < GAIT.drop && at(back - GAIT.drop + GAIT.edge) > print.y && at(front + 0.02) === print.y; d += 0.02) {
      print.x += sin * 0.02; print.z += cos * 0.02
    }
    return print
  }
  /**
   * The floor under a foot wherever it is: the higher of what is under its heel, under its ankle, under the ball
   * of the foot and under the tip of its toes. `pos` is the ankle. With the heel raised (pitch > 0) the ankle is
   * over the ball of the foot, and the sole reaches less far ahead of it than when the foot is flat: measured as
   * if it were flat, a foot rolling off before a step was taken to be on the step already, and was thrown up.
   */
  const under = (pos, yaw, pitch = 0) => {
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    const c = Math.cos(pitch), s = Math.sin(pitch)
    const at = (d) => groundAt(pos.x + sin * d, pos.z + cos * d)
    const ball = FOOT.ball * c - FOOT.ankle * s
    return Math.max(at(-FOOT.heel * c - FOOT.ankle * s), at(0), at(ball), at(ball + FOOT.toes * (pitch > 0 ? 1 : c)))
  }
  // ---------- where she is, and where she is going
  const root = { x: 0, z: 0, yaw: 0, v: 0 }
  let clock = 0
  let move = null                 // the plan of the walk in progress: samples of the body over time
  let reached = null              // where her body has come to rest, until her feet have come together there
  const listeners = new Set()
  const emit = (type, detail) => { for (const fn of listeners) fn(type, detail) }

  /** The body's place and heading at a time, from the plan (or where she stands when there is none). */
  const sample = { x: 0, z: 0, yaw: 0, v: 0 }
  function bodyAt(t, out = sample) {
    if (!move) { out.x = root.x; out.z = root.z; out.yaw = root.yaw; out.v = 0; return out }
    const f = clamp((t - move.t0) / move.dt, 0, move.samples.length - 1)
    const i = Math.min(Math.floor(f), move.samples.length - 2), k = f - i
    const a = move.samples[i], b = move.samples[i + 1]
    out.x = a.x + (b.x - a.x) * k; out.z = a.z + (b.z - a.z) * k
    out.yaw = a.yaw + wrap(b.yaw - a.yaw) * k
    out.v = a.v + (b.v - a.v) * k
    return out
  }

  /** The print a foot would stand on for a body at this place: beside her, pointing a little outward. */
  function idealPrint(side, body, out) {
    const k = clamp(body.v / GAIT.speed, 0, 1)
    const w = (GAIT.width[0] + (GAIT.width[1] - GAIT.width[0]) * k) * legs[side].sign
    const cos = Math.cos(body.yaw), sin = Math.sin(body.yaw)
    out.x = body.x + cos * w; out.z = body.z - sin * w
    out.yaw = body.yaw + (GAIT.toe[0] + (GAIT.toe[1] - GAIT.toe[0]) * k) * legs[side].sign
    return settle(out)
  }
  const stepTime = (v) => Math.min(GAIT.period, (GAIT.step * (GAIT.slow + (1 - GAIT.slow) * clamp(v / GAIT.speed, 0, 1))) / Math.max(v, 1e-3))

  // ---------- the feet
  const rest0 = rest.hips
  const feet = {}
  for (const side of ['left', 'right']) {
    feet[side] = {
      side,
      print: { x: 0, y: 0, z: 0, yaw: 0 },
      swing: null,                 // { from: pose, to: print, t0, t1, clear }
      landed: -10,                 // when it last came down
      pitch: 0,                    // toes down (+) or up (-), radians
      pose: { pos: new THREE.Vector3(), yaw: 0, pitch: 0, toes: 0 },
      load: 0.5,
    }
  }
  let lastStepped = 'right'

  /** Where the ankle is for a foot on a print, pitched about the ball of the foot (toes down) or the heel (toes up). */
  function onPrint(print, pitch, out) {
    const cos = Math.cos(pitch), sin = Math.sin(pitch)
    let y, z
    if (pitch >= 0) { y = FOOT.ankle * cos + FOOT.ball * sin; z = FOOT.ankle * sin - FOOT.ball * cos + FOOT.ball }
    else { y = FOOT.ankle * cos - FOOT.heel * sin; z = FOOT.ankle * sin + FOOT.heel * cos - FOOT.heel }
    out.set(print.x + Math.sin(print.yaw) * z, print.y + y, print.z + Math.cos(print.yaw) * z)
    return out
  }
  /** The lowest the ankle may be at a pitch without the sole going into the floor. */
  function ankleFloor(pitch, toes) {
    const cos = Math.cos(pitch)
    if (pitch >= 0) return FOOT.ankle * cos + FOOT.ball * Math.sin(pitch) + FOOT.toes * Math.max(0, Math.sin(pitch - toes))
    return FOOT.ankle * cos + FOOT.heel * Math.sin(-pitch)
  }

  const next = { x: 0, y: 0, z: 0, yaw: 0 }, ahead = { x: 0, z: 0, yaw: 0, v: 0 }, a3 = new THREE.Vector3(), b3 = new THREE.Vector3()
  /** Where a foot lifted now would come down, and how far that is from where it stands. */
  function plan(side, out) {
    const h = stepTime(bodyAt(clock, ahead).v)
    const t1 = clock + h * GAIT.swing
    // it lands where the body will be half a step after it lands: the body then passes over the planted foot
    idealPrint(side, bodyAt(t1 + h * 0.5, ahead), out.to)
    const p = feet[side].print
    out.t1 = t1
    out.h = h
    out.far = Math.hypot(out.to.x - p.x, out.to.z - p.z)
    out.turned = Math.abs(wrap(out.to.yaw - p.yaw))
    return out
  }
  const plans = { left: { to: { ...next } }, right: { to: { ...next } } }

  const landing = { x: 0, z: 0, yaw: 0, v: 0 }
  /**
   * The level she will stand on when a foot lifted now is down: that of her lower foot. Down a step the foot is
   * set well ahead of her and below her, further than the leg reaches from where her hips would be: she then
   * comes down that much more, and does so in the time of the step, not as the foot arrives.
   */
  function levelAfter(side, planned) {
    const foot = feet[side], rest = feet[side === 'left' ? 'right' : 'left']
    let level = Math.min(planned.to.y, rest.print.y)
    if (planned.to.y >= foot.print.y - 0.02) return level
    const b = bodyAt(planned.t1, landing), leg = legs[side]
    const cos = Math.cos(b.yaw), sin = Math.sin(b.yaw), ahead = leg.socket.z + rest0.z
    onPrint(planned.to, 0, b3)
    const d2 = (b.x + cos * leg.socket.x + sin * ahead - b3.x) ** 2 + (b.z - sin * leg.socket.x + cos * ahead - b3.z) ** 2
    const reach = (leg.l1 + leg.l2) * GAIT.reach
    const fits = b3.y + Math.sqrt(Math.max(0.01, reach * reach - d2)) - leg.socket.y
    const stands = level + rest0.y - CARRIAGE.sink
    if (fits < stands) level -= stands - fits + 0.006
    return level
  }

  function lift(side, planned) {
    const foot = feet[side]
    const stride = clamp(planned.far / GAIT.step, 0, 1.2)
    foot.swing = {
      from: { pos: foot.pose.pos.clone(), yaw: foot.pose.yaw, pitch: foot.pitch },
      to: { ...planned.to }, t0: clock, t1: planned.t1,
      // onto a step the foot rises first and then goes forward; off one it goes forward first and then comes down
      base: foot.print.y, rise: planned.to.y - foot.print.y, floor: foot.print.y,
      // the level she stands on goes, in the time of this step, from where it is to that of her lower foot then
      level: [hips.ground, levelAfter(side, planned)],
      clear: Math.max(GAIT.clearMin, GAIT.clear * stride) + (Math.abs(planned.to.y - foot.print.y) > 0.02 ? GAIT.over : 0),
      strike: GAIT.strike * clamp(stride * 1.4 - 0.2, 0, 1),
      stride,
    }
    lastStepped = side
    emit('lift', { side, at: clock, lands: planned.t1, stride })
  }

  function stepFeet(dt) {
    const other = { left: 'right', right: 'left' }
    // ---- start a step: one foot at a time, the other one planted for a moment first
    if (!feet.left.swing && !feet.right.swing) {
      const first = other[lastStepped]
      for (const side of [first, lastStepped]) {
        const p = plan(side, plans[side])
        const due = p.far > 0.03 || p.turned > 6 * DEG
        if (!due) continue
        const stood = clock - feet[other[side]].landed
        // a foot that stepped last goes again only when the other one has nowhere to go
        if (stood >= p.h * (1 - GAIT.swing) || !move) { lift(side, p); break }
        break
      }
    }
    // ---- move the feet
    for (const side of ['left', 'right']) {
      const foot = feet[side], pose = foot.pose
      if (foot.swing) {
        const s = foot.swing
        const u = clamp((clock - s.t0) / (s.t1 - s.t0), 0, 1)
        // the ankle leaves quickly and arrives gently
        const e = u * u * (3 - 2 * u)
        const stepped = Math.abs(s.rise) > 0.02
        const w = stepped && s.rise > 0 ? smooth(0.16, 1, u) : u
        const go = stepped ? w * w * (3 - 2 * w) : e * 0.75 + (1 - (1 - u) * (1 - u)) * 0.25
        const up = !stepped ? e : s.rise > 0 ? smooth(0, 0.5, u) : smooth(0.3, 1, u)
        onPrint(s.to, -s.strike, b3)
        pose.pos.lerpVectors(s.from.pos, b3, go)
        pose.pos.y = s.from.pos.y + (b3.y - s.from.pos.y) * up + s.clear * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.82)), 1.25)
        pose.yaw = s.from.yaw + wrap(s.to.yaw - s.from.yaw) * e
        pose.pitch = s.from.pitch + (-s.strike - s.from.pitch) * smooth(0.08, 0.86, u)
        pose.toes = Math.max(0, s.from.pitch) * (1 - smooth(0, 0.3, u))
        // never into the floor, whichever level is under it now; past the edge of a step the floor falls away
        // from under it no faster than a foot comes down
        s.floor = Math.max(under(pose.pos, pose.yaw, pose.pitch), s.floor - 1.3 * dt)
        pose.pos.y = Math.max(pose.pos.y, s.floor + ankleFloor(pose.pitch, pose.toes) + 0.003)
        foot.load = 0
        if (u >= 1) {
          foot.print = s.to
          foot.pitch = -s.strike
          foot.landed = clock
          foot.swing = null
          emit('step', { side, at: clock, x: s.to.x, z: s.to.z, stride: s.stride })
        }
      }
      if (!foot.swing) {
        // planted: the toes come down after the heel, and the heel rises once the hip has passed well ahead
        const since = clock - foot.landed
        const flat = since >= GAIT.rollOn
        if (foot.pitch < 0) foot.pitch = flat ? 0 : Math.min(0, foot.pitch + dt * GAIT.strike / GAIT.rollOn)
        const hip = hipJoint(side, a3)
        const past = (hip.x - foot.print.x) * Math.sin(foot.print.yaw) + (hip.z - foot.print.z) * Math.cos(foot.print.yaw)
        // (the leg that does not carry her as she stands at ease has its heel a little off the floor)
        const eased = POISE.stand.heel * Math.max(0, -poise.stand.x * legs[side].sign)
        const want = flat ? Math.max(eased, GAIT.heel.lift * smooth(GAIT.heel.from, GAIT.heel.to, past)) : foot.pitch
        if (flat) foot.pitch += (want - foot.pitch) * ease(dt, 22)
        onPrint(foot.print, foot.pitch, pose.pos)
        pose.yaw = foot.print.yaw
        pose.pitch = foot.pitch
        pose.toes = Math.max(0, foot.pitch)
        const carry = smooth(0, 0.16, since) * (1 - smooth(4 * DEG, GAIT.heel.lift, Math.max(0, foot.pitch)))
        foot.load += (carry - foot.load) * ease(dt, 30)
      }
    }
  }

  // ---------- the hips, in the room
  const hips = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), side: 0, drop: 0, twist: 0, list: 0, lean: 0, ground: 0, ready: false }
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion(), e3 = new THREE.Euler()
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1)
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), v5 = new THREE.Vector3()
  function hipJoint(side, out) {
    return out.copy(legs[side].socket).applyQuaternion(hips.quat).add(hips.pos)
  }

  // idle life: slow shifts of weight and breath, each from a few sines that never line up
  const drift = (t, a, b, c) => Math.sin(t * a) * 0.5 + Math.sin(t * b + 1.7) * 0.3 + Math.sin(t * c + 4.1) * 0.2
  const idle = { weight: 1, t: Math.random() * 100 }
  // how she holds herself: what is asked for, and where each has got to (see POISE)
  const want = { stand: 0, lean: 0, tilt: 0, lift: 0, hands: 0, reach: 0 }
  const poise = {}
  for (const key of Object.keys(want)) poise[key] = { x: 0, v: 0 }

  function placeHips(dt) {
    const L = feet.left, R = feet.right
    const cos = Math.cos(root.yaw), sin = Math.sin(root.yaw)
    // the feet in her own frame: x to her left, z ahead
    const local = (p, out) => { const dx = p.x - root.x, dz = p.z - root.z; out.x = dx * cos - dz * sin; out.z = dx * sin + dz * cos; return out }
    const fl = local(L.pose.pos, v1), fr = local(R.pose.pos, v2)
    const sum = Math.max(1e-3, L.load + R.load)
    const still = 1 - clamp(root.v / 0.25, 0, 1)
    idle.weight += ((move ? 0 : 1) - idle.weight) * ease(dt, 1.4)
    idle.t += dt
    // how she holds herself comes and goes; on her way she lets it go (her hands stay joined through a turn on
    // the spot)
    for (const key of Object.keys(want)) {
      const kept = !move || (move.total < 0.3 && (key === 'hands' || key === 'tilt'))
      follow(poise[key], kept ? want[key] : 0, dt, POISE.time[key] * (kept ? 1 : 0.45))
    }
    const stand = poise.stand.x, bow = poise.lean.x
    // toward the foot that carries her; at rest she also shifts her weight now and then
    const rest = idle.weight * still
    const lean = drift(idle.t, 0.19, 0.31, 0.47) * 0.016 * rest
    const side = (fl.x * L.load + fr.x * R.load) / sum * CARRIAGE.sway + lean + stand * POISE.stand.side
    const twist = -CARRIAGE.twist * (fl.z - fr.z) + drift(idle.t, 0.13, 0.23, 0.41) * 1.2 * DEG * rest + stand * POISE.stand.twist
    const list = CARRIAGE.list * (L.load - R.load) / sum + lean * 1.6 + stand * POISE.stand.list
    const pitch = CARRIAGE.lean * clamp(root.v / GAIT.speed, 0, 1)
    const k = hips.ready ? ease(dt, 9) : 1
    hips.side += (side - hips.side) * k
    hips.twist += (twist - hips.twist) * k
    hips.list += (list - hips.list) * (hips.ready ? ease(dt, 7) : 1)
    hips.lean += (pitch - hips.lean) * k
    hips.quat.setFromEuler(e3.set(hips.lean + bow * POISE.lean.hips, root.yaw + hips.twist, hips.list, 'YXZ'))
    // The floor she stands on is that of her lower foot. While a foot is in the air, that level goes from what it
    // was to what it will be when the foot is down: over a step she comes down as the foot reaches down, and goes
    // up as the leg on the step straightens, in the time of a step and not at its edge.
    const s = L.swing ?? R.swing
    let level = Math.min(L.print.y, R.print.y)
    if (s) { const u = clamp((clock - s.t0) / (s.t1 - s.t0), 0, 1); level = s.level[0] + (s.level[1] - s.level[0]) * u * u * (3 - 2 * u) }
    hips.ground = hips.ready ? hips.ground + (level - hips.ground) * ease(dt, s ? 18 : 5) : level
    const ground = hips.ground
    // leaning forward, her hips go back under her
    const fore = rest0.z - Math.sin(bow) * POISE.lean.back
    hips.pos.set(root.x + cos * hips.side + sin * fore, 0, root.z - sin * hips.side + cos * fore)
    // as high as she stands, less what the legs need: neither may be stretched past its reach
    let y = ground + rest0.y - CARRIAGE.sink - Math.abs(lean) * 0.25 - Math.abs(stand) * POISE.stand.drop
    for (const foot of [L, R]) {
      const leg = legs[foot.side]
      const socket = v3.copy(leg.socket).applyQuaternion(hips.quat)
      const dx = hips.pos.x + socket.x - foot.pose.pos.x, dz = hips.pos.z + socket.z - foot.pose.pos.z
      const reach = (leg.l1 + leg.l2) * GAIT.reach
      const up = Math.sqrt(Math.max(0.01, reach * reach - dx * dx - dz * dz))
      y = softMin(y, foot.pose.pos.y + up - socket.y, 0.012)
    }
    hips.drop = hips.ready ? hips.drop + (y - hips.drop) * ease(dt, 26) : y
    hips.pos.y = Math.min(hips.drop, y + 0.004)
    hips.ready = true
  }
  const softMin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h) }

  // ---------- bones
  const inv = new THREE.Quaternion(), yawInv = new THREE.Quaternion()
  const basis = new THREE.Matrix4()
  /** The turn that lays a limb along `dir` with its front toward `pole`: the limb's own -Y is its length, +Z its front. */
  function limb(dir, pole, out) {
    const y = v3.copy(dir).normalize().negate()
    const z = v4.copy(pole).addScaledVector(y, -pole.dot(y)).normalize()
    const x = v5.crossVectors(y, z)
    return out.setFromRotationMatrix(basis.makeBasis(x, y, z))
  }
  for (const side of ['left', 'right']) {
    const leg = legs[side]
    leg.thighRest = limb(leg.thigh, Z, new THREE.Quaternion()).invert()
    leg.shinRest = limb(leg.shin, Z, new THREE.Quaternion()).invert()
  }
  const hipW = new THREE.Vector3(), knee = new THREE.Vector3(), pole = new THREE.Vector3(), dir = new THREE.Vector3()
  const qThigh = new THREE.Quaternion(), qShin = new THREE.Quaternion(), qFoot = new THREE.Quaternion(), qHips = new THREE.Quaternion()

  function solveLeg(side) {
    const leg = legs[side], foot = feet[side], pose = foot.pose
    hipJoint(side, hipW)
    dir.subVectors(pose.pos, hipW)
    const d = clamp(dir.length(), 0.25, (leg.l1 + leg.l2) * 0.9995)
    dir.normalize()
    // the knee points where the foot points, drawn a little toward where the hips face
    pole.set(Math.sin(pose.yaw), 0, Math.cos(pose.yaw)).multiplyScalar(0.65)
    pole.x += Math.sin(root.yaw + hips.twist) * 0.35; pole.z += Math.cos(root.yaw + hips.twist) * 0.35
    const along = (leg.l1 * leg.l1 - leg.l2 * leg.l2 + d * d) / (2 * d)
    const out = Math.sqrt(Math.max(0, leg.l1 * leg.l1 - along * along))
    v1.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize()
    knee.copy(hipW).addScaledVector(dir, along).addScaledVector(v1, out)
    const ankle = v2.copy(hipW).addScaledVector(dir, d)
    limb(v1.subVectors(knee, hipW), pole, qThigh).multiply(leg.thighRest)
    limb(v1.subVectors(ankle, knee), pole, qShin).multiply(leg.shinRest)
    qFoot.setFromEuler(e3.set(pose.pitch, pose.yaw, 0, 'YXZ'))
    bones[side + 'UpperLeg'].quaternion.copy(inv.copy(qHips).invert()).multiply(qThigh)
    bones[side + 'LowerLeg'].quaternion.copy(inv.copy(qThigh).invert()).multiply(qShin)
    bones[side + 'Foot'].quaternion.copy(inv.copy(qShin).invert()).multiply(qFoot)
    bones[side + 'Toes']?.quaternion.setFromAxisAngle(X, -pose.toes)
  }

  const arm = { left: 0, right: 0 }
  const breath = { t: Math.random() * 10 }
  const gaze = { yaw: 0, pitch: 0, wantYaw: 0, wantPitch: 0 }
  function pose(dt) {
    // everything below is in her own frame: the figure carries her place and heading
    yawInv.setFromAxisAngle(Y, -root.yaw)
    figure.position.set(root.x, 0, root.z)
    figure.rotation.set(0, root.yaw, 0)
    v1.copy(hips.pos).sub(figure.position).applyQuaternion(yawInv)
    bones.hips.position.copy(v1)
    qHips.copy(hips.quat)
    bones.hips.quaternion.copy(yawInv).multiply(qHips)
    // the legs are solved in the room's frame, where the prints are
    solveLeg('left'); solveLeg('right')

    // ---- the trunk: the chest turns against the hips and stays upright over them; breath lifts it a little
    breath.t += dt
    const air = Math.sin(breath.t * (Math.PI * 2 / 4.6))            // one breath in about four and a half seconds
    const sway = idle.weight * drift(idle.t, 0.11, 0.29, 0.37)
    const bow = poise.lean.x, open = poise.lift.x * POISE.lift.chest
    bones.spine.quaternion.setFromEuler(e3.set(-hips.lean * 0.2 - air * 0.35 * DEG + bow * POISE.lean.spine - open * 0.2, -hips.twist * 0.55, -hips.list * 0.5 + sway * 0.5 * DEG, 'YXZ'))
    bones.chest.quaternion.setFromEuler(e3.set(hips.lean * 0.5 - air * 0.5 * DEG + bow * POISE.lean.chest - open * 0.45, -hips.twist * 0.6, -hips.list * 0.35, 'YXZ'))
    bones.upperChest?.quaternion.setFromEuler(e3.set(-air * 0.45 * DEG - open * 0.35, -hips.twist * 0.35, -hips.list * 0.15, 'YXZ'))
    // the head stays level and looks where she is going
    gaze.yaw += (gaze.wantYaw - gaze.yaw) * ease(dt, 3.2)
    gaze.pitch += (gaze.wantPitch - gaze.pitch) * ease(dt, 3.2)
    // (leaning forward or breathing in deeply, the head keeps most of its own level: it looks at what it looked at)
    const nod = air * 0.3 * DEG + idle.weight * drift(idle.t, 0.17, 0.26, 0.43) * 1.2 * DEG - bow * POISE.lean.head + open * 0.8
    const tilt = -poise.tilt.x
    bones.neck.quaternion.setFromEuler(e3.set(-hips.lean * 0.2 + gaze.pitch * 0.4 + nod * 0.5, hips.twist * 0.25 + gaze.yaw * 0.4, tilt * 0.4, 'YXZ'))
    bones.head.quaternion.setFromEuler(e3.set(-hips.lean * 0.1 + gaze.pitch * 0.6 + nod * 0.5, hips.twist * 0.25 + gaze.yaw * 0.6, tilt * 0.6, 'YXZ'))

    // ---- the arms: hanging, swinging against the legs
    const cos = Math.cos(root.yaw), sin = Math.sin(root.yaw)
    const fz = (p) => (p.x - root.x) * sin + (p.z - root.z) * cos
    const stride = fz(feet.left.pose.pos) - fz(feet.right.pose.pos)       // + when the left foot leads
    for (const side of ['left', 'right']) {
      const s = legs[side].sign
      const want = CARRIAGE.arm * stride * s                              // the left arm goes back when the left foot leads
      arm[side] += (want - arm[side]) * ease(dt, 8)
      const swing = arm[side]                                             // + back, - forward
      const lift = air * 0.25 * DEG + poise.lift.x * POISE.lift.shoulder
      bones[side + 'Shoulder']?.quaternion.setFromEuler(e3.set(0, 0, -s * (REST.shoulder - lift), 'XYZ'))
      // down from the T-pose, then swung about the line through the shoulders, then turned in
      qa.setFromAxisAngle(Z, -s * (REST.down - REST.shoulder))
      // (as she leans forward they go on hanging straight down)
      qb.setFromAxisAngle(X, swing * 0.9 - REST.fore - bow)
      qc.setFromAxisAngle(Y, -s * REST.in)
      bones[side + 'UpperArm'].quaternion.copy(qb).multiply(qc).multiply(qa)
      const bend = REST.elbow + Math.max(0, -swing) * CARRIAGE.elbow + Math.max(0, swing) * 0.12
      bones[side + 'LowerArm'].quaternion.setFromAxisAngle(Y, -s * bend)
      bones[side + 'Hand'].quaternion.setFromAxisAngle(Z, -s * REST.wrist)
      if (poise.hands.x > 0.002) joinHand(side, smooth(0, 1, poise.hands.x))
    }
  }

  // ---- the hands joined before her: each arm is solved from the shoulder to where its wrist is to be
  const reaches = {}
  for (const side of ['left', 'right']) {
    const chain = []
    for (let node = bones[side + 'UpperArm'].parent; node && node !== bones.hips.parent; node = node.parent) chain.unshift(node)
    reaches[side] = { chain, l1: bones[side + 'LowerArm'].position.length(), l2: bones[side + 'Hand'].position.length() }
  }
  const qTrunk = new THREE.Quaternion(), qUpper = new THREE.Quaternion(), qLower = new THREE.Quaternion(), qHand = new THREE.Quaternion()
  const shoulder = new THREE.Vector3(), wrist = new THREE.Vector3(), elbow = new THREE.Vector3()
  const w1 = new THREE.Vector3(), w2 = new THREE.Vector3(), w3 = new THREE.Vector3(), w4 = new THREE.Vector3()
  const mixed = (a, b, k, s, out) => out.set((a[0] + (b[0] - a[0]) * k) * s, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k)
  function joinHand(side, weight) {
    const s = legs[side].sign, arm = reaches[side], k = smooth(0, 1, poise.reach.x)
    // where the shoulder joint is, in the frame the hips are set in, and how the bone above it is turned
    qTrunk.identity(); shoulder.set(0, 0, 0)
    for (const node of arm.chain) { shoulder.add(w1.copy(node.position).applyQuaternion(qTrunk)); qTrunk.multiply(node.quaternion) }
    shoulder.add(w1.copy(bones[side + 'UpperArm'].position).applyQuaternion(qTrunk))
    // where the wrist is to be: before her hips, and with them wherever they lean
    const frame = bones.hips.quaternion
    mixed(HANDS.front.wrist, HANDS.reach.wrist, k, s, wrist)
    if (s > 0) wrist.z += HANDS.over * (1 - k)
    wrist.applyQuaternion(frame).add(bones.hips.position)
    // the elbow: beside the line from shoulder to wrist, turned out
    // (an arm without length, or a wrist asked for where the shoulder is, has no answer: the arm stays as it hangs)
    const to = w1.subVectors(wrist, shoulder), length = to.length()
    if (length < 1e-4 || arm.l1 < 1e-4 || arm.l2 < 1e-4) return
    const far = clamp(length, Math.abs(arm.l1 - arm.l2) + 0.01, (arm.l1 + arm.l2) * 0.995)
    to.normalize()
    const along = (arm.l1 * arm.l1 - arm.l2 * arm.l2 + far * far) / (2 * far), out = Math.sqrt(Math.max(0, arm.l1 * arm.l1 - along * along))
    const turned = mixed(HANDS.front.elbow, HANDS.reach.elbow, k, s, w2).applyQuaternion(frame)
    turned.addScaledVector(to, -turned.dot(to))
    if (turned.lengthSq() < 1e-8) return
    turned.normalize()
    elbow.copy(shoulder).addScaledVector(to, along).addScaledVector(turned, out)
    wrist.copy(shoulder).addScaledVector(to, far)
    // the upper arm lies from shoulder to elbow, with the side the elbow bends to (its own +Z) toward the wrist
    const upper = w3.subVectors(elbow, shoulder).normalize(), fore = w4.subVectors(wrist, elbow).normalize()
    const bend = Math.acos(clamp(upper.dot(fore), -1, 1))
    const z = v1.copy(fore).addScaledVector(upper, -fore.dot(upper))
    if (z.lengthSq() < 1e-8) z.copy(turned).negate().addScaledVector(upper, turned.dot(upper))
    z.normalize()
    const x = v2.copy(upper).multiplyScalar(s)
    qUpper.setFromRotationMatrix(basis.makeBasis(x, v3.crossVectors(z, x), z))
    qLower.setFromAxisAngle(Y, -s * bend)
    // the hand: its length along the fingers, its back the way it is to face
    const fingers = mixed(HANDS.front.fingers, HANDS.reach.fingers, k, s, v1).applyQuaternion(frame).normalize()
    const back = mixed(HANDS.front.back, HANDS.reach.back, k, 1, v2).applyQuaternion(frame)
    back.addScaledVector(fingers, -back.dot(fingers)).normalize()
    fingers.multiplyScalar(s)
    qHand.setFromRotationMatrix(basis.makeBasis(fingers, back, v3.crossVectors(fingers, back)))
    // each as a turn from the bone above it, and as much of it as her hands are joined by now
    qc.copy(qUpper).multiply(qLower)                       // the forearm, in the frame the hips are set in
    bones[side + 'UpperArm'].quaternion.slerp(qa.copy(qTrunk).invert().multiply(qUpper), weight)
    bones[side + 'LowerArm'].quaternion.slerp(qLower, weight)
    bones[side + 'Hand'].quaternion.slerp(qa.copy(qc).invert().multiply(qHand), weight)
  }

  // the hands are set once: fingers a little closed, as a hand at rest is
  for (const side of ['left', 'right']) {
    const s = side === 'left' ? 1 : -1
    FINGERS.forEach((finger, i) => {
      for (const joint of JOINTS) bone(side + finger + joint)?.quaternion.setFromAxisAngle(Z, -s * REST.curl * (1 + i * 0.12) * (joint === 'Proximal' ? 0.8 : 1))
    })
    bone(side + 'ThumbMetacarpal')?.quaternion.setFromAxisAngle(Y, s * REST.thumb)
    bone(side + 'ThumbProximal')?.quaternion.setFromAxisAngle(Y, s * REST.thumb * 0.6)
  }

  // ---------- planning a walk
  /**
   * Lays out the body's course over time: along the points, then turning to `face` if given.
   * The course is worked out ahead so that the feet can be put where the body is going to be.
   */
  function course(points, face) {
    const dt = 1 / 60
    // the corners of the route are rounded (each corner cut twice), then it is measured out
    let line = [{ x: root.x, z: root.z }, ...points]
    for (let pass = 0; pass < 3 && line.length > 2; pass += 1) {
      const cut = [line[0]]
      for (let i = 0; i < line.length - 1; i += 1) {
        const a = line[i], b = line[i + 1]
        if (i > 0) cut.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 })
        if (i < line.length - 2) cut.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 })
      }
      cut.push(line[line.length - 1])
      line = cut
    }
    const lens = [0]
    for (let i = 1; i < line.length; i += 1) lens.push(lens[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z))
    const total = lens[lens.length - 1]
    const along = (s, out) => {
      s = clamp(s, 0, total)
      let i = 1
      while (i < lens.length - 1 && lens[i] < s) i += 1
      const k = lens[i] > lens[i - 1] ? (s - lens[i - 1]) / (lens[i] - lens[i - 1]) : 0
      out.x = line[i - 1].x + (line[i].x - line[i - 1].x) * k; out.z = line[i - 1].z + (line[i].z - line[i - 1].z) * k
      return out
    }
    const p = { x: 0, z: 0 }, q = { x: 0, z: 0 }
    const heading = (s) => { along(Math.max(0, s - 0.1), p); along(Math.min(total, s + 0.35), q); return Math.atan2(q.x - p.x, q.z - p.z) }
    const samples = []
    // sent somewhere else on her way, she goes on from the speed she has
    let s = 0, v = move ? root.v : 0, yaw = root.yaw, spin = 0, t = 0
    const walking = total > 0.05
    // a short way is taken slowly: there is no room to get up to speed
    const top = GAIT.speed * clamp(0.45 + total / 2.2, 0.45, 1)
    // the first sample is where she is now: the plan is read from the moment it is made
    samples.push({ x: root.x, z: root.z, yaw, v })
    for (let guard = 0; guard < 60 * 240; guard += 1) {
      const going = walking && s < total - 0.004
      const want = going ? heading(s) : (face ?? yaw)
      const off = wrap(want - yaw)
      // she turns toward the way first, and sets off as she comes round to it
      const aligned = going ? 1 - smooth(10 * DEG, 38 * DEG, Math.abs(off)) : 0
      const limit = (v > 0.2 ? GAIT.turn : GAIT.turnStill)
      const spinWant = clamp(off * 3.6, -limit, limit)
      spin += clamp(spinWant - spin, -7 * dt, 7 * dt)
      yaw += spin * dt
      const room = Math.max(0, total - s)
      // she takes a step of the floor (the dais) at an easier pace
      const stairs = walking && groundAt(along(s + 0.45, q).x, q.z) !== groundAt(along(s - 0.3, q).x, q.z) ? GAIT.stairs : 1
      const vWant = going ? Math.min(top * aligned * stairs, Math.sqrt(2 * GAIT.brake * room) * 0.92 + 0.03) : 0
      v += clamp(vWant - v, -GAIT.brake * 1.6 * dt, GAIT.accel * dt)
      if (!going) v = Math.max(0, v - 3 * dt)
      s = Math.min(total, s + v * dt)
      if (walking) along(s, p); else { p.x = root.x; p.z = root.z }
      samples.push({ x: p.x, z: p.z, yaw, v })
      t += dt
      if (!going && v < 1e-3 && Math.abs(off) < 0.4 * DEG && Math.abs(spin) < 0.02) break
    }
    const end = samples[samples.length - 1]
    // a tail of stillness, so that looking ahead of the end finds her standing
    samples.push({ ...end, v: 0 }, { ...end, v: 0 })
    // which way she turns as she sets off
    const early = samples[Math.min(samples.length - 1, 36)]
    return { t0: clock, dt, samples, end: clock + t, total, turn: wrap(early.yaw - root.yaw) }
  }

  const body = {
    GAIT, CARRIAGE, REST, POISE, HANDS, FOOT, legs,
    ankle: FOOT.ankle,
    groundAt,
    /** Stands her at a place at once, facing `yaw` (0 faces +z, toward the lobby's camera). */
    standAt(x, z, yaw = 0) {
      move = null; reached = null
      root.x = x; root.z = z; root.yaw = yaw; root.v = 0
      for (const side of ['left', 'right']) {
        const foot = feet[side]
        idealPrint(side, root, foot.print)
        foot.swing = null; foot.pitch = 0; foot.load = 0.5; foot.landed = clock - 10
        onPrint(foot.print, 0, foot.pose.pos); foot.pose.yaw = foot.print.yaw; foot.pose.pitch = 0; foot.pose.toes = 0
      }
      hips.ready = false
      for (const key of Object.keys(want)) { want[key] = 0; poise[key].x = poise[key].v = 0 }
      gaze.yaw = gaze.wantYaw = 0
      body.update(0)
      vrm.springBoneManager?.reset()
    },
    /**
     * Walks through the points (room coordinates) and, if given, ends facing `face`. Returns the seconds until her
     * body is there. Her feet come together a moment after that: 'arrive' is told then, as `moving` turns false.
     */
    walk(points, { face } = {}) {
      move = course(points, face)
      reached = null
      // she leads with the foot on the side she is turning to; on a straight start, with the one that did not step last
      if (Math.abs(move.turn) > 12 * DEG) lastStepped = move.turn > 0 ? 'right' : 'left'
      emit('walk', { seconds: move.end - clock, metres: move.total })
      return move.end - clock
    },
    /** Turns on the spot to face `yaw`. */
    turn(yaw) { return body.walk([], { face: yaw }) },
    /** Whether she is on her way somewhere (walking, turning, or bringing her feet together). */
    get moving() { return !!move || !!feet.left.swing || !!feet.right.swing },
    /** Listens to what her feet do: 'lift' and 'step' (a foot came down), and 'walk' / 'arrive'. */
    on(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    foot(side, out) { return out.copy(feet[side].pose.pos) },
    hips(out) { return out.copy(hips.pos) },
    get root() { return root },
    get clock() { return clock },
    /** Where the head turns, relative to the way she faces (radians): yaw to her left, pitch down. */
    /** Where her head is turned now, from straight ahead of her body: { yaw, pitch } in radians. */
    get gaze() { return gaze },
    look(yaw, pitch = 0) { gaze.wantYaw = clamp(yaw, -1.1, 1.1); gaze.wantPitch = clamp(pitch, -0.5, 0.6) },
    /** Asks for a way of holding herself (see POISE): any of stand, lean, tilt, lift, hands, reach. */
    hold(values) {
      for (const [key, value] of Object.entries(values)) if (key in want) want[key] = clamp(value, key === 'stand' || key === 'tilt' ? -1 : 0, 1)
    },
    /** How she holds herself now: each of POISE's, as far as it has come about. */
    get poise() { const now = {}; for (const key of Object.keys(want)) now[key] = poise[key].x; return now },
    update(dt) {
      clock += dt
      if (move) {
        bodyAt(clock, root)
        if (clock >= move.end) {
          const end = move.samples[move.samples.length - 1]
          root.x = end.x; root.z = end.z; root.yaw = end.yaw; root.v = 0
          move = null
          reached = { x: root.x, z: root.z, yaw: root.yaw }
        }
      }
      // the hips are placed from the feet of the frame before; the feet then take their step with the hips in place
      if (!hips.ready) placeHips(0)
      stepFeet(dt)
      placeHips(dt)
      pose(dt)
      // she has arrived when her last foot is down, not when her body stops: whoever sends her on at 'arrive'
      // finds her standing
      if (reached && !feet.left.swing && !feet.right.swing) { const at = reached; reached = null; emit('arrive', at) }
    },
    debug: { feet, hips, bones, get move() { return move }, bodyAt },
  }
  body.standAt(0, 0, 0)
  return body
}
