// The 3D side of the lobby: sky, room, camera and the render loop. The web UI never waits for anything here.
//
// Loading: the sky's program is compiled in the background, then (if the room is wanted) the model is fetched
// and its programs are compiled in the background too. Nothing is drawn before its programs are ready, because
// a program that is compiled on first use blocks the whole page. The page shows a still image meanwhile, and
// `onStatus('ready' | 'sky')` is sent only after a real frame of what was asked for has been drawn, so the
// still can be swapped out without a gap.
//
// Drawing: the lobby is not an action game. At rest it draws 30 frames a second, which the slow clouds and
// water do not show; while the camera or the pointer moves it draws 60. The size of the drawing buffer follows
// a pixel budget per quality level and is independent of the web UI, which always stays at full resolution.
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { U, P, applyTime, createDome, setScene as setSkyScene } from './space/sky.js'
import { roomFov } from './view.js'
import { PACE, createBeat, createPace, putsOff } from './pace.js'

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

// The lobby view keeps the terminals, the windows and the open floor in the middle of the screen: the UI sits
// on the outer edges, and the floor in front is where exhibits will stand later.
const BASE = {
  room: { pos: new THREE.Vector3(0.9, 1.72, 9.6), look: new THREE.Vector3(-0.2, 2.0, -6) },
  sky: { pos: new THREE.Vector3(0, 1.7, 0), look: new THREE.Vector3(0, 2.85, -10) },
  // On an upright phone the cards fill the lower half, so the view tilts down: the horizon and its clouds
  // come up into the free part of the screen, and the water or the sea of cloud runs on behind the cards.
  skyTall: { pos: new THREE.Vector3(0, 1.7, 0), look: new THREE.Vector3(0, -0.5, -10) },
}

// Per quality level: how many pixels may be shaded, multisampling (or `smooth`: edges are smoothed in the finished
// picture instead, which costs a fraction of it), the glow of lamps, and frames per second
// while something moves and at rest. What the room itself draws at each level is in space/room.js (QUALITY).
const LEVELS = {
  high: { pixels: 2.6e6, samples: 4, bloom: true, fps: [60, 30] },
  standard: { pixels: 1.8e6, samples: 4, bloom: true, fps: [60, 30] },
  low: { pixels: 1.1e6, samples: 0, smooth: true, bloom: false, fps: [30, 24] },
}
const STEP_DOWN = { high: 'standard', standard: 'low' }
// Frames drawn at the full rate where the automatic level is to be judged at once: as many as one judging takes
// at the most (pace.js). Only the frames that are judged count (tick).
const JUDGING = PACE.settle + PACE.judged
// How often the resident's shadow is redrawn, per quality level: the seconds that pass at the least between two
// redrawings, on her way and standing. Her shadow is the sun's shadow map, and redrawing it draws every shadow of
// the room again, which is the dearest part of having her there. Its edge is soft and some 12 cm wide: at a
// stroll she moves under 3 cm in a thirtieth of a second, and standing she only breathes and shifts her weight.
// (The dark patches under her feet are no part of the map, and follow her in every frame.)
const SHADOW_EVERY = { high: [1 / 30, 1 / 10], standard: [1 / 30, 1 / 10], low: [1 / 30, 1 / 5] }

/**
 * @param {object} o
 * @param {HTMLCanvasElement} o.canvas
 * @param {Record<string, object>} o.terminals what each 3D terminal shows (title, color, img), keyed by terminal
 * @param {string[]} o.order terminal keys
 * @param {Record<string, HTMLElement>} o.tags the signs of the terminals, which follow them on screen
 * @param {() => number} o.hour the hour to draw, 0-24
 * @param {() => boolean} o.reduced whether motion should be reduced right now
 * @param {object | null} o.shoot set when a still is being photographed: { fov } fixes the view and lifts every limit
 * @param {boolean} o.uncapped draw as often as the browser allows, to measure what a frame costs (scripts/measure.mjs)
 * @param {(key: string | null) => void} o.onHover the pointer came onto a terminal, or left it
 * @param {(key: string) => void} o.onPick
 * @param {(keys: string[]) => void} o.onOrder the room is there: its terminals from left to right, as the lobby view shows them
 * @param {(status: 'loading' | 'sky' | 'ready' | 'failed' | 'lost', detail?: object) => void} o.onStatus
 *   'loading' carries { step: 'sky' | 'download' | 'build', loaded, total }: bytes are reported only when they are known
 * @param {(level: string) => void} o.onLevel the quality level in use changed
 * @param {boolean} [o.resident] whether the resident of the room is fetched and shown at first (never while a still
 *   is photographed); `setResident` changes it
 * @param {boolean} [o.strolls] whether the resident strolls from place to place at first; `setStrolls` changes it
 * @param {boolean} [o.roams] whether the resident goes about the room by herself at all (not for the tools that move her)
 * @param {number} [o.seed] the same seed gives the same strolls again
 * @param {(character: object | null) => void} [o.onCharacter] the resident of the room has arrived; or, with null,
 *   she cannot be had: she could not be fetched or made ready, or was taken out of the room after a failure
 * @param {(what: 'walk' | 'step', heard?: object) => void} [o.onFeet] the resident sets off ('walk'), or a foot of
 *   hers comes down ('step'): { side: 'left' | 'right', stride: the length of the step against a full one,
 *   far: metres from the camera, aside: -1 (straight to the left of the camera) to 1 (straight to its right) }
 */
export function createStage({ canvas, terminals, order, tags, hour, reduced, shoot = null, uncapped = false, resident = true, strolls = true, roams = true, seed, onHover, onPick, onOrder, onStatus, onLevel, onCharacter, onFeet }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.info.autoReset = false
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 600)
  scene.add(createDome())

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }))
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.11, 0.42, 0.97)   // lamps, screens and the sun only; the web UI never glows
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  const smooth = new FXAAPass()
  smooth.enabled = false
  composer.addPass(smooth)

  // S.hover and S.sel are read by room.update() to brighten a terminal; S.scene and S.envDirty drive its sky light.
  // S.hover is the terminal under the pointer, or else the one the keyboard is on (stage.mark). S.greet: seconds into
  // the terminals lighting up one after the other in the order S.greets (stage.greet), or null. S.calm: motion is reduced.
  const S = { scene: 0, fog: 0, wantRoom: false, sel: null, hover: null, px: 0, py: 0, tx: 0, ty: 0, level: 'high', auto: true, envDirty: false, sheet: 0, picking: true, greet: null, greets: order, calm: false }
  let room = null, roomPromise = null
  // The resident of the room. She is fetched only once the room is on screen and never holds anything up:
  // without her (not wanted, not loaded yet, or failed to load) the lobby is the quiet room it was.
  // (arriving: her model is loaded and waits to be put into the room; shadowAt / shadowQuiet: see the tick;
  // away: counts the times she was sent away, so that a model which was on its way in then is not let in later)
  let character = null, characterPromise = null, arriving = null, wantCharacter = resident && !shoot, roomFrames = 0, shadowAt = 0, shadowQuiet = false, away = 0
  let W = 1, H = 1

  const showsRoom = () => S.wantRoom && !!room
  const base = () => (showsRoom() ? BASE.room : (innerWidth < innerHeight ? BASE.skyTall : BASE.sky))
  const cur = { pos: BASE.sky.pos.clone(), look: BASE.sky.look.clone() }
  const from = { pos: new THREE.Vector3(), look: new THREE.Vector3() }
  const to = { pos: cur.pos.clone(), look: cur.look.clone() }
  let pt = 1, travel = 0.9

  // A move always starts from where the camera is now, so choosing another area mid-flight bends the path
  // instead of restarting it. Short hops take less time than the long way from the lobby view.
  function go(pos, look, instant) {
    from.pos.copy(cur.pos); from.look.copy(cur.look); to.pos.copy(pos); to.look.copy(look)
    travel = THREE.MathUtils.clamp(0.55 + from.pos.distanceTo(pos) * 0.045, 0.6, 1.0)
    pt = reduced() || instant || shoot ? 1 : 0
  }

  // Frames one terminal in the part of the screen that the sheet (docked on the right) leaves free.
  // sight is the line on the floor from where the camera then stands to the screen: the resident keeps out of it.
  const right = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
  const sight = { on: false, n: 0, ax: 0, az: 0, bx: 0, bz: 0 }
  function aim(instant) {
    const t = showsRoom() && S.sel ? room.terms[S.sel] : null
    sight.on = !!t; sight.n += 1
    if (!t) { go(base().pos, base().look, instant); return }
    const th = Math.tan(camera.fov * Math.PI / 360)
    const free = Math.max(0.35, 1 - S.sheet / W)
    // far enough that the desk and what stands on it stay in the picture, not the screen alone
    // and far enough that the top of the terminal clears the title bar
    const d = Math.max(t.sh / (2 * th * 0.3), t.sw / (2 * th * camera.aspect * free * 0.36), (t.top + 0.12) / (th * 0.8), 1.5)
    const pos = t.center.clone().addScaledVector(t.normal, d)
    pos.y = t.center.y + 0.22
    sight.ax = pos.x; sight.az = pos.z; sight.bx = t.center.x; sight.bz = t.center.z
    right.crossVectors(t.normal, UP).negate().normalize()
    const look = t.center.clone().addScaledVector(right, (S.sheet / W) * d * th * camera.aspect)
    look.y -= 0.12
    go(pos, look, instant)
  }

  // ---------------------------------------------------------------- status
  // skyLive / roomLive: the programs of that part are compiled. compiling: a compile is running, so nothing may
  // be drawn. shown: a frame of what is wanted now has reached the screen.
  let skyLive = false, roomLive = false, compiling = 0, failed = false, lost = false, shown = false, paused = false
  let progress = { step: 'sky', loaded: 0, total: 0 }
  const drawable = () => !compiling && !lost && (S.wantRoom && !failed ? roomLive : skyLive)
  function report() {
    if (lost) onStatus('lost')
    else if (S.wantRoom && failed) onStatus('failed')
    else if (!drawable() || !shown) onStatus('loading', progress)
    else onStatus(S.wantRoom ? 'ready' : 'sky')
  }

  // ---------------------------------------------------------------- compiling without freezing the page
  // Programs are compiled for the render target the composer draws into: the same material gets a different
  // program when it is drawn straight to the canvas.
  async function warm() {
    compiling++
    renderer.setRenderTarget(composer.renderTarget1)
    const done = renderer.compileAsync(scene, camera)
    renderer.setRenderTarget(null)
    try { await done } finally { compiling-- }
  }

  function ensureRoom() {
    if (roomPromise) return roomPromise
    progress = { step: 'download', loaded: 0, total: 0 }
    roomPromise = Promise.all([
      import('./space/room.js').then((m) => m.createRoom({
        renderer, scene, camera, works: terminals, order,
        onProgress(loaded, total) { if (!room) { progress = { step: 'download', loaded, total }; report() } },
      })),
      skyWarm,
    ]).then(async ([r]) => {
      room = r
      // how far to the right of the middle each terminal stands in the lobby view
      const ahead = BASE.room.look.clone().sub(BASE.room.pos).normalize(), aside = new THREE.Vector3().crossVectors(ahead, UP)
      const across = (k) => { const v = r.terms[k].center.clone().sub(BASE.room.pos); return v.dot(aside) / v.dot(ahead) }
      S.greets = [...order].sort((a, b) => across(a) - across(b))
      onOrder?.(S.greets)
      progress = { step: 'build', loaded: 0, total: 0 }
      report()
      room.group.visible = true
      applyLevel()
      room.forceEnv()               // lights and sky light first, so the programs are built for the state they are drawn in
      room.update(0, S)
      await warm()
      room.group.visible = S.wantRoom
      applyLevel()
      aim(true)
      roomLive = true
      shown = false
      wake(3000)
      judge()                       // the automatic quality check sees how this machine draws
      return r
    }).catch((err) => { console.error(err); failed = true; roomPromise = null; shown = false; wake(); report() })
    return roomPromise
  }

  function ensureCharacter() {
    if (characterPromise || !room || !wantCharacter) return
    const turn = away
    characterPromise = import('./space/character.js')
      .then((m) => (turn === away ? m.createCharacter({ renderer, parent: room.group, roams, lingers: !strolls, seed }) : null))
      .then((made) => { if (!made) return; if (turn !== away) { made.dispose(); return } arriving = made; wake() })
      .catch((err) => { console.warn('character: not shown', err); if (turn === away) missed() })
  }
  // (whoever is told may fail at it: the lobby goes on all the same)
  function missed() { try { onCharacter?.(null) } catch (err) { console.warn('character: her absence was not told', err) } }

  // She is sent away: what is loaded of her, and what it holds on the graphics card, is let go of, whether she is
  // in the room, waiting to be made ready, or being made ready (`preparing`). A model that is still on its way in
  // is let go of when it arrives (`away`).
  let preparing = null
  // the frame drawn next is not one to judge the machine by (tick): nothing was drawn for a while, or what went
  // before it was her being made ready, or let go of
  let held = false
  // Frames still to be drawn at the full rate so that the automatic level is judged at once, whether or not
  // anything moves: asked for where the room has just come on screen, she has just come in or gone, the level has
  // just been set, or has just gone down a step. They are counted in frames, not in time, so that a machine that
  // takes a second over a frame is judged as well; and they run out by themselves, as the judging takes them.
  // Only frames that are handed to the judging count (tick): what is owed is kept over the sky alone, over her
  // being made ready and over frames that say nothing of the machine, and drawn after.
  let owed = 0
  // (her being made ready is under way: counted, for one may be given up while it still waits for her programs,
  // and another begun)
  let admitting = 0
  function judge() { owed = S.auto && !shoot && !uncapped && STEP_DOWN[S.level] ? JUDGING : 0 }
  function dismiss() {
    away += 1
    characterPromise = null
    for (const one of new Set([arriving, preparing, character])) {
      try { one?.dispose() } catch (err) { console.warn('character: not let go of cleanly', err) }
    }
    // (the room is another one without her: frames drawn with her in it do not count against it)
    if (character) { pace.reset(); judge() }
    arriving = preparing = character = null
    held = true
    shadowQuiet = false
    renderer.shadowMap.needsUpdate = true   // (her shadow goes with her)
  }

  // Something of hers failed: she is taken out of the room and let go of, and the lobby goes on without her. She
  // is not fetched again by herself; asked for anew (the setting turned off and on), she is.
  function drop(err, what) {
    console.warn(`character: taken out of the room (${what})`, err)
    wantCharacter = false
    dismiss()
    missed()
  }

  // The programs her shadow is drawn with are not those of her materials: three.js draws a shadow with a depth
  // material of its own, set up after the material of what casts it. The same is set up here, so that those
  // programs can be built in the background as well (a program is kept by what it is made for, whoever asked for
  // it first). Should three.js one day set its own up differently, these are built for nothing, and her first
  // shadow holds the page up for a moment, as it did before.
  const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }
  function shadowOf(material) {
    const depth = new THREE.MeshDepthMaterial()
    depth.side = material.shadowSide ?? SHADOW_SIDE[material.side]
    depth.alphaTest = material.alphaTest
    depth.map = material.map
    return depth
  }

  // Before she is put into the room, all that her first frame would stop for is done in the background, while the
  // room goes on being drawn: her textures go to the graphics card one in a frame, and her programs are compiled,
  // those of her shadow too. (Left to her first frame, this held the page up for a third of a second on a first
  // visit.) The programs are built for the lights of the room, so this waits until the room is what is on screen:
  // built while the lobby shows the sky alone, they would be of no use, and the first frame of the room would
  // stop to build them again.
  // What has happened meanwhile is looked at after every wait. Sent away, nothing more is done for her (she has
  // been let go of). The room no longer drawn, or the graphics context lost: she waits, and is made ready anew
  // once the room is drawn again, for what was built by then may be of no use.
  let contexts = 0
  const shadowsOf = new WeakMap()
  async function admit() {
    const made = arriving, turn = away, context = contexts
    arriving = null
    preparing = made
    admitting += 1
    const group = new THREE.Group()
    group.add(made.object, made.contact)
    const leave = () => { group.remove(made.object, made.contact); if (preparing === made) preparing = null; held = true }
    const goesOn = () => {
      if (turn === away && !lost && context === contexts && !paused && showsRoom()) return true
      leave()
      if (turn === away) { arriving = made; wake() }
      return false
    }
    try {
      for (const texture of made.textures) {
        renderer.initTexture(texture)
        await new Promise((next) => requestAnimationFrame(next))
        if (!goesOn()) return
      }
      const target = renderer.getRenderTarget()
      let own, shadows
      try {
        renderer.setRenderTarget(composer.renderTarget1)
        own = renderer.compileAsync(group, camera, scene)
        const casts = made.object.getObjectsByProperty('isMesh', true).filter((o) => o.castShadow)
        const theirs = casts.map((o) => o.material)
        // (the spare materials are hers, and kept as long as she is: let go of at once, they would take their
        // programs with them)
        let spare = shadowsOf.get(made)
        if (!spare) {
          spare = theirs.map((m) => (Array.isArray(m) ? m.map(shadowOf) : shadowOf(m)))
          shadowsOf.set(made, spare)
          made.keep(spare.flat())
        }
        try {
          casts.forEach((o, i) => { o.material = spare[i] })
          shadows = renderer.compileAsync(made.object, camera, scene)
        } finally {
          casts.forEach((o, i) => { o.material = theirs[i] })
        }
      } finally {
        renderer.setRenderTarget(target)
      }
      // (both are waited for whatever becomes of either, so that neither is left unheard)
      const [built, shadowed] = await Promise.allSettled([own, shadows])
      if (!goesOn()) return
      if (built.status === 'rejected') throw built.reason
      if (shadowed.status === 'rejected') console.warn('character: the programs of her shadow were not built ahead', shadowed.reason)
      leave()
      made.linger(!strolls)   // (as the setting is now: it may have been changed while she was made ready)
      character = made
      character.show(wantCharacter)
      renderer.shadowMap.needsUpdate = true
      if (onFeet) character.body.on(feet)
      onCharacter?.(character)
      wake()
      pace.reset()   // (the room is another one with her in it: the automatic level is judged anew)
      judge()
    } catch (err) {
      console.warn('character: not shown', err)
      leave()
      if (character === made) character = null
      try { made.dispose() } catch (failed) { console.warn('character: not let go of cleanly', failed) }
      renderer.shadowMap.needsUpdate = true
      if (turn === away) missed()
    } finally {
      admitting -= 1
      held = true
    }
  }

  // What her feet do, for whoever makes it heard (main.js). Only in the frames the visitor is shown as time goes
  // by (`audible`): a script that moves her through time by itself is not heard. Where a foot came down is given
  // as the camera has it: how far, and to which side.
  let audible = false
  const heardAt = new THREE.Vector3()
  function feet(what, step) {
    if (!audible) return
    try {
      if (what === 'walk') onFeet('walk')
      else if (what === 'step') {
        character.object.parent.localToWorld(character.body.foot(step.side, heardAt)).applyMatrix4(camera.matrixWorldInverse)
        const flat = Math.hypot(heardAt.x, heardAt.z)
        onFeet('step', { side: step.side, stride: step.stride, far: heardAt.length(), aside: flat > 1e-6 ? heardAt.x / flat : 0 })
      }
    } catch (err) {
      console.warn('character: a step was not told', err)   // (her walk goes on, unheard)
    }
  }

  // Her part of a frame. Whatever goes wrong in it, the frame is drawn and the lobby goes on: she is taken out of
  // the room, once, and the room is then as it is without her.
  function moveCharacter(dt, calm, heard = false) {
    try {
      audible = heard
      character.update(dt, S, calm, sight)
      audible = false
      return true
    } catch (err) {
      audible = false
      drop(err, 'her part of a frame failed')
      return false
    }
  }

  // A frame that cannot be drawn with her in it is drawn without her.
  function draws(render) {
    try { render() } catch (err) {
      if (!character) throw err
      drop(err, 'a frame could not be drawn with her in it')
      renderer.setRenderTarget(null)
      render()
    }
  }

  function resize() {
    W = innerWidth; H = innerHeight
    const level = LEVELS[S.level]
    // cap the number of shaded pixels rather than the ratio, so large or dense displays do not multiply the cost
    const budget = showsRoom() ? level.pixels : 1.6e6
    const pr = shoot ? 1 : Math.max(0.6, Math.min(devicePixelRatio || 1, Math.sqrt(budget / (W * H)), 2))
    renderer.setPixelRatio(pr); renderer.setSize(W, H, false)
    composer.setPixelRatio(pr); composer.setSize(W, H)
    const a = W / H
    camera.aspect = a
    if (shoot) camera.fov = shoot.fov
    else if (!showsRoom()) camera.fov = a < 1 ? 64 : 52
    else camera.fov = roomFov(a)
    camera.updateProjectionMatrix()
    if (room) { const db = renderer.getDrawingBufferSize(new THREE.Vector2()); room.setSize(db.x, db.y) }
  }
  addEventListener('resize', () => { resize(); aim(true); wake() })

  function applyLevel() {
    const level = LEVELS[S.level]
    const on = showsRoom()
    bloom.enabled = on && level.bloom
    smooth.enabled = on && !!level.smooth
    const samples = on ? level.samples : 0
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) { if (rt.samples !== samples) { rt.samples = samples; rt.dispose() } }
    if (room) room.setQuality(S.level)
    resize()
  }

  // ---------------------------------------------------------------- window view: the glass fogs, then clears on another scene
  let fogAnim = null
  function applyScene(i) { S.scene = i; setSkyScene(i); S.envDirty = true }
  function setScene(i, instant) {
    if (i === S.scene && !fogAnim) return
    if (reduced() || instant || !shown) { fogAnim = null; S.fog = 0; applyScene(i); wake(); return }
    fogAnim = { t: 0, to: i, done: false }
    wake()
  }

  // ---------------------------------------------------------------- pointer
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
  let down = null, pointed = null, marked = null
  function pick(e) {
    if (paused || !showsRoom() || !S.picking || !shown) return null
    const r = canvas.getBoundingClientRect()
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height * 2 - 1))
    ray.setFromCamera(ndc, camera)
    const h = ray.intersectObjects(room.hits, false)
    return h.length ? h[0].object.userData.term : null
  }
  function light() { const k = pointed ?? marked; if (S.hover === k) return; S.hover = k; wake() }
  function hover(k) { if (pointed === k) return; pointed = k; canvas.style.cursor = k ? 'pointer' : ''; onHover(k); light() }
  canvas.addEventListener('pointermove', (e) => {
    S.tx = e.clientX / innerWidth * 2 - 1; S.ty = e.clientY / innerHeight * 2 - 1
    wake()
    if (e.pointerType === 'mouse') hover(pick(e))
  })
  canvas.addEventListener('pointerleave', () => hover(null))
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY } })
  canvas.addEventListener('pointerup', (e) => {
    const moved = !down || Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 8
    down = null
    if (moved) return
    const k = pick(e)
    if (k) onPick(k)
  })

  // ---------------------------------------------------------------- losing the graphics context
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; contexts += 1; shown = false; report() })
  canvas.addEventListener('webglcontextrestored', () => {
    // three.js rebuilds its own state and sends the textures again. What was drawn on the graphics card itself is
    // gone, though, and is made anew here before drawing resumes: the light of the sky (without it the room is
    // almost black) and the shadows; then the programs are compiled again. The reflection of the floor is drawn
    // anew with every frame. The first frames after it say nothing of how the machine draws.
    lost = false
    held = true
    pace.reset()
    room?.forceEnv()
    renderer.shadowMap.needsUpdate = true
    warm().then(() => { renderer.shadowMap.needsUpdate = true; wake(); judge() })
    report()
  })

  // ---------------------------------------------------------------- loop
  const v3 = new THREE.Vector3()
  // how wide each sign is, known without measuring inside the loop
  const tagWidth = new Map()
  const tagSizes = new ResizeObserver((entries) => { for (const { target } of entries) tagWidth.set(target, target.offsetWidth) })
  for (const k of order) if (tags[k]) tagSizes.observe(tags[k])
  let frame = 0, last = performance.now(), lastDraw = 0, activeUntil = 0, full = false
  const perf = { drawn: 0, since: performance.now(), perSecond: 0 }
  // the automatic choice: a slow run of frames while the lobby is asking for 60 a second steps the level down once
  const pace = createPace()
  // the beat of the display, taken from the callbacks of the browser (tick)
  const beatOf = createBeat()
  /** Asks for full-rate drawing for a moment: something on screen is about to change. */
  function wake(ms = 1200) { activeUntil = Math.max(activeUntil, performance.now() + ms) }
  // (while the tab is hidden the browser does not ask for frames at all: the first one after says nothing of the machine)
  document.addEventListener('visibilitychange', () => { held = true })

  function tick(now) {
    requestAnimationFrame(tick)
    const beat = beatOf.at(now)
    if (paused || !drawable() || document.hidden) { last = now; held = true; return }
    const level = LEVELS[S.level]
    const judging = owed > 0 && !admitting && showsRoom()
    const moving = pt < 1 || !!fogAnim || now < activeUntil || judging
    const target = shoot || uncapped ? 1000 : level.fps[moving ? 0 : 1]
    // (a frame put off for the rate at rest: the next one drawn is late by that, not by the machine)
    // (while she is made ready the browser is kept waiting by that, and the next callback tells nothing of the beat)
    if (putsOff(now - lastDraw, target, beat)) { if (!admitting) beatOf.rest(); if (target < 60) held = true; return }
    const dt = Math.min(Math.max(0, (now - last) / 1000), 0.1)
    last = now
    const sinceDraw = now - lastDraw
    lastDraw = now
    // Whether this frame's time says how the machine draws. It does not after a while without drawing (the tab was
    // hidden, the stage paused, a frame put off at rest), after the room and the sky alone changed places, after
    // the resident was made ready or let go of, nor where the frame before was not one asked for at the full rate.
    const unpaced = held || !full
    held = false; full = target >= 60
    U.uTime.value += dt; frame++
    applyTime(hour())
    renderer.toneMappingExposure = P.exp
    if (fogAnim) {
      fogAnim.t += dt
      const a = fogAnim.t
      if (a < 0.5) S.fog = ease(a / 0.5)
      else {
        if (!fogAnim.done) { applyScene(fogAnim.to); fogAnim.done = true }
        S.fog = 1 - ease(Math.min(1, (a - 0.5) / 0.95))
        if (a >= 1.45) { S.fog = 0; fogAnim = null }
      }
    }
    U.uFog.value = S.fog
    if (pt < 1) pt = Math.min(1, pt + dt / travel)
    const e = ease(pt)
    cur.pos.lerpVectors(from.pos, to.pos, e); cur.look.lerpVectors(from.look, to.look, e)
    S.px += (S.tx - S.px) * Math.min(1, dt * 2.5); S.py += (S.ty - S.py) * Math.min(1, dt * 2.5)
    if (Math.abs(S.tx - S.px) + Math.abs(S.ty - S.py) > 0.004) wake(300)
    const par = reduced() || shoot ? 0 : (showsRoom() ? (S.sel ? 0.25 : 1) : 0.25)
    camera.position.copy(cur.pos); camera.position.x += S.px * 0.42 * par; camera.position.y -= S.py * 0.15 * par
    camera.lookAt(cur.look)
    camera.updateMatrixWorld()
    U.uCamY.value = camera.position.y + 0.3
    renderer.info.reset()
    if (showsRoom()) {
      const calm = S.calm = reduced()
      room.update(dt, S)
      S.envDirty = false
      if (character?.shown && moveCharacter(dt, calm, true)) {
        // her shadow moves with her, and is redrawn as often as the level asks (SHADOW_EVERY; the 4 ms allow for
        // frames that come a little early). With motion reduced she stands still: her shadow is drawn once more,
        // for the pose she stopped in, and then left. She is drawn at the full rate while she is on her way somewhere.
        const quiet = calm && !character.body.moving
        const every = (shoot ? 0 : SHADOW_EVERY[S.level][character.body.moving ? 0 : 1]) * 1000
        if (quiet ? !shadowQuiet : now - shadowAt >= every - 4) { renderer.shadowMap.needsUpdate = true; shadowAt = now }
        shadowQuiet = quiet
        if (character.body.moving) wake(250)
      }
      for (const k of order) {
        const el = tags[k]
        if (!el) continue
        const t = room.terms[k]
        v3.set(t.center.x, t.center.y + t.sh * 0.5 + 0.2, t.center.z).project(camera)   // just above the screen
        const x = (v3.x * 0.5 + 0.5) * W, y = (-v3.y * 0.5 + 0.5) * H
        el.style.transform = `translate(-50%,-100%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
        // the cursor of the lobby closes round the screen of the terminal that is pointed at: where that is, seen from
        // the point under the sign (the corners of the screen as they are drawn; only where a sign is up: the pointer and
        // the keyboard may each be on a terminal of their own)
        if (k === pointed || k === marked) {
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
          for (const p of t.corners) {
            v3.copy(p).project(camera)
            const px = (v3.x * 0.5 + 0.5) * W, py = (-v3.y * 0.5 + 0.5) * H
            x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py)
          }
          for (const [name, v] of [['--ax', x0 - x], ['--ay', y0 - y], ['--aw', x1 - x0], ['--ah', y1 - y0]]) el.style.setProperty(name, `${v.toFixed(1)}px`)
        }
        // Near a side of the screen the plate of the sign moves in: as far as leaves room for a focus ring round it
        // (need), and on to a margin like that of the UI (want) while its stem, which stays on the terminal, is
        // still under the straight part of its lower edge.
        const half = (tagWidth.get(el) ?? 0) / 2, fits = half * 2 + 40 <= W
        const need = fits ? Math.max(half + 8 - x, Math.min(0, W - half - 8 - x)) : 0
        const want = fits ? Math.max(half + 20 - x, Math.min(0, W - half - 20 - x)) : 0
        el.style.setProperty('--shift', `${(Math.sign(want) * Math.min(Math.abs(want), Math.max(Math.abs(need), half - 14))).toFixed(1)}px`)
      }
      // the floor's reflection is redrawn every frame while something moves, every other frame at rest
      if (moving || frame % 2 === 0) draws(() => room.renderReflection(cur.look))
      // Automatic quality: only while 60 frames a second are being asked for, and not in the first moments
      // after a change. A run of mostly late frames steps down one level (pace.js: 60 frames, or as many as come
      // in two seconds, so that a slow machine is found out soon too). It never steps back up by itself, so the
      // level cannot flicker between two settings. While the resident is made ready the frames are not judged:
      // what holds them up then is over once she is there.
      // Gone down a step, the next level is judged at once, without waiting for something to move again.
      // (`held` anew: she was taken out of the room in this very frame)
      if (S.auto && !shoot && !uncapped && moving && !unpaced && !held && !admitting && STEP_DOWN[S.level]) {
        if (owed > 0) owed -= 1
        if (pace.frame(sinceDraw)) { S.level = STEP_DOWN[S.level]; applyLevel(); onLevel?.(S.level); judge() }
      }
    }
    draws(() => composer.render(dt))
    perf.drawn++
    if (now - perf.since >= 1000) { perf.perSecond = Math.round(perf.drawn * 1000 / (now - perf.since)); perf.drawn = 0; perf.since = now }
    if (!shown) { shown = true; report() }
    // the room has been on screen for a moment: now there is time to fetch its resident
    if (wantCharacter && !characterPromise && showsRoom() && ++roomFrames > 12) ensureCharacter()
    if (arriving && showsRoom() && !lost) admit()
  }

  const stage = {
    /** Shows the room (downloading it on first use) or the sky alone. */
    setRoom(want) {
      if (want !== S.wantRoom) { shown = false; held = true }
      S.wantRoom = want
      if (room) room.group.visible = want
      if (want && !failed) ensureRoom()
      applyLevel()
      aim(true)
      wake()
      report()
    },
    /** Tries the room again after a failed load. */
    retry() { if (!failed) return; failed = false; shown = false; stage.setRoom(S.wantRoom) },
    /** Moves the camera to a terminal, or back to the lobby view with null. */
    focus(key, instant) { if (S.sel === key && !instant) return; S.sel = key; aim(instant); wake() },
    /** Width in px that the docked sheet covers on the right, so the terminal is framed beside it. */
    setSheet(px) { if (px === S.sheet) return; S.sheet = px; if (S.sel) aim(pt >= 1) },
    /** Shows a work's image on a terminal's screen. Does nothing until the room exists. */
    setScreen(key, src) { room?.setScreen(key, src); wake() },
    setScene,
    /** 'auto' starts at the best level (or at start, the level it settled on earlier in this session) and steps down if this machine cannot keep up; any other level is kept as chosen. */
    setQuality(level, start = null) {
      S.auto = level === 'auto'
      S.level = S.auto ? (Object.hasOwn(LEVELS, start ?? '') ? start : 'high') : level
      pace.reset()
      applyLevel()
      wake(3000)
      judge()
      onLevel?.(S.level)
    },
    /**
     * The resident is in the room, or is not. Sent away, she is let go of altogether (her model, her textures and
     * her programs), and the room is the quiet one it was without her; asked back, she is fetched again, from the
     * browser's cache, and comes in as she did at first: once the room has been on screen for a moment.
     */
    setResident(want) {
      want = !!want && !shoot
      if (want === wantCharacter) return
      wantCharacter = want
      if (!want) dismiss()
      roomFrames = 0
      wake()
    },
    /** The resident strolls from place to place, or keeps to the place she is at. */
    setStrolls(on) { strolls = !!on; character?.linger(!strolls); arriving?.linger(!strolls) },
    /** Stops drawing altogether (the still-image mode), or resumes it. The loaded space is kept, so coming back is immediate. */
    pause(on) { paused = on; held = true; if (on) hover(null); else wake() },
    /** Terminals react to the pointer only in the lobby view. */
    setPicking(on) { S.picking = on; if (!on) hover(null) },
    /** Lights a terminal up as the pointer does, for the keyboard: the key of the terminal whose sign has the focus, or null. */
    mark(key) { marked = key; light(); wake() },
    /** Lights the terminals up one after the other, from left to right, once: they are there to be chosen. */
    greet() { if (!showsRoom() || S.sel) return; S.greet = 0; wake(3000) },
    wake,
    get level() { return S.level },
    debug: { THREE, renderer, scene, camera, S, U, P, sight, get room() { return room }, get character() { return character }, get drawnPerSecond() { return perf.perSecond }, get owed() { return owed },
      /** Puts the camera somewhere else, to look at a part of the room closely (scripts only). */
      view(pos, look) { go(new THREE.Vector3(...pos), new THREE.Vector3(...look), true); wake() },
      /** Draws one frame `dt` seconds on, whatever the clock says: with the stage paused, a script can walk through a motion frame by frame. */
      draw(dt = 0) {
        U.uTime.value += dt
        cur.pos.copy(to.pos); cur.look.copy(to.look)
        camera.position.copy(cur.pos); camera.lookAt(cur.look); camera.updateMatrixWorld()
        if (showsRoom()) {
          room.update(dt, S)
          if (character?.shown && moveCharacter(dt, false)) renderer.shadowMap.needsUpdate = true
          room.renderReflection(cur.look)
        }
        composer.render(dt)
      } },
  }
  setSkyScene(S.scene)
  resize()
  applyTime(hour())
  const skyWarm = warm().then(() => { skyLive = true; wake() })
  report()
  requestAnimationFrame(tick)
  return stage
}
