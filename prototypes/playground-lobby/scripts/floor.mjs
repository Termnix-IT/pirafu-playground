// Measures the room from above, as it is drawn: how high whatever stands at each spot of the floor reaches, up to
// the height of the resident's head. The furniture's meshes are joined by material, so their boxes say nothing
// of where a table ends; this looks at the triangles themselves, by drawing them from above with their height as
// the colour. Used to check where she walks (check.mjs) and to draw the plan of her paths
// (prototypes/playground-character/tools/plan.mjs).
// The second half compares what was measured with what she knows of the room (src/space/places.js), and lets her
// stroll through it at many times her pace.
import { DAIS, RANGE, SOLIDS, PLACES, SIGHTS, groundAt, distanceTo, clearanceAt as shapeClearance, offLine } from '../src/space/places.js'
import { ACTS } from '../src/space/roam.js'

/** The part of the room that is measured (room coordinates, metres) and the size of one cell. */
export const AREA = { x0: -9.5, x1: 9.5, z0: -17.5, z1: 9.5, cell: 0.025, top: 1.75 }

/**
 * @param {import('playwright').Page} page the lobby, with its debug handle (`__lobby`) and the room drawn
 * @returns {Promise<{ cols: number, rows: number, heights: Float32Array }>} the height at each cell in metres, row by
 *   row from z0, each row from x0; -1 where there is nothing at all (outside the room)
 */
export async function measureFloor(page) {
  const got = await page.evaluate((A) => {
    const d = window.__lobby.debug, T = d.THREE
    const cols = Math.round((A.x1 - A.x0) / A.cell), rows = Math.round((A.z1 - A.z0) / A.cell)
    const camera = new T.OrthographicCamera(A.x0, A.x1, -A.z0, -A.z1, 0, A.top + 1)
    camera.position.set(0, A.top, 0)
    camera.up.set(0, 0, -1)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld(true)
    // height into the colour: red and green hold it in 1/65535ths of the span, blue says that something is there
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { uTop: { value: A.top } },
      vertexShader: 'varying float vY;void main(){vec4 w=modelMatrix*vec4(position,1.);vY=w.y;gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: 'uniform float uTop;varying float vY;void main(){float h=clamp((vY+.5)/(uTop+.5),0.,1.)*65535.;gl_FragColor=vec4(floor(h/256.)/255.,mod(h,256.)/255.,1.,1.);}',
    })
    const target = new T.WebGLRenderTarget(cols, rows, { depthBuffer: true })
    const hidden = []
    d.scene.traverse((o) => {
      // she herself is not part of the room, and neither is anything drawn without a shape of its own
      if (o.visible && (o.name === 'Character' || o.isSkinnedMesh || o.isPoints || o.isSprite || o.isLine)) { hidden.push(o); o.visible = false }
    })
    const keep = { override: d.scene.overrideMaterial, background: d.scene.background, target: d.renderer.getRenderTarget(), clear: d.renderer.getClearColor(new T.Color()), alpha: d.renderer.getClearAlpha() }
    d.scene.overrideMaterial = material
    d.scene.background = null
    d.renderer.setRenderTarget(target)
    d.renderer.setClearColor(0x000000, 0)
    d.renderer.clear()
    d.renderer.render(d.scene, camera)
    const pixels = new Uint8Array(cols * rows * 4)
    d.renderer.readRenderTargetPixels(target, 0, 0, cols, rows, pixels)
    d.scene.overrideMaterial = keep.override
    d.scene.background = keep.background
    d.renderer.setRenderTarget(keep.target)
    d.renderer.setClearColor(keep.clear, keep.alpha)
    for (const o of hidden) o.visible = true
    target.dispose(); material.dispose()
    // two bytes a cell; 65535 where nothing was drawn
    const out = new Uint8Array(cols * rows * 2)
    for (let i = 0; i < cols * rows; i += 1) {
      const there = pixels[i * 4 + 2] > 127
      out[i * 2] = there ? pixels[i * 4] : 255
      out[i * 2 + 1] = there ? pixels[i * 4 + 1] : 255
    }
    let text = ''
    for (let i = 0; i < out.length; i += 0x8000) text += String.fromCharCode(...out.subarray(i, i + 0x8000))
    return { cols, rows, data: btoa(text) }
  }, AREA)
  const bytes = Buffer.from(got.data, 'base64')
  const heights = new Float32Array(got.cols * got.rows)
  for (let i = 0; i < heights.length; i += 1) {
    const v = bytes[i * 2] * 256 + bytes[i * 2 + 1]
    heights[i] = v === 65535 ? -1 : v / 65535 * (AREA.top + 0.5) - 0.5
  }
  // the picture is read from its bottom row up: the camera's up is -z, so the first row read is the nearest (z1)
  const flipped = new Float32Array(heights.length)
  for (let r = 0; r < got.rows; r += 1) flipped.set(heights.subarray((got.rows - 1 - r) * got.cols, (got.rows - r) * got.cols), r * got.cols)
  return { cols: got.cols, rows: got.rows, heights: flipped }
}

/** The height at a place of the room, from a measured floor. */
export function heightAt(floor, x, z) {
  const c = Math.floor((x - AREA.x0) / AREA.cell), r = Math.floor((z - AREA.z0) / AREA.cell)
  if (c < 0 || r < 0 || c >= floor.cols || r >= floor.rows) return -1
  return floor.heights[r * floor.cols + c]
}

/**
 * How far from the place the nearest thing stands that she cannot walk over, up to `reach` metres: where what was
 * measured differs by more than `step` from the height the floor is known to have there (`ground(x, z)`, with
 * its steps), or the floor ends. `edge(x, z)` says where a step of the floor has its edge: the picture is in
 * cells, and a cell on an edge belongs to both heights.
 */
export function clearanceAt(floor, x, z, ground, { reach = 0.6, step = 0.05, edge = null } = {}) {
  let nearest = reach
  const n = Math.ceil(reach / AREA.cell)
  for (let dz = -n; dz <= n; dz += 1) {
    for (let dx = -n; dx <= n; dx += 1) {
      const distance = Math.hypot(dx, dz) * AREA.cell
      if (distance >= nearest) continue
      const px = x + dx * AREA.cell, pz = z + dz * AREA.cell
      const h = heightAt(floor, px, pz)
      if (h < -0.4 || (Math.abs(h - ground(px, pz)) > step && !edge?.(px, pz))) nearest = distance
    }
  }
  return nearest
}

/**
 * What the lobby shows that she must not stand in front of: the lobby's camera, and the screens and signposts of
 * the terminals, each as the points of its face (room coordinates). `before` is the line from a screen to where the
 * camera comes to stand when that terminal is opened.
 */
export async function sights(page) {
  return page.evaluate(() => {
    const d = window.__lobby.debug, T = d.THREE, box = new T.Box3()
    const camera = d.camera.position.toArray()
    const targets = []
    for (const [key, t] of Object.entries(d.room.terms)) {
      // the screen: its middle, and half its width along the floor
      const along = new T.Vector3().crossVectors(t.normal, new T.Vector3(0, 1, 0)).normalize()
      const points = []
      for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0.5]) points.push([t.center.x + along.x * t.sw * u, t.center.y + t.sh * v, t.center.z + along.z * t.sw * u])
      // as far as the camera ever stands from it (stage.js: aim), on a wide screen with the sheet open
      targets.push({ name: key + ' screen', points, before: [[t.center.x, t.center.z], [t.center.x + t.normal.x * 3.6, t.center.z + t.normal.z * 3.6]] })
      const sign = d.scene.getObjectByName('Terminal_sign-' + key)
      if (sign) {
        box.setFromObject(sign)
        const plate = []
        for (const x of [box.min.x, box.max.x]) for (const y of [box.max.y - 0.4, box.max.y]) plate.push([x, y, (box.min.z + box.max.z) / 2])
        targets.push({ name: key + ' sign', points: plate })
      }
    }
    // the picture the lobby shows: a point of the room goes to (x, y) of it, each from -1 to 1, by this matrix
    const picture = new T.Matrix4().multiplyMatrices(d.camera.projectionMatrix, d.camera.matrixWorldInverse).elements
    return { camera, targets, picture: Array.from(picture) }
  })
}

/**
 * How much of her the lobby's camera sees when she stands at a place, from 0 to 1: what share of her figure is
 * not behind something that stands on the floor (as measured: a tree counts as solid up to its crown), and how far
 * to the side of the picture she is (`across`: -1 the left edge, 1 the right edge, at the size the page was opened).
 */
export function seenAt(floor, view, x, z, ground) {
  const [cx, cy, cz] = view.camera
  const away = Math.hypot(x - cx, z - cz), sx = -(z - cz) / away, sz = (x - cx) / away
  let seen = 0, all = 0
  for (const height of [0.12, 0.4, 0.7, 1.0, 1.3, 1.5]) {
    for (const side of [-0.16, 0, 0.16]) {
      const px = x + sx * side, py = ground + height, pz = z + sz * side
      const length = Math.hypot(px - cx, py - cy, pz - cz)
      let clear = true
      // from her toward the camera; what is right beside her is not in front of her
      for (let at = 0.35; at < length - 0.3 && clear; at += 0.05) {
        const k = at / length, qx = px + (cx - px) * k, qz = pz + (cz - pz) * k
        if (qz > AREA.z1 - 0.2) break
        clear = heightAt(floor, qx, qz) < py + (cy - py) * k - 0.02
      }
      all += 1
      if (clear) seen += 1
    }
  }
  const m = view.picture, w = m[3] * x + m[7] * (ground + 0.9) + m[11] * z + m[15]
  return { seen: seen / all, across: (m[0] * x + m[4] * (ground + 0.9) + m[8] * z + m[12]) / w }
}

// Her outline, for what she hides: [height up to which, half width]. The body, then the head.
const OUTLINE = [[1.28, 0.25], [1.54, 0.14]]

/** The names of the screens and signposts that she hides from the lobby's camera, standing at the place (on a floor `ground` high). */
export function hiddenBy(view, x, z, ground = groundAt(x, z)) {
  const hidden = []
  for (const target of view.targets) {
    const covered = target.points.some(([px, py, pz]) => {
      // only what is behind her can be hidden; the line of sight is followed to where she stands
      if (pz >= z - 0.05) return false
      const k = (view.camera[2] - z) / (view.camera[2] - pz)
      const sx = view.camera[0] + (px - view.camera[0]) * k, sy = view.camera[1] + (py - view.camera[1]) * k
      return OUTLINE.some(([top, half]) => sy <= ground + top && sy >= ground && Math.abs(sx - x) <= half)
    })
    if (covered) hidden.push(target.name)
  }
  return hidden
}

/** The terminals before whose screen the place lies: where the camera stands, or looks through, when one is opened. */
export function beforeScreen(view, x, z, room = 0.8) {
  const names = []
  for (const target of view.targets) {
    if (!target.before) continue
    const [[ax, az], [bx, bz]] = target.before
    const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)))
    if (Math.hypot(x - ax - (bx - ax) * k, z - az - (bz - az) * k) < room) names.push(target.name)
  }
  return names
}

/**
 * Lets the resident live through `minutes` of her day at once (the stage paused, 60 steps a second, nothing
 * drawn) and returns where she went: `trail` [x, z, 1 if on her way to a place] ten times a second, `log` what she decided
 * and when (roam.js: its clock stood at `began` when this stroll began, and `seconds` have passed since), `small`
 * how often she did each of the small things in that time (manner.js), `stalled` the longest she was on her way
 * without getting anywhere (s), and `sight` the line she is to keep out of, if `open` names a terminal that is
 * opened for the whole time.
 * The page must have been opened with a seed (?seed=) for the same stroll to come out again.
 */
export async function stroll(page, minutes, open = null) {
  return page.evaluate(({ minutes, open }) => {
    const lobby = window.__lobby, d = lobby.debug, c = d.character, b = c.body
    lobby.stage.pause(true)
    const odd = open === 'odd'
    if (open && !odd) lobby.stage.focus(open, true)
    const dt = 1 / 60, trail = []
    const began = c.roam.clock, before = { ...c.manner.state.counts }
    let stalled = 0, stuck = 0, last = { x: b.root.x, z: b.root.z }
    // odd: at some moment of every walk one of the terminals is opened, and shut again 4 to 14 seconds later
    const keys = ['game', 'tool', 'experiment', 'media']
    let draw = 12345, walk = null, at = -1, shut = -1, opened = 0, over = 0, side = 0
    const random = () => (draw = (draw * 1664525 + 1013904223) >>> 0) / 4294967296
    const lineSide = () => Math.sign((d.sight.bx - d.sight.ax) * (b.root.z - d.sight.az) - (d.sight.bz - d.sight.az) * (b.root.x - d.sight.ax))
    const lineOff = () => {
      const dx = d.sight.bx - d.sight.ax, dz = d.sight.bz - d.sight.az
      const k = Math.min(1, Math.max(0, ((b.root.x - d.sight.ax) * dx + (b.root.z - d.sight.az) * dz) / (dx * dx + dz * dz)))
      return Math.hypot(b.root.x - d.sight.ax - dx * k, b.root.z - d.sight.az - dz * k)
    }
    for (let i = 0; i < minutes * 3600; i += 1) {
      if (odd) {
        const s = c.roam.state
        if (s.name === 'walk' && s !== walk && !d.sight.on && at < i) { walk = s; at = i + Math.floor(random() * 600) }
        if (i === at && c.roam.state.name === 'walk') { lobby.stage.focus(keys[opened % keys.length], true); opened += 1; shut = i + 240 + Math.floor(random() * 600); side = lineSide() }
        if (i === shut) lobby.stage.focus(null, true)
        // she is never to go over the line from the camera to the screen while the terminal is opened
        if (d.sight.on) { const now = lineSide(); if (now !== side && side !== 0 && lineOff() < 0.6) over += 1; if (now !== 0) side = now }
      }
      c.update(dt, d.S, false, d.sight)
      if (i % 6 === 0) {
        // (on her way: a turn on the spot, at a place, is not a walk)
        trail.push([+b.root.x.toFixed(3), +b.root.z.toFixed(3), c.roam.state.name === 'walk' ? 1 : 0])
        // on her way, she gets somewhere or turns: half a second with neither is time lost
        const moved = Math.hypot(b.root.x - last.x, b.root.z - last.z) > 0.004 || Math.abs(b.root.yaw - last.yaw) > 0.004
        stuck = b.moving && !moved ? stuck + 0.1 : 0
        stalled = Math.max(stalled, stuck)
        last = { x: b.root.x, z: b.root.z, yaw: b.root.yaw }
      }
    }
    const sight = d.sight.on && !odd ? { ax: d.sight.ax, az: d.sight.az, bx: d.sight.bx, bz: d.sight.bz } : null
    if (open) lobby.stage.focus(null, true)
    lobby.stage.pause(false)
    const small = {}
    for (const [name, n] of Object.entries(c.manner.state.counts)) if (n > (before[name] ?? 0)) small[name] = n - (before[name] ?? 0)
    return { trail, log: c.roam.log.slice(), began, seconds: minutes * 60, small, stalled, sight, seed: c.roam.seed, state: c.roam.state.name, opened, over }
  }, { minutes, open })
}

/** Whether a spot is on the edge of a step of the dais, where a cell of the measured picture belongs to both heights. */
export const onEdge = (x, z) => { const r = Math.hypot(x - DAIS.x, z - DAIS.z); return Math.abs(r - DAIS.top[0]) < 0.04 || Math.abs(r - DAIS.step[0]) < 0.04 }

/**
 * What of the room as it was measured does not fit what she knows of it: sentences, none if all fits.
 *   - something stands on her part of the floor that none of her shapes (SOLIDS) holds, or the floor is not as high
 *     as she takes it to be (DAIS)
 *   - a place she stands at is too near something, hides a screen or a signpost from the lobby's view, or lies
 *     before a screen
 */
export function misfits(floor, view) {
  const said = []
  let stray = 0, first = null
  for (let z = RANGE.z[0] - 0.4; z <= RANGE.z[1] + 0.4; z += AREA.cell) {
    for (let x = RANGE.x[0] - 0.4; x <= RANGE.x[1] + 0.4; x += AREA.cell) {
      const h = heightAt(floor, x, z)
      if (Math.abs(h - groundAt(x, z)) <= 0.05 || onEdge(x, z) || SOLIDS.some((solid) => distanceTo(solid, x, z) <= 0.02)) continue
      stray += 1
      first ??= `(${x.toFixed(2)}, ${z.toFixed(2)}), ${h.toFixed(2)} m high`
    }
  }
  if (stray) said.push(`${stray} cells of the floor are not as she takes them to be and no shape of SOLIDS covers them, the first at ${first}`)
  for (const [name, p] of Object.entries(PLACES)) {
    const room = clearanceAt(floor, p.x, p.z, groundAt, { reach: 0.6, edge: onEdge })
    if (room < 0.38) said.push(`${name}: something stands ${room.toFixed(2)} m from it`)
    if (shapeClearance(p.x, p.z) < 0.38) said.push(`${name}: ${shapeClearance(p.x, p.z).toFixed(2)} m from a shape or from the edge of her floor`)
    for (const target of hiddenBy(view, p.x, p.z)) said.push(`${name}: hides ${target} from the lobby's view`)
    for (const target of beforeScreen(view, p.x, p.z)) said.push(`${name}: lies before ${target}`)
    if (p.looks && !SIGHTS[p.looks]) said.push(`${name}: looks at "${p.looks}", which is nothing she knows of`)
    for (const act of Object.keys(p.acts)) if (!ACTS[act]) said.push(`${name}: "${act}" is nothing she does`)
  }
  // what she looks at is where she takes it to be: the screens of the terminals, and the tree
  for (const [key, sight] of Object.entries({ game: SIGHTS.game, tool: SIGHTS.tool, experiment: SIGHTS.x, media: SIGHTS.media })) {
    const screen = view.targets.find((target) => target.name === key + ' screen')
    const middle = screen ? [0, 1, 2].map((i) => screen.points.reduce((sum, p) => sum + p[i], 0) / screen.points.length) : null
    const off = middle ? Math.hypot(sight.x - middle[0], sight.y - middle[1], sight.z - middle[2]) : Infinity
    if (off > 0.3) said.push(`the ${key} terminal: its screen is ${off.toFixed(2)} m from where she looks for it`)
  }
  // (the floor is measured up to the height of her head, so the crown itself is not in it: its trunk is to stand
  // under where she looks)
  const trunk = heightAt(floor, SIGHTS.tree.x, SIGHTS.tree.z)
  if (trunk < 1) said.push(`the tree: she looks up into it over (${SIGHTS.tree.x}, ${SIGHTS.tree.z}), and what stands there is ${trunk.toFixed(2)} m high`)
  return said
}

/**
 * What a stroll (see `stroll`) came to: `told` in words, the numbers, and `problems`, none if it went as it should:
 * she came no nearer to anything than her body is wide, was never stuck, no walk went wrong, she reached places
 * at a fair pace, did every one of the things she does and none of them most of the time, and with a terminal
 * opened she stayed out of the line from the camera to its screen.
 */
export function judgeStroll(floor, walk, minutes) {
  let tight = Infinity, where = null, near = Infinity, onWay = 0
  for (const [x, z, moving] of walk.trail) {
    const room = clearanceAt(floor, x, z, groundAt, { reach: 0.5, edge: onEdge })
    if (room < tight) { tight = room; where = [x, z] }
    if (moving) onWay += 1
    if (walk.sight) near = Math.min(near, offLine({ x, z }, { x: walk.sight.ax, z: walk.sight.az }, { x: walk.sight.bx, z: walk.sight.bz }))
  }
  // (what she did before this stroll began is in the log too, and is left out)
  const stays = walk.log.filter((e) => e.did === 'stay' && e.t >= (walk.began ?? 0)), visits = {}
  for (const e of stays) visits[e.place] = (visits[e.place] ?? 0) + 1
  let back = 0
  for (let i = 2; i < stays.length; i += 1) if (stays[i].place === stays[i - 2].place) back += 1
  const share = onWay / walk.trail.length
  // what she did at her places, and for how long: from one entry of the log to the next
  // (the one she is found in when the room opens, at 0 s of her time, is partly over, and is left out)
  const acts = {}, span = walk.seconds ?? minutes * 60, began = walk.began ?? 0, undisturbed = !walk.sight && !walk.opened
  const untimely = []
  let twice = 0
  walk.log.forEach((e, i) => {
    if ((e.did !== 'stay' && e.did !== 'more') || e.t < began || e.t <= 0) return
    const next = walk.log[i + 1], seconds = (next?.t ?? began + span) - e.t
    acts[e.act] ??= { times: 0, seconds: 0 }
    acts[e.act].times += 1
    acts[e.act].seconds += seconds
    if (e.did === 'more') twice += 1
    // each thing lasts its time (ACTS), and then she is off within moments: a look the way she will go, and the
    // end of a turn on the spot if she is in one
    if (next && undisturbed && (seconds < ACTS[e.act][0] - 0.1 || seconds > ACTS[e.act][1] + 4)) untimely.push(`"${e.act}" at ${e.place} lasted ${seconds.toFixed(1)} s`)
  })
  const small = Object.entries(walk.small ?? {})
  const told = [
    `stroll (seed ${walk.seed}, ${minutes} min${walk.sight ? ', a terminal opened' : walk.opened ? `, a terminal opened ${walk.opened} times on her way, over its line of sight ${walk.over} times` : ''}): ${stays.length} places reached, on her way ${(share * 100).toFixed(0)}% of the time`,
    `  visits: ${Object.entries(visits).map(([k, n]) => k + ' ' + n).join(', ')}; straight back to the place before: ${back} times`,
    `  what she did: ${Object.entries(acts).map(([k, a]) => `${k} ${a.times} times (${(a.seconds / span * 100).toFixed(0)}% of the time)`).join(', ')}; two things at one place: ${twice} times`,
    `  small things: ${small.map(([k, n]) => k + ' ' + n).join(', ') || 'none'}`,
    `  nearest to anything: ${tight.toFixed(2)} m at (${where.join(', ')}); longest without getting anywhere: ${walk.stalled.toFixed(1)} s${walk.sight ? `; nearest to the line of sight: ${near.toFixed(2)} m` : ''}`,
  ]
  const problems = []
  if (tight < 0.27) problems.push(`she came within ${tight.toFixed(2)} m of something at (${where.join(', ')})`)
  if (walk.stalled > 1.5) problems.push(`she was stuck for ${walk.stalled.toFixed(1)} s`)
  if (stays.length < minutes * 0.8) problems.push(`in ${minutes} minutes she reached only ${stays.length} places`)
  if (share > 0.5) problems.push(`she was on her way ${(share * 100).toFixed(0)}% of the time: she is to stand more than she walks`)
  if (back > stays.length / 5) problems.push(`she went straight back to the place before ${back} times out of ${stays.length}`)
  if (walk.log.some((e) => e.did === 'recover')) problems.push('a walk went wrong and she had to start afresh')
  if (!walk.sight && !walk.opened && minutes >= 20) {
    for (const act of Object.keys(ACTS)) if (!acts[act]) problems.push(`in ${minutes} minutes she never did "${act}"`)
    for (const [act, a] of Object.entries(acts)) if (a.seconds / span > 0.6) problems.push(`"${act}" took ${(a.seconds / span * 100).toFixed(0)}% of her time`)
    if (small.length < 7) problems.push(`of the small things she did only ${small.map(([k]) => k).join(', ') || 'none'}`)
  }
  if (untimely.length) problems.push(`${untimely.length} of the things she did did not last their time: ${untimely.slice(0, 3).join(', ')}`)
  if (walk.sight && near < 0.6) problems.push(`she came within ${near.toFixed(2)} m of the line of sight of the opened terminal`)
  if (walk.over) problems.push(`she went over the line of sight of a terminal that was opened on her way ${walk.over} times`)
  // with a terminal opened, the places beyond its line of sight are out of her reach, and that is as it should be
  if (!walk.sight && !walk.opened && Object.keys(visits).length < Math.min(Object.keys(PLACES).length, minutes / 2)) problems.push(`she kept to ${Object.keys(visits).length} places`)
  return { told, problems, tight, share, places: Object.keys(visits).length, stays: stays.length, acts, small: walk.small ?? {}, untimely: untimely.length, opened: walk.opened ?? 0 }
}
