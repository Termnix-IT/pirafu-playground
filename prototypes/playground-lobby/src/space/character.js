// The resident of the lobby: Wakaba Hiyori, a VRM model. Loads the web copy of the model (see
// prototypes/playground-character/tools/build-web.mjs), lights it as the room is lit, and moves it.
// Loaded only after the room is on screen, so the lobby never waits for her.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { P } from './sky.js'
import { createBody } from './body.js'
import { createRoam } from './roam.js'
import { createManner } from './manner.js'
import { DAIS, PLACES, groundAt } from './places.js'

const ASSETS = import.meta.env.BASE_URL + 'assets/character/'
const DEG = Math.PI / 180

// How the toon shading sits in the room's light.
// The model's own material (MToon) reads the sun and the lamps, but not the light of the sky that fills the
// room's shade: without it she would stand black against pale furniture. The sky's light is given to her as two
// colours, one from above and one from the floor, in the measure the room's own surfaces get it.
// sky / ground: gain on the light from above and from the floor; sun: gain on the sun and the lamps, which on a
// toon surface fall at full strength on everything turned to them; night: how far the whole figure is held back
// at night, when the room's exposure is raised and a lit figure would stand out like a lamp; tint: how much of
// the light's colour she takes on. At full tint the pink of the evening turned her mint hair grey: she takes the
// mood of the hour, and keeps her own colours.
// side: how much less of the sky's fill reaches the side of her that is turned away from the sun, by day: the
// furniture has a lit side and a shaded one, and without this she was lit alike from every side.
// rim: the light that catches her edges, seen against it. sun: from the sun while it stands low (morning and
// evening), in the sun's own colour; glow: from the lit edge of the dais behind her once the lamps are on, in
// `lamp`, the colour of the room's warm lamps; power: how thin the lit edge is; low: the sine of the sun's
// height between which the sun's rim fades out (it is gone by midday, when white clothes are bright enough).
// The rim takes the colour of the surface it falls on, so hair stays mint and nothing is pushed to white.
// fill: a soft light from the side she is looked at from. In the evening the sun stands behind her and at night
// there is none, and her face sank into the shade. It comes up as the lamps do (`from` and `full`: the lamps'
// strength, P.glow, at which it begins and is all there), so that by day nothing of it is left.
// dusk / dark: its colour and strength in the evening and at night.
const LIGHT = { sky: 0.62, ground: 0.5, sun: 0.86, night: 0.82, tint: 0.5, side: 0.16, rim: { sun: 1.9, glow: 0.9, lamp: '#ffdcb0', power: 2.6, low: [0.3, 0.72] }, fill: { from: 0.28, full: 0.58, dusk: ['#ffe3d2', 0.42], dark: ['#ffe2cc', 0.3] } }
// The soft dark patches under her on the floor, in the colour of the room's baked contact shading.
// foot / body: [radius in metres, depth]; a foot's patch fades as the foot leaves the floor (within `lift` metres).
const CONTACT = { foot: [0.18, 0.74], body: [0.52, 0.3], lift: 0.09, colour: [0.12, 0.13, 0.3] }

// Hair and drawstrings (the VRM's spring bones) lag behind whatever moves them, and by themselves they treat her
// own steady walk as a wind: at a stroll the long hair streamed out behind her. They are therefore worked out in
// a frame that travels with her. carry: the share of her travel the hair does not feel (the rest is the air she
// walks through); lag: seconds until a change of her speed reaches that frame, which is what lets the hair swing
// back as she sets off and forward as she stops.
const SPRING = { carry: 0.9, lag: 0.3 }
// Her eyelids. every: seconds between blinks, drawn evenly from the range; shut / open: seconds to close and to
// open again (lids fall faster than they rise); twice: the chance that a blink is followed at once by another;
// rest: seconds to close and to open when she shuts her eyes for a while (over a deep breath: see manner.js).
const BLINK = { every: [2.4, 6.8], shut: 0.065, open: 0.14, twice: 0.16, rest: [0.4, 0.55] }
// How her eyes go where she looks (where that is, and when it changes, is manner.js's). The eyes go first and at
// once, the head follows (see `look` in body.js), and the eyes come back as it arrives.
// eyes: the furthest the eyes themselves turn, in degrees; flick: the tiny restless shifts between changes, and
// `walking`: the same on her way; blink: a change of view by more than this many degrees comes with a blink.
const GAZE = { eyes: [13, 8], flick: [1.6, 1.0], walking: [4, 2.5], blink: 14 }
// The ball she is taken to fill when it is decided whether she is in the picture: its middle above the point she
// stands on, and its radius, in metres. A skinned figure keeps the bounds of the pose it was made in, which are
// of no use once she walks; this ball holds her in every pose she takes (scripts/check.mjs measures it).
const BOUNDS = { y: 0.8, r: 1.25 }
// What she is taken to be doing when she does not go about by herself: simply standing, at her place before the dais.
const STANDS = { act: 'idle', at: 'home', n: 0, going: null }
const HEMI_PARS = /* glsl */ `
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
uniform float uDirectGain;
uniform float uLightTint;
uniform vec3 uSunSide;
uniform vec3 uRimSun;
uniform vec3 uRimSunDir;
uniform vec3 uRimGlow;
uniform vec3 uRimGlowDir;
uniform float uRimPower;
uniform vec3 uFill;
vec3 lobbyTint( vec3 c ) { return mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, uLightTint ); }
`

/**
 * @param {object} o
 * @param {THREE.WebGLRenderer} o.renderer
 * @param {THREE.Object3D} o.parent what she is added to once she is ready to be drawn
 * @param {(loaded: number, total: number) => void} [o.onProgress]
 * @param {boolean} [o.roams] whether she goes about the room by herself at all; otherwise she stands before the
 *   dais (for the tools that move her)
 * @param {boolean} [o.lingers] she keeps to the place she is found at: the visitor has turned her strolls off
 * @param {number} [o.seed] the same seed gives the same strolls again
 */
export async function createCharacter({ renderer, parent, onProgress, roams = true, lingers = false, seed }) {
  const loader = new GLTFLoader()
  loader.register((parser) => new VRMLoaderPlugin(parser))
  const gltf = await loader.loadAsync(ASSETS + 'hiyori.vrm', (e) => onProgress?.(e.loaded, e.lengthComputable ? e.total : 0))
  const vrm = gltf.userData.vrm
  if (!vrm) throw new Error('character: the file is not a VRM')
  // A picture of hers that could not be read is left out by the loader, and she would be drawn without it: her
  // hair or her face in plain white. She is not shown so; what was read of her is let go of.
  const pictures = await gltf.parser.getDependencies('texture')
  if (pictures.some((picture) => !picture?.image)) {
    for (const picture of pictures) { picture?.image?.close?.(); picture?.dispose() }
    throw new Error('character: one of her textures could not be read')
  }
  VRMUtils.removeUnnecessaryVertices(gltf.scene)
  VRMUtils.combineSkeletons(gltf.scene)

  const figure = new THREE.Group()       // her place on the floor and the way she faces
  figure.name = 'Character'
  figure.add(vrm.scene)

  // ---------- materials
  const uSky = { value: new THREE.Color() }
  const uGround = { value: new THREE.Color() }
  const uGain = { value: 1 }
  const uTint = { value: LIGHT.tint }
  const uSide = { value: new THREE.Vector3() }
  const uRimSun = { value: new THREE.Color(0, 0, 0) }, uRimSunDir = { value: new THREE.Vector3(0, 1, 0) }
  const uRimGlow = { value: new THREE.Color(0, 0, 0) }, uRimGlowDir = { value: new THREE.Vector3(0, 0, -1) }
  const uRimPower = { value: LIGHT.rim.power }
  const uFill = { value: new THREE.Color(0, 0, 0) }
  const maxAniso = renderer.capabilities.getMaxAnisotropy()
  const materials = new Set()
  figure.updateWorldMatrix(true, true)
  const middle = new THREE.Vector3()
  vrm.scene.traverse((o) => {
    if (!o.isMesh) return
    o.castShadow = true
    o.receiveShadow = true
    // A skinned mesh keeps the bounds of its rest pose: with her arms down and walking she would be left out
    // wrongly. Each is given the ball that holds the whole of her instead (BOUNDS), so that she is not drawn where
    // the camera, the floor's mirror image or the sun's shadow cannot see her. (A mesh that hangs on a bone moves
    // with it, and is always drawn.)
    if (o.isSkinnedMesh) o.boundingSphere = new THREE.Sphere(o.worldToLocal(figure.localToWorld(middle.set(0, BOUNDS.y, 0))).clone(), BOUNDS.r)
    else o.frustumCulled = false
    // Which bones a vertex hangs on is held in the file as whole numbers, as glTF asks. Handed to the graphics card
    // so, Chrome on Windows builds her programs a second time for them at the moment she is first drawn, which held
    // the page up for a quarter of a second on a first visit (measured: 30 to 70 ms a program, 3 to 8 ms as below).
    // They are handed over as the fractions the shader reads them as anyway.
    if (o.isSkinnedMesh) {
      const joints = o.geometry.getAttribute('skinIndex')
      if (joints && !(joints.array instanceof Float32Array) && !joints.isInterleavedBufferAttribute) o.geometry.setAttribute('skinIndex', new THREE.Float32BufferAttribute(Float32Array.from(joints.array), joints.itemSize))
    }
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m)
  })
  // her textures: the stage sends them to the graphics card before she is shown, one in a frame
  const textures = new Set()
  for (const m of materials) {
    for (const key of ['map', 'shadeMultiplyTexture']) if (m[key]) m[key].anisotropy = Math.min(4, maxAniso)
    for (const u of Object.values(m.uniforms)) if (u?.value?.isTexture && u.value.image) textures.add(u.value)
    m.uniforms.uSkyLight = uSky
    m.uniforms.uGroundLight = uGround
    m.uniforms.uDirectGain = uGain
    m.uniforms.uLightTint = uTint
    Object.assign(m.uniforms, { uSunSide: uSide, uRimSun, uRimSunDir, uRimGlow, uRimGlowDir, uRimPower, uFill })
    const own = m.onBeforeCompile
    const key = m.customProgramCacheKey
    m.customProgramCacheKey = () => key.call(m) + ',lobby-light'
    m.onBeforeCompile = (shader, r) => {
      own.call(m, shader, r)
      // each change is the line it replaces, and what it becomes
      const changes = [
        ['#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + HEMI_PARS],
        // the sky's fill: from above and from the floor, by the way the surface faces in the world, and less of it
        // on the side turned away from the sun; and the soft light from where she is looked at (a little from above)
        ['vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', `vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
    { vec3 lobbyN = inverseTransformDirection( normal, viewMatrix ); float up = lobbyN.y * 0.5 + 0.5;
      irradiance += lobbyTint( mix( uGroundLight, uSkyLight, up ) ) * ( 1.0 + min( 0.0, dot( lobbyN, uSunSide ) ) );
      irradiance += uFill * smoothstep( -0.35, 0.9, dot( normal, vec3( 0.0, 0.26, 0.966 ) ) ); }`],
        ['reflectedLight.directDiffuse += getDiffuse( material, shading, directLight.color );', 'reflectedLight.directDiffuse += getDiffuse( material, shading, lobbyTint( directLight.color ) ) * uDirectGain;'],
        // the rim: on the edges that are turned to the low sun, or to the glow of the dais
        ['col += rimMix * rim;', `col += rimMix * rim;
    { vec3 lobbyN = inverseTransformDirection( normal, viewMatrix ); float edge = pow( saturate( 1.0 - dot( viewDir, normal ) ), uRimPower );
      col += diffuseColor.rgb * edge * ( uRimSun * saturate( dot( lobbyN, uRimSunDir ) * 0.7 + 0.3 ) + uRimGlow * saturate( dot( lobbyN, uRimGlowDir ) * 0.7 + 0.3 ) ); }`],
      ]
      const missing = changes.filter(([from]) => !shader.fragmentShader.includes(from))
      if (missing.length) { console.error('character: the toon shader is not the one the room light was written for; she keeps its stock lighting'); return }
      for (const [from, to] of changes) shader.fragmentShader = shader.fragmentShader.replace(from, to)
    }
    m.needsUpdate = true
  }

  // ---------- contact shading on the floor
  const patchGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const makePatch = ([radius]) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uDepth: { value: 0 }, uColour: { value: new THREE.Color(...CONTACT.colour) } },
      vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      // multiplied onto the floor: white where nothing is shaded, the colour of the contact shading in the middle
      fragmentShader: 'uniform float uDepth;uniform vec3 uColour;varying vec2 vUv;void main(){float d=length(vUv-.5)*2.;float a=smoothstep(1.,0.,d);a*=a*uDepth;gl_FragColor=vec4(mix(vec3(1.),uColour,a),1.);}',
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })
    const mesh = new THREE.Mesh(patchGeo, mat)
    mesh.scale.setScalar(radius * 2)
    mesh.renderOrder = 1
    mesh.name = 'CharacterContact'
    return mesh
  }
  const patches = { left: makePatch(CONTACT.foot), right: makePatch(CONTACT.foot), body: makePatch(CONTACT.body) }
  const contact = new THREE.Group()
  contact.add(patches.left, patches.right, patches.body)

  // She is found at one of her places, in the middle of something, and from there she goes about the room as she
  // likes (roam.js puts her there). If she does not go about, she stands at her place before the dais.
  const body = createBody(vrm, figure, { ground: groundAt })
  const roam = roams ? createRoam(body, { seed }) : null
  if (!roam) body.standAt(PLACES.home.x, PLACES.home.z, PLACES.home.face * DEG)
  roam?.linger(lingers)

  // ---------- the frame her hair is worked out in
  const drift = new THREE.Object3D()
  const travel = { x: 0, z: 0, vx: 0, vz: 0, set: false }
  for (const joint of vrm.springBoneManager?.joints ?? []) joint.center = drift
  vrm.springBoneManager?.setInitState()
  function carry(dt) {
    const p = figure.position
    const jumped = !travel.set || Math.hypot(p.x - travel.x, p.z - travel.z) > 0.5
    if (jumped || dt <= 0) {
      if (jumped) { drift.position.set(p.x, 0, p.z); travel.vx = travel.vz = 0; drift.updateMatrixWorld(true); vrm.springBoneManager?.reset() }
    } else {
      const k = 1 - Math.exp(-dt / SPRING.lag)
      travel.vx += ((p.x - travel.x) / dt - travel.vx) * k
      travel.vz += ((p.z - travel.z) / dt - travel.vz) * k
      drift.position.x += travel.vx * SPRING.carry * dt
      drift.position.z += travel.vz * SPRING.carry * dt
      drift.updateMatrixWorld(true)
    }
    travel.x = p.x; travel.z = p.z; travel.set = true
  }

  // ---------- her face: the eyelids and the eyes
  const between = ([a, b]) => a + Math.random() * (b - a)
  const spread = (a) => (Math.random() * 2 - 1) * a
  const lids = { wait: between(BLINK.every), t: -1, hold: false, held: 0 }
  const eyes = { yaw: 0, pitch: 0, flickYaw: 0, flickPitch: 0, flick: 0.6, nowYaw: 0, nowPitch: 0 }
  const blink = () => { if (lids.t < 0) lids.t = 0 }
  /** Turns her eyes and her head: radians from straight ahead of her body, to her left and downward. */
  function see(yaw, pitch) {
    // a real change of view comes with a blink
    if (Math.abs(yaw - eyes.yaw) > GAZE.blink * DEG) blink()
    eyes.yaw = yaw; eyes.pitch = pitch
    body.look(yaw, pitch)
  }
  // what she does while she stands: where she looks, how she holds herself, the small things now and then
  const manner = createManner(body, { seed: roam?.seed, see, shut: (on) => { lids.hold = on } })
  function live(dt, quiet) {
    // eyelids: blinks, and her eyes shut for a while when she is asked to
    lids.wait -= dt
    if (lids.wait <= 0 && lids.t < 0) lids.t = 0
    let shut = 0
    if (lids.t >= 0) {
      lids.t += dt
      shut = lids.t < BLINK.shut ? lids.t / BLINK.shut : Math.max(0, 1 - (lids.t - BLINK.shut) / BLINK.open)
      shut = shut * shut * (3 - 2 * shut)
      if (lids.t >= BLINK.shut + BLINK.open) { lids.t = -1; lids.wait = Math.random() < BLINK.twice ? 0.09 : between(BLINK.every) }
    }
    // (kept still in the middle of something she shut her eyes over, she opens them, and does not shut them over
    // what is left of it when she goes on: she is not left standing blind)
    if (quiet) lids.hold = false
    lids.held = Math.min(1, Math.max(0, lids.held + (lids.hold ? dt / BLINK.rest[0] : -dt / BLINK.rest[1])))
    vrm.expressionManager?.setValue('blink', Math.max(shut, lids.held * lids.held * (3 - 2 * lids.held)))

    if (quiet) return   // her eyes stay where they are
    // where she looks is set by what she is doing (`see`); on her way she looks where she is going
    if (body.moving && (eyes.yaw || eyes.pitch)) { eyes.yaw = eyes.pitch = 0; body.look(0, 0) }
    eyes.flick -= dt
    if (eyes.flick <= 0) {
      eyes.flick = 0.35 + Math.random() * 1.6
      const [a, b] = body.moving ? GAZE.walking : GAZE.flick
      eyes.flickYaw = spread(a) * DEG; eyes.flickPitch = spread(b) * DEG
    }
    // the eyes take what the head has not turned yet, within what eyes can do; they move in a jump, not a glide
    const head = body.gaze
    const wantYaw = Math.max(-GAZE.eyes[0] * DEG, Math.min(GAZE.eyes[0] * DEG, eyes.yaw - head.yaw + eyes.flickYaw))
    const wantPitch = Math.max(-GAZE.eyes[1] * DEG, Math.min(GAZE.eyes[1] * DEG, eyes.pitch - head.pitch + eyes.flickPitch))
    const k = 1 - Math.exp(-dt * 28)
    eyes.nowYaw += (wantYaw - eyes.nowYaw) * k
    eyes.nowPitch += (wantPitch - eyes.nowPitch) * k
    if (vrm.lookAt) { vrm.lookAt.yaw = eyes.nowYaw / DEG; vrm.lookAt.pitch = eyes.nowPitch / DEG }
  }

  const sky = new THREE.Color(), ground = new THREE.Color(), tmp = new THREE.Color(), lamp = new THREE.Color(LIGHT.rim.lamp), dark = new THREE.Color()
  function light() {
    // What the room's surfaces get from the sky is the sky's own picture; here it is its two ends. From above:
    // the zenith and the horizon. From below: the pale floor, lit by the sun and the sky (uBounce in the room).
    const day = 1 - P.night
    sky.copy(P.zen).lerp(P.hor, 0.55).lerp(P.wh, 0.35 * day)
    const bounce = 0.3 + 0.62 * Math.min(1, P.sunI / 3.4) * Math.sqrt(Math.max(0, Math.sin(P.elevation ?? 0)))
    ground.copy(P.wh).lerp(P.sun, 0.3).multiplyScalar(bounce)
    const hold = 1 - (1 - LIGHT.night) * P.night
    uSky.value.copy(sky).multiplyScalar(Math.PI * LIGHT.sky * P.envI * hold)
    uGround.value.copy(ground).multiplyScalar(Math.PI * LIGHT.ground * P.envI * hold)
    uGain.value = LIGHT.sun * hold
    uTint.value = LIGHT.tint
    // the shaded side: away from where the sun stands, by day
    const strength = Math.min(1, P.sunI / 3.4), flat = Math.hypot(P.sunDir.x, P.sunDir.z) || 1
    uSide.value.set(P.sunDir.x / flat, 0, P.sunDir.z / flat).multiplyScalar(LIGHT.side * strength * (1 - P.night))
    // the rim of the low sun, and at night that of the dais, which lies between her and the middle of the room
    const height = Math.sin(P.elevation ?? 0), [lo, hi] = LIGHT.rim.low
    const low = 1 - Math.min(1, Math.max(0, (height - lo) / (hi - lo))) ** 2
    uRimSun.value.copy(P.sun).multiplyScalar(LIGHT.rim.sun * low * strength * (P.sunUp ? 1 : 0) * hold)
    uRimSunDir.value.copy(P.sunDir)
    const at = body.hips(v)
    uRimGlowDir.value.set(DAIS.x - at.x, 0, DAIS.z - at.z).normalize().setY(-0.35).normalize()
    uRimGlow.value.copy(lamp).multiplyScalar(LIGHT.rim.glow * Math.max(0, (P.glow - 0.38) / 0.62) * hold)
    const { from, full, dusk, dark: late } = LIGHT.fill
    uFill.value.set(dusk[0]).lerp(dark.set(late[0]), P.night).multiplyScalar(Math.PI * (dusk[1] + (late[1] - dusk[1]) * P.night) * Math.min(1, Math.max(0, (P.glow - from) / (full - from))) * hold)
    for (const p of Object.values(patches)) p.material.uniforms.uColour.value.copy(tmp.setRGB(...CONTACT.colour)).lerp(P.fs, 0.25)
  }

  const v = new THREE.Vector3()
  /**
   * @param {number} dt seconds since the last frame
   * @param {object} state the stage's state
   * @param {boolean} [calm] motion is to be reduced: standing, she keeps the pose she has and only blinks (no
   *   shifting of weight, no breath, no turning of the head, no swinging hair). On her way somewhere, she stops
   *   within a step or two, and sets off on no other walk.
   * @param {object} [sight] the line from the camera to the screen of an opened terminal (see roam.js)
   */
  function update(dt, state, calm = false, sight = null) {
    const quiet = calm && !body.moving
    const step = quiet ? 0 : dt
    roam?.update(step, sight, calm)
    manner.update(step, roam ? roam.doing : STANDS)
    body.update(step, state)
    carry(step)
    if (dt > 0) live(dt, quiet)
    vrm.update(step)
    light()
    // the patches lie on the floor under her feet and under her hips
    let low = Infinity, high = -Infinity
    for (const side of ['left', 'right']) {
      const foot = body.foot(side, v), floor = groundAt(foot.x, foot.z)
      patches[side].position.set(foot.x, floor + 0.004, foot.z)
      patches[side].material.uniforms.uDepth.value = CONTACT.foot[1] * (1 - Math.min(1, Math.max(0, foot.y - floor - body.ankle) / CONTACT.lift))
      low = Math.min(low, floor); high = Math.max(high, floor)
    }
    // the wide patch is flat: on the steps of the dais, where it would hang over the step below, it is left out
    const hips = body.hips(v), level = groundAt(hips.x, hips.z)
    const even = low === high && low === level ? 1 : 0
    patches.body.position.set(hips.x, level + 0.003, hips.z)
    patches.body.material.uniforms.uDepth.value += (CONTACT.body[1] * even - patches.body.material.uniforms.uDepth.value) * Math.min(1, dt * 6 + (dt > 0 ? 0 : 1))
  }

  let shown = false, gone = false
  const kept = []
  const character = {
    object: figure,
    contact,
    vrm,
    body,
    roam,
    manner,
    update,
    /** Puts her into the room, or takes her out. */
    show(on) {
      if (on === shown) return
      shown = on
      if (on) parent.add(figure, contact); else parent.remove(figure, contact)
    },
    get shown() { return shown },
    textures: [...textures],
    /** Things that are to be let go of when she is (anything with a `dispose`). */
    keep(things) { kept.push(...things) },
    /** Her strolls are turned off (she keeps to the place she is at), or on again. */
    linger(on) { roam?.linger(on) },
    /** She is let go of, with all she holds on the graphics card. (Once: asked again, nothing is done.) */
    dispose() {
      if (gone) return
      gone = true
      character.show(false)
      VRMUtils.deepDispose(vrm.scene)
      patchGeo.dispose()
      for (const p of Object.values(patches)) p.material.dispose()
      for (const thing of kept.splice(0)) thing.dispose()
      // the pictures her textures were made of are let go of now, not whenever the browser gets round to it:
      // turned off and on a few times, she would otherwise hold a few of each for a while
      for (const image of new Set([...textures].map((t) => t.image))) image?.close?.()
    },
    blink,
    LIGHT, CONTACT, SPRING, BLINK, GAZE, BOUNDS,
  }
  return character
}
