// The room: loads the web copy of the GLB (scripts/optimize-space.mjs) and gives it light, reflection and screens.
// Taken from prototypes/playground-3d/src/room.js and changed where the lobby needed it to load and draw faster:
//   - the floor's mirror image is cut at the floor by the mirror camera's own near plane, not by a clipping
//     plane. A clipping plane made three.js build a second copy of every shader program.
//   - the lamps keep their place in the light list by day (at zero strength) instead of being switched off,
//     so nothing is recompiled when evening comes.
//   - a terminal's screen shows the work's key visual alone; words about the work belong to the web UI.
//   - how much is drawn follows a quality level (see QUALITY).
// Loaded only when the room is wanted, so phones and the still-image mode never download it.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { U, P, SKY_GLSL, createDome } from './sky.js'

const ASSETS = import.meta.env.BASE_URL + 'assets/'
// Extent of the floor mesh in three.js coordinates, used to look up its AO map (see build_scene.py: FX, FY0, FY1).
const FLOOR = { x0: -9.1, x1: 9.1, z0: -25, z1: 13 }
// The floor's inlay, in three.js coordinates: a ring of radius r about the dais (see build_scene.py: DAIS).
const INLAY = { x: 1.1, z: -0.8, r: 3.42 }
// Balance between the sun and the sky's fill light. A lower fill keeps shade readable instead of washing it out.
const SUN_GAIN = 0.8
const ENV_GAIN = 0.95

// What each quality level draws. `reflection` is the size of the floor's mirror image relative to the screen,
// `shadow` the size of the sun's shadow map, `refraction` whether glass bends what is behind it (an extra pass
// over the room), `clouds` whether the clouds shade themselves.
export const QUALITY = {
  high: { reflection: 0.5, shadow: 2048, refraction: true, clouds: true },
  standard: { reflection: 0.4, shadow: 2048, refraction: true, clouds: true },
  low: { reflection: 0.3, shadow: 1024, refraction: false, clouds: false },
}

// Shadows are soft, and take their colour and depth from the hour (the keys `fs` and `shI` in sky.js).
// soft: the radius of the blur in metres, measured across the sun's rays: an edge is twice that wide. On the floor
// it is that wide across the sun's direction and longer along it the lower the sun stands, as a real penumbra is.
// The filter is sized in metres, not in texels of the shadow map, so an edge is as wide at every quality level,
// and a soft edge needs no finer map than 2048.
// taps: how often the filter reads the map for one pixel; deep: the colour of the baked contact shading under
// furniture (a blue violet rather than grey); fill: strength of a flat light in the shade colour of the hour,
// which tints the shadows on desks and cushions.
const SHADOW = { soft: 0.12, taps: 16, deep: [0.12, 0.13, 0.3], fill: 0.1 }
// A screen's picture and the light it sheds are set apart. day / night: what a white screen sends into the tone
// mapping at noon and at night. The tone mapping starts to press light colours together at about 0.8 and
// presses harder the higher the value: at these levels white still comes out a little under white with the
// colours beside it apart, while a level well above 1 (what the exposure of the night made of a screen that
// was not held back) comes out as one white. adapt: how much further a bright picture is dimmed at night; light: strength of the screen's light
// on its desk, [by day, added at night]; out / drop: where that light sits, metres in front of the screen and
// below its middle, so that it falls on the desk and not on the bezel.
const SCREEN = { day: 0.91, night: 0.98, adapt: 0.12, light: [0.2, 0.75], out: 0.85, drop: 0.14 }
// What a terminal does while it is chosen (the pointer is on it, or the keyboard, or its page is open).
// light: added to the light on its desk, [by day, at night], so that it is seen in full daylight too; screen: gain
// on its picture; sign: added to the light in the board of its signpost; lift: how far the signpost rises, in
// metres (not where motion is reduced); rate: how fast all of it comes and goes.
// greet: once, on a first visit, the terminals do the same one after the other: seconds from one to the next, and
// how long each takes.
const CHOSEN = { light: [1.7, 1.5], screen: 1.07, sign: [0.42, 0.2], lift: 0.07, rate: 11, greet: [0.32, 0.95] }
{
  // three.js softens a shadow with 5 readings of the map, which breaks an edge this wide into grain: its filter
  // is made to read the map SHADOW.taps times instead. Should a later three.js word the filter differently, the
  // stock one stays in place (grainier, but whole) and the console says so; scripts/check.mjs fails on that line.
  const stock = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
  if (stock.test(chunk)) {
    THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(stock, `shadow = 0.0;
				for ( int i = 0; i < ${SHADOW.taps}; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, ${SHADOW.taps}, phi ) * radius, shadowCoord.z ) );
				shadow /= ${SHADOW.taps}.0;`)
  } else console.error('room: the shadow filter of three.js is not the one the soft shadows were written for; shadows keep the stock filter')
}

function mixHex(a, b, t) {
  const ca = new THREE.Color(a), cb = new THREE.Color(b)
  return '#' + ca.lerp(cb, t).getHexString()
}

/**
 * @param {object} o
 * @param {(loaded: number, total: number) => void} [o.onProgress] bytes of the model received; total is 0 when the server does not say
 */
export async function createRoom({ renderer, scene, camera, works, order, onProgress }) {
  const loader = new GLTFLoader()
  const tex = new THREE.TextureLoader()
  // Colour textures come as files of their own (see scripts/optimize-space.mjs). Their names are listed beside
  // the model, so they are fetched while the model is still coming in.
  const loadMaps = (files) => Promise.all(files.map(async (file) => [file, await tex.loadAsync(ASSETS + file)]))
  const listed = fetch(ASSETS + 'space-textures.json').then((r) => (r.ok ? r.json() : [])).catch(() => []).then(loadMaps)
  const [gltf, aoRoom, aoTerms, aoFloor, early] = await Promise.all([
    loader.loadAsync(ASSETS + 'space.glb', (e) => onProgress?.(e.loaded, e.lengthComputable ? e.total : 0)),
    tex.loadAsync(ASSETS + 'ao_room.webp'),
    tex.loadAsync(ASSETS + 'ao_terms.webp'),
    tex.loadAsync(ASSETS + 'ao_floor.webp'),
    listed,
  ])
  for (const t of [aoRoom, aoTerms]) { t.flipY = false; t.channel = 1 }   // glTF UV convention, second UV set
  const maxAniso = renderer.capabilities.getMaxAnisotropy()
  aoFloor.anisotropy = Math.min(8, maxAniso)
  // Each material names its texture; they are put back here: the wood grain and the painted surfaces of
  // generated assets. A texture the list did not name is fetched now.
  const mapped = new Map()
  gltf.scene.traverse((o) => { if (o.isMesh && o.material.userData.map) mapped.set(o.material, o.material.userData.map) })
  const maps = new Map(early)
  for (const entry of await loadMaps([...new Set(mapped.values())].filter((file) => !maps.has(file)))) maps.set(...entry)
  for (const t of maps.values()) { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, maxAniso) }
  for (const [material, file] of mapped) { material.map = maps.get(file); material.needsUpdate = true }

  const room = new THREE.Group()
  room.add(gltf.scene)
  scene.add(room)

  // ---------- environment light from the live sky ----------
  const skyScene = new THREE.Scene()
  skyScene.add(createDome())
  const cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType })
  const cubeCam = new THREE.CubeCamera(0.1, 10, cubeRT)
  const pmrem = new THREE.PMREMGenerator(renderer)
  let envRT = null
  let envStamp = { hour: -99, scene: -1, at: 0 }
  function updateEnv(now, sceneIndex, force) {
    if (!force && now - envStamp.at < 0.3) return
    if (!force && Math.abs(P.hour - envStamp.hour) < 0.04 && envStamp.scene === sceneIndex) return
    const detail = U.uDetail.value, fog = U.uFog.value
    U.uEnv.value = 1; U.uDetail.value = 0; U.uFog.value = 0
    cubeCam.update(renderer, skyScene)
    U.uEnv.value = 0; U.uDetail.value = detail; U.uFog.value = fog
    const next = pmrem.fromCubemap(cubeRT.texture)
    scene.environment = next.texture
    if (envRT) envRT.dispose()
    envRT = next
    envStamp = { hour: P.hour, scene: sceneIndex, at: now }
  }

  // ---------- floor: pearl-white glazed ceramic with a softened planar reflection ----------
  const reflRT = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  const uRes = { value: new THREE.Vector2(1, 1) }
  const uDirect = { value: new THREE.Vector2(0.5, 1) }
  // x: the share of the sun that reaches the shade; the colour a shadow lays over the floor; the colour of the contact shading
  const uShadow = { value: new THREE.Vector2(0, 0) }
  const uShade = { value: new THREE.Color(0.7, 0.79, 0.95) }
  const uDeep = { value: new THREE.Color(...SHADOW.deep) }
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xe6e2dc, roughness: 0.3, metalness: 0, envMapIntensity: 0.2 })
  floorMat.onBeforeCompile = (sh) => {
    sh.uniforms.tRefl = { value: reflRT.texture }
    sh.uniforms.tAO = { value: aoFloor }
    sh.uniforms.uRes = uRes
    sh.uniforms.uDirect = uDirect
    sh.uniforms.uShadow = uShadow
    sh.uniforms.uShade = uShade
    sh.uniforms.uDeep = uDeep
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(position,1.)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tRefl;uniform sampler2D tAO;uniform vec2 uRes;uniform vec2 uDirect;uniform vec2 uShadow;uniform vec3 uShade;uniform vec3 uDeep;varying vec3 vWP;')
      .replace('#include <opaque_fragment>', /* glsl */ `
        vec2 suv=gl_FragCoord.xy/uRes;suv.y=1.-suv.y;
        // stone slabs: fine joints that fade with distance
        vec2 tg=vWP.xz/vec2(1.2,2.4);vec2 gw=max(fwidth(tg),vec2(1e-4));vec2 gl2=abs(fract(tg-.5)-.5)/gw;
        float line=(1.-clamp(min(gl2.x,gl2.y),0.,1.))*clamp(1.-length(vViewPosition)/34.,0.,1.);
        float ndv=clamp(dot(normalize(vViewPosition),normal),0.,1.);
        float fr=mix(.08,.7,pow(1.-ndv,2.6));
        // a satin glaze: the mirror image is spread, more along the line of sight than across it
        vec2 px=3.2/uRes;
        vec3 rf=(texture2D(tRefl,suv).rgb*2.+texture2D(tRefl,suv+vec2(px.x*2.,0.)).rgb+texture2D(tRefl,suv-vec2(px.x*2.,0.)).rgb
          +texture2D(tRefl,suv+vec2(0.,px.y*3.)).rgb+texture2D(tRefl,suv-vec2(0.,px.y*3.)).rgb
          +texture2D(tRefl,suv+px*vec2(1.4,1.6)).rgb+texture2D(tRefl,suv+px*vec2(-1.4,1.6)).rgb
          +texture2D(tRefl,suv+px*vec2(1.4,-1.6)).rgb+texture2D(tRefl,suv+px*vec2(-1.4,-1.6)).rgb)/10.;
        // inlay: a gold ring round the dais and a small compass star on the side the lobby looks from
        vec2 dp=vWP.xz-vec2(${INLAY.x.toFixed(2)},${INLAY.z.toFixed(2)});float dr=length(dp);
        float ringW=max(.011,fwidth(dr)*.55);
        float gold=1.-smoothstep(ringW,ringW+max(fwidth(dr),1e-4),abs(dr-${INLAY.r.toFixed(2)}));
        vec2 sp=dp-vec2(0.,${INLAY.r.toFixed(2)});vec2 sa=abs(sp)*vec2(1.,.74);
        float sd=pow(sa.x,.6)+pow(sa.y,.6)-pow(.2,.6);
        gold=max(gold,1.-smoothstep(0.,max(fwidth(sd),1e-4)*1.5,sd));
        for(int i=0;i<2;i++){
          vec2 rd=normalize(vec2(i==0?-.62:.62,.78));vec2 rp=sp-rd*.3;
          float along=clamp(dot(rp,rd),0.,.2);float dl=length(rp-rd*along);
          gold=max(gold,1.-smoothstep(.009,.009+max(fwidth(dl),1e-4),dl));
        }
        float teal=0.;
        for(int i=0;i<3;i++){
          vec2 tp=sp-(i==2?vec2(0.,.46):vec2(i==0?-.62:.62,-.056));
          float td=abs(tp.x)+abs(tp.y)*.7-.05;
          teal=max(teal,1.-smoothstep(0.,max(fwidth(td),1e-4)*1.5,td));
        }
        // baked contact shading under the furniture, and the sun's shadow kept visible in the reflection
        float ao=texture2D(tAO,vec2((vWP.x-(${FLOOR.x0.toFixed(1)}))/${(FLOOR.x1 - FLOOR.x0).toFixed(1)},(${FLOOR.z1.toFixed(1)}-vWP.z)/${(FLOOR.z1 - FLOOR.z0).toFixed(1)})).r;
        float shd=clamp(dot(reflectedLight.directDiffuse,vec3(.3,.5,.2))/max(uDirect.x,1e-3),0.,1.);
        shd=clamp((shd-uShadow.x)/max(1.-uShadow.x,1e-3),0.,1.);
        vec3 shc=mix(vec3(1.),mix(uShade,vec3(1.),shd),uDirect.y);
        vec3 base=outgoingLight;
        outgoingLight=mix(base*(1.-line*.12),rf*(1.-line*.05),fr);
        outgoingLight=mix(outgoingLight,vec3(.92,.7,.34)*(base*.55+rf*.75),gold);
        outgoingLight=mix(outgoingLight,vec3(.2,.66,.62)*(base*.9+rf*.25),teal);
        outgoingLight*=shc*mix(uDeep,vec3(1.),ao);
        #include <opaque_fragment>`)
  }

  // ---------- glazing: thin panes that catch the sky at glancing angles ----------
  const vaultMat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vN;varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: SKY_GLSL + /* glsl */ `
varying vec3 vN;varying vec3 vW;
void main(){
  vec3 n=normalize(vN);vec3 v=normalize(cameraPosition-vW);float nv=dot(n,v);
  float f=pow(1.-abs(nv),3.);
  vec3 r=reflect(-v,n*sign(nv));r.y=abs(r.y);
  vec3 c=mix(uWhite,skyBase(normalize(r)),.6);
  gl_FragColor=vec4(c,clamp(.01+f*.2,0.,1.));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  })

  // ---------- materials from the GLB ----------
  const emit = { cool: [], warm: [], core: [], sign: {} }
  const glassMats = []
  const cloneCache = new Map()
  const screens = {}
  const top = (o) => { let p = o; while (p.parent && p.parent !== gltf.scene) p = p.parent; return p.name }
  function withAO(material, map) {
    const key = material.uuid + map.uuid
    if (!cloneCache.has(key)) {
      const m = material.clone()
      m.aoMap = map
      // generated assets carry their own painted shading; the baked AO only grounds them
      m.aoMapIntensity = material.name.startsWith('Gen_') ? 0.45 : 1.0
      cloneCache.set(key, m)
    }
    return cloneCache.get(key)
  }
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return
    const group = top(o)
    const name = o.material.name
    o.castShadow = true
    o.receiveShadow = true
    const termKey = name.includes('_') ? name.split('_')[1] : null
    const work = termKey && works[termKey]
    // cloth sheen is a faint effect on a few cushions; without it they share the program of the other surfaces
    if (o.material.sheen) o.material.sheen = 0
    if (group === 'Floor') {
      o.material = floorMat
      o.castShadow = false
    } else if (group === 'VaultGlass') {
      o.material = vaultMat
      o.castShadow = false
      o.receiveShadow = false
      o.renderOrder = 2
    } else if (group.startsWith('Screen_')) {
      screens[group.slice(7)] = o
      o.castShadow = false
      o.receiveShadow = false
    } else if (group === 'GlassSolid') {
      const m = o.material
      o.castShadow = false
      if (name.startsWith('GlassTint') && work) {
        m.color.set(mixHex(work.color, '#ffffff', 0.72))
        m.attenuationColor = new THREE.Color(mixHex(work.color, '#ffffff', 0.35))
        m.attenuationDistance = 0.25
        m.roughness = 0.34
        m.thickness = 0.05
      } else if (name === 'GlassFrost') {
        m.roughness = 0.5
        m.thickness = 0.03
      } else if (name.startsWith('BookGlass')) {
        m.attenuationColor = m.color.clone()
        m.attenuationDistance = 0.06
        // (light goes through several centimetres of it, which deepens its colour well past the one it is given)
        m.userData.plain = [new THREE.Color(...m.color.toArray().map((c) => c ** 2.6)), 0.84]
        m.color.set('#ffffff')
        m.thickness = 0.03
      } else {
        m.thickness = 0.06
      }
      m.envMapIntensity = 1.4
      // how it is painted where glass does not bend what is behind it (QUALITY.refraction): the colour that it
      // otherwise takes from the light going through it, and how much of what is behind it shows
      m.userData.clear = m.color.clone()
      m.userData.plain ??= [m.color.clone(), 0.32]
      glassMats.push(m)
    } else if (group === 'Emitters') {
      o.castShadow = false
      const m = o.material
      if (name === 'EmitCool') emit.cool.push(m)
      else if (name === 'EmitWarm') emit.warm.push(m)
      else {
        if (work) m.emissive.set(mixHex(work.color, '#ffffff', 0.25))
        m.userData.on = !!(work && work.title)
        emit.core.push(m)
      }
    } else if (group === 'Curtain') {
      const m = o.material
      o.castShadow = false
      m.transparent = true
      m.opacity = 0.5
      m.depthWrite = false
      m.side = THREE.DoubleSide
      m.roughness = 0.85
      m.emissive = new THREE.Color('#ffffff')
      m.emissiveIntensity = 0.12        // sheer cloth lets some light through
      o.renderOrder = 3
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = U.uTime
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ck=1.-uv.y;transformed+=normal*(sin(uTime*.42+position.z*.9+position.y*.5)*.07+sin(uTime*.23+position.z*2.3)*.03)*ck*ck;')
      }
    } else if (group === 'Structure') {
      if (name === 'WhiteSteel') o.material.clearcoat = 0      // the ribs fill much of the view; a plain coat-less paint is enough
      // glazing bars, the ring and its arms are too slim to shade the floor: their shadows drew a grid across it
      if (name === 'PorcelainFine') o.castShadow = false
    } else if (group === 'Interior') {
      o.material = withAO(o.material, aoRoom)
    } else if (group.startsWith('Terminal_')) {
      if (name.startsWith('Accent_') && work) o.material.color.set(mixHex(work.color, '#ffffff', 0.3))
      o.material = withAO(o.material, aoTerms)
      // a signpost is a mesh of its own (Terminal_sign-<key>), and choosing it chooses its terminal
      o.userData.term = group.slice(9).replace('sign-', '')
      // the boards of the signposts are lit from within after dusk; unlit, their names sank into the night
      // (each has a board of its own, which shines brighter while its terminal is chosen)
      if (name === 'SignFace') {
        o.material = o.material.clone()
        o.material.emissive.set('#ffe6bf')
        emit.sign[o.userData.term] = o.material
      }
    }
  })

  // ---------- terminals: screens, lights, anchors ----------
  const terms = {}
  const hits = []
  const signs = []
  gltf.scene.updateMatrixWorld(true)
  for (const key of order) {
    const screen = screens[key]
    const work = works[key]
    screen.geometry.computeBoundingBox()
    const bb = screen.geometry.boundingBox
    const sw = bb.max.x - bb.min.x, sh = bb.max.y - bb.min.y
    const canvas = document.createElement('canvas')
    canvas.width = 768
    canvas.height = Math.round(768 * sh / sw)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.flipY = false
    map.anisotropy = Math.min(8, maxAniso)
    const mat = new THREE.MeshBasicMaterial({ map })
    screen.material = mat
    screen.userData.term = key
    const center = screen.localToWorld(bb.getCenter(new THREE.Vector3()))
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(screen.matrixWorld)
    const root = gltf.scene.getObjectByName('Terminal_' + key)
    // how far the body stands above the middle of its screen: the reels of MEDIA rise well clear of theirs
    const top = new THREE.Box3().setFromObject(root).max.y - center.y
    // standby: what a terminal that leads to one of the maker's accounts shows instead of a work ('x', 'youtube')
    const t = { key, root, screen, canvas, map, mat, sw, sh, top, center, normal, on: !!work.title, shown: null, standby: work.link ?? null, handle: work.handle ?? '', mean: 0.5, tone: new THREE.Color(1, 1, 1), heat: 0 }
    // every terminal has its light, lit or not, so that showing a work later changes no shader program
    t.light = new THREE.PointLight(0xffffff, 0, 5, 2)
    t.light.position.copy(center).addScaledVector(normal, SCREEN.out)
    t.light.position.y -= SCREEN.drop
    room.add(t.light)
    root.traverse((o) => { if (o.isMesh) hits.push(o) })
    hits.push(screen)
    const sign = gltf.scene.getObjectByName('Terminal_sign-' + key)
    if (sign) {
      sign.userData.y0 = sign.position.y
      sign.traverse((o) => { if (o.isMesh) hits.push(o) })
      // The signpost rises while it is pointed at. One that is never drawn stays where it was, for the pointer: at
      // the lower edge of the board the real one would rise from under it, sink back, and rise again.
      const rest = sign.clone()
      rest.visible = false
      sign.parent.add(rest)
      rest.traverse((o) => { if (o.isMesh) { o.userData.term = key; hits.push(o) } })
      signs.push({ key, sign, rest, lift: 0 })
    }
    terms[key] = t
  }

  // A screen shows the key visual of one work, edge to edge, like a display left on. An empty terminal stays dark.
  const images = new Map()
  const probe = document.createElement('canvas')
  probe.width = probe.height = 8
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
  // How bright the picture on a screen is as a whole, and its colour: a pale page lights its desk more than a dark game.
  function weigh(t) {
    const g = probe.getContext('2d', { willReadFrequently: true })
    g.drawImage(t.canvas, 0, 0, 8, 8)
    const d = g.getImageData(0, 0, 8, 8).data
    let r = 0, gr = 0, b = 0
    for (let i = 0; i < d.length; i += 4) { r += lin(d[i] / 255); gr += lin(d[i + 1] / 255); b += lin(d[i + 2] / 255) }
    r /= 64; gr /= 64; b /= 64
    t.mean = r * 0.2126 + gr * 0.7152 + b * 0.0722
    const top = Math.max(r, gr, b, 1e-3)
    t.tone.setRGB(r / top, gr / top, b / top).lerp(WHITE, 0.45)
  }
  const WHITE = new THREE.Color(1, 1, 1)
  // The screens of the X and YouTube terminals: a standby picture in the hand of the dock's icons and of the
  // signposts, with the handle and the name of the service. Nothing here comes from those services: no marks of
  // theirs, no posts, no counts. It is drawn on the canvas, so it is no download either.
  const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill() }
  function drawStandby(t, g, W, H) {
    const u = Math.min(W, H) / 100, cx = W / 2
    const ink = '#f6efe2'
    const gd = g.createLinearGradient(0, 0, 0, H)
    gd.addColorStop(0, '#22345a'); gd.addColorStop(1, '#131f3b')
    g.fillStyle = gd; g.fillRect(0, 0, W, H)
    g.textAlign = 'center'; g.textBaseline = 'middle'
    if (t.standby === 'x') {
      // notes: one speech bubble with two lines, and a smaller one answering it
      const bw = u * 62, bh = u * 40, bx = cx - bw / 2 - u * 4, by = H * 0.36 - bh / 2
      g.fillStyle = ink; rr(g, bx, by, bw, bh, u * 12)
      g.beginPath(); g.moveTo(bx + u * 12, by + bh - u * 2); g.lineTo(bx + u * 9, by + bh + u * 11); g.lineTo(bx + u * 27, by + bh - u * 2); g.fill()
      g.fillStyle = '#22345a'; rr(g, bx + u * 11, by + u * 11, u * 40, u * 6, u * 3); rr(g, bx + u * 11, by + u * 23, u * 26, u * 6, u * 3)
      const sw2 = u * 34, sh2 = u * 22, sx = cx + u * 6, sy = by + bh + u * 9
      g.fillStyle = '#a9d3f5'; rr(g, sx, sy, sw2, sh2, u * 8)
      g.beginPath(); g.moveTo(sx + sw2 - u * 9, sy + sh2 - u * 2); g.lineTo(sx + sw2 - u * 6, sy + sh2 + u * 7); g.lineTo(sx + sw2 - u * 19, sy + sh2 - u * 2); g.fill()
      g.fillStyle = '#22345a'
      for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(sx + sw2 / 2 + (i - 1) * u * 7.5, sy + sh2 / 2, u * 2.1, 0, Math.PI * 2); g.fill() }
      g.fillStyle = ink; g.font = `600 ${u * 8.4}px Sora, sans-serif`; g.fillText('@' + t.handle, cx, H - u * 23)
      g.globalAlpha = 0.8; g.font = `600 ${u * 8.4}px Sora, sans-serif`; g.fillText('X', cx, H - u * 10.5); g.globalAlpha = 1
    } else {
      // a frame of film with the play mark in it; on a wide screen the name stands beside the frame, not under it
      const wide = W / H > 1.7
      const fh = H * (wide ? 0.54 : 0.5), fw = Math.min(W * 0.62, fh * 1.6)
      const mx = wide ? W * 0.29 : cx, my = wide ? H * 0.5 : H * 0.4
      const fx = mx - fw / 2, fy = my - fh / 2
      g.fillStyle = '#b9b0e8'; rr(g, fx - u * 5, fy - u * 5, fw + u * 10, fh + u * 10, u * 7)
      g.fillStyle = '#131f3b'; rr(g, fx, fy, fw, fh, u * 4)
      const tr = fh * 0.2
      g.fillStyle = ink; g.beginPath(); g.moveTo(mx - tr * 0.8, my - tr); g.lineTo(mx + tr * 1.05, my); g.lineTo(mx - tr * 0.8, my + tr); g.closePath(); g.fill()
      if (wide) {
        const tx = fx + fw + u * 15
        g.textAlign = 'left'
        g.font = `600 ${u * 12.5}px Sora, sans-serif`; g.fillText('@' + t.handle, tx, my - u * 7)
        g.globalAlpha = 0.66; g.font = `500 ${u * 9}px Sora, sans-serif`; g.fillText('YouTube', tx, my + u * 11); g.globalAlpha = 1
      } else {
        g.font = `600 ${u * 9}px Sora, sans-serif`; g.fillText('@' + t.handle, cx, my + fh / 2 + u * 15)
        g.globalAlpha = 0.66; g.font = `500 ${u * 6.4}px Sora, sans-serif`; g.fillText('YouTube', cx, my + fh / 2 + u * 26); g.globalAlpha = 1
      }
    }
  }
  function drawScreen(t) {
    const g = t.canvas.getContext('2d'), W = t.canvas.width, H = t.canvas.height
    const img = t.shown && images.get(t.shown)
    if (t.standby && !t.shown) drawStandby(t, g, W, H)
    else if (!img || !img.complete || !img.naturalWidth) {
      const gd = g.createLinearGradient(0, 0, W, H)
      gd.addColorStop(0, '#1c2a40'); gd.addColorStop(1, '#0b1322')
      g.fillStyle = gd; g.fillRect(0, 0, W, H)
    } else {
      // cover the screen; on a tall screen the picture keeps its middle
      const k = Math.max(W / img.naturalWidth, H / img.naturalHeight)
      g.fillStyle = '#0b1322'; g.fillRect(0, 0, W, H)
      g.drawImage(img, (W - img.naturalWidth * k) / 2, (H - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k)
    }
    weigh(t)
    t.map.needsUpdate = true
  }
  // the lettering of the standby screens is drawn again once its font has arrived
  document.fonts?.load('600 40px Sora').then(() => { for (const k of order) if (terms[k].standby && !terms[k].shown) drawScreen(terms[k]) })
  /** Puts a work's image (a URL) on a terminal's screen, or darkens it with null. */
  function setScreen(key, src) {
    const t = terms[key]
    if (!t || t.shown === src) return
    t.shown = src
    if (src && !images.has(src)) {
      const img = new Image()
      img.onload = () => { for (const k of order) if (terms[k].shown === src) drawScreen(terms[k]) }
      img.src = src
      images.set(src, img)
    }
    drawScreen(t)
  }
  for (const key of order) setScreen(key, works[key].img ? import.meta.env.BASE_URL + works[key].img : null)
  for (const key of order) drawScreen(terms[key])

  // ---------- lights ----------
  const sun = new THREE.DirectionalLight(0xffffff, 3)
  sun.castShadow = true
  sun.shadow.mapSize.set(QUALITY.high.shadow, QUALITY.high.shadow)
  const sc = sun.shadow.camera
  sc.left = -15; sc.right = 15; sc.top = 17; sc.bottom = -17; sc.near = 1; sc.far = 100
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.035
  sun.target.position.set(0, 0, -3)
  room.add(sun, sun.target)
  // a flat light in the colour of the shade: it is what tints a shadow on a desk or a cushion
  const fill = new THREE.AmbientLight(0xffffff, 0)
  room.add(fill)
  const points = []
  gltf.scene.traverse((o) => {
    if (!o.name.startsWith('Light_')) return
    const kind = o.name.slice(6)
    // Every point light is shaded on every pixel, so only two get a real light: the ring and the largest orb.
    // The other lamps read through their glowing bulbs and the bloom.
    if (kind !== 'ring' && kind !== 'orb0') return
    const cfg = kind === 'ring' ? ['#dbe8ff', 26, 16] : ['#ffdcb0', 3.2, 6]
    const l = new THREE.PointLight(cfg[0], 0, cfg[2], 2)
    o.getWorldPosition(l.position)
    l.userData.max = cfg[1]
    room.add(l)
    points.push(l)
  })

  // ---------- dust in the light ----------
  const dustN = 160, dustP = new Float32Array(dustN * 3)
  for (let i = 0; i < dustN; i++) { dustP[i * 3] = (Math.random() - 0.5) * 13; dustP[i * 3 + 1] = 0.3 + Math.random() * 5.5; dustP[i * 3 + 2] = -9 + Math.random() * 15 }
  const dustGeo = new THREE.BufferGeometry()
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustP, 3))
  const dustMat = new THREE.PointsMaterial({ size: 0.022, color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false })
  room.add(new THREE.Points(dustGeo, dustMat))

  // ---------- reflection pass ----------
  // The mirror camera sits under the floor and looks up. Its near plane is tilted onto the floor (an oblique
  // frustum), which cuts away the slab beneath without a clipping plane and so without extra shader programs.
  const reflCam = new THREE.PerspectiveCamera()
  const floorPlane = new THREE.Plane(), clipPlane = new THREE.Vector4(), q = new THREE.Vector4(), UP = new THREE.Vector3(0, 1, 0)
  const floorMesh = gltf.scene.getObjectByName('Floor')
  const glassSolid = gltf.scene.getObjectByName('GlassSolid')
  let reflScale = 0.5
  function setSize(w, h) {
    uRes.value.set(w, h)
    reflRT.setSize(Math.max(2, Math.round(w * reflScale)), Math.max(2, Math.round(h * reflScale)))
  }
  function renderReflection(look) {
    reflCam.fov = camera.fov; reflCam.aspect = camera.aspect; reflCam.near = camera.near; reflCam.far = camera.far
    reflCam.updateProjectionMatrix()
    reflCam.position.set(camera.position.x, -camera.position.y, camera.position.z)
    reflCam.lookAt(look.x, -look.y, look.z)
    reflCam.updateMatrixWorld()
    floorPlane.set(UP, 0).applyMatrix4(reflCam.matrixWorldInverse)
    clipPlane.set(floorPlane.normal.x, floorPlane.normal.y, floorPlane.normal.z, floorPlane.constant)
    const pm = reflCam.projectionMatrix.elements
    q.set((Math.sign(clipPlane.x) + pm[8]) / pm[0], (Math.sign(clipPlane.y) + pm[9]) / pm[5], -1, (1 + pm[10]) / pm[14])
    clipPlane.multiplyScalar(2 / clipPlane.dot(q))
    pm[2] = clipPlane.x; pm[6] = clipPlane.y; pm[10] = clipPlane.z + 1 - 0.003; pm[14] = clipPlane.w
    floorMesh.visible = false
    glassSolid.visible = false              // skips a second refraction pass; small glass is not missed in the reflection
    renderer.setRenderTarget(reflRT)
    // (should the picture fail to be drawn, the room is left as it was found: the stage draws the frame again)
    try { renderer.render(scene, reflCam) } finally {
      renderer.setRenderTarget(null)
      floorMesh.visible = true
      glassSolid.visible = true
    }
  }

  let shadowFrames = 4
  function setQuality(level) {
    const q = QUALITY[level] ?? QUALITY.high
    reflScale = q.reflection
    U.uDetail.value = q.clouds ? 1 : 0
    if (sun.shadow.mapSize.x !== q.shadow) {
      sun.shadow.mapSize.set(q.shadow, q.shadow)
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null }
      // the level can change between this frame's update and its draw: the new map is drawn in that same frame
      renderer.shadowMap.needsUpdate = true
    }
    // the edge of a shadow is as wide on the floor at every level: the filter is sized in metres, not in texels of the map
    sun.shadow.radius = SHADOW.soft * q.shadow / (sc.right - sc.left)
    shadowFrames = 4
    renderer.transmissionResolutionScale = 0.5
    for (const m of glassMats) {
      if (m.userData.t === undefined) m.userData.t = m.transmission
      const next = q.refraction ? m.userData.t : 0
      if (m.transmission === next) continue
      m.transmission = next
      m.transparent = !q.refraction
      m.color.copy(q.refraction ? m.userData.clear : m.userData.plain[0])
      m.opacity = q.refraction ? 1 : m.userData.plain[1]
      m.depthWrite = q.refraction
      m.needsUpdate = true
    }
  }

  const tmp = new THREE.Color()
  const lastSun = new THREE.Vector3()
  let signLit = 1
  function update(dt, state) {
    updateEnv(U.uTime.value, state.scene, state.envDirty)
    const glow = P.glow
    sun.position.copy(P.sunDir).multiplyScalar(50).add(sun.target.position)
    sun.color.copy(P.sun)
    sun.intensity = P.sunI * SUN_GAIN
    scene.environmentIntensity = P.envI * ENV_GAIN
    // light bounced off the pale floor: this is what keeps shaded white surfaces light instead of sky-blue
    U.uBounce.value = 0.3 + 0.62 * Math.min(1, P.sunI / 3.4) * Math.sqrt(Math.sin(P.elevation))
    uDirect.value.set(sun.intensity * (P.sun.r * 0.3 + P.sun.g * 0.5 + P.sun.b * 0.2) * Math.sin(P.elevation) * 0.62 / Math.PI, Math.min(1, P.sunI * 0.6))
    // shadows: how much of the sun they take away, and the colour they lay over the floor and lend to the shade
    sun.shadow.intensity = P.shI
    uShadow.value.x = 1 - P.shI
    uShade.value.copy(P.fs)
    fill.color.copy(P.fs)
    fill.intensity = SHADOW.fill * (0.4 + 0.6 * Math.min(1, P.sunI / 3))
    for (const m of emit.cool) m.emissiveIntensity = 0.5 + 5 * glow
    for (const m of emit.warm) m.emissiveIntensity = 0.8 + 6 * glow
    for (const m of emit.core) m.emissiveIntensity = m.userData.on ? 0.6 + 3.2 * glow : 0
    // with a terminal chosen the signposts sink into the floor: the one of MEDIA stands behind the panel of works
    // and showed through its text. The panel and the nameplate on the desk name the category meanwhile.
    const signTo = state.sel ? 0 : 1
    const sinks = signLit !== signTo
    if (sinks) {
      signLit += (signTo - signLit) * Math.min(1, dt * 5)
      // (where motion is reduced they are gone, and back, at once)
      if (state.calm || Math.abs(signTo - signLit) < 0.004) signLit = signTo
    }
    // how far each terminal is into being chosen, 0 to 1: it comes and goes smoothly
    order.forEach((key) => {
      const t = terms[key]
      const wants = state.hover === key || state.sel === key ? 1 : 0
      t.heat += (wants - t.heat) * Math.min(1, dt * CHOSEN.rate)
      if (Math.abs(wants - t.heat) < 0.004) t.heat = wants
      const at = state.greet === null ? -1 : (state.greet - state.greets.indexOf(key) * CHOSEN.greet[0]) / CHOSEN.greet[1]
      t.warm = Math.max(t.heat, at > 0 && at < 1 ? Math.sin(at * Math.PI) ** 2 : 0)
    })
    if (state.greet !== null) { state.greet += dt; if (state.greet > order.length * CHOSEN.greet[0] + CHOSEN.greet[1]) state.greet = null }
    const up = signLit * signLit * (3 - 2 * signLit)
    for (const s of signs) {
      const lift = state.calm ? 0 : terms[s.key].warm * CHOSEN.lift
      if (!sinks && lift === s.lift) continue
      s.lift = lift
      // put away, it is also moved out of reach of the pointer
      const y = s.sign.userData.y0 - (1 - up) * 1.9 - (signLit > 0 ? 0 : 1000)
      s.rest.position.y = y
      s.sign.position.y = y + lift
      s.sign.visible = signLit > 0
      shadowFrames = 2
    }
    // a faint light by day keeps the board in the shade of the wall readable
    for (const key of order) if (emit.sign[key]) emit.sign[key].emissiveIntensity = (0.1 + 0.48 * glow + (CHOSEN.sign[0] + (CHOSEN.sign[1] - CHOSEN.sign[0]) * P.night) * terms[key].warm) * signLit
    // by day the lamps add nothing; they stay in the light list at zero strength (see the top of this file)
    for (const l of points) l.intensity = glow > 0.38 ? l.userData.max * glow * glow : 0
    // the shadow map is redrawn only when the sun has actually moved
    if (lastSun.distanceToSquared(P.sunDir) > 2e-7 || shadowFrames > 0) {
      lastSun.copy(P.sunDir)
      renderer.shadowMap.needsUpdate = true
      if (shadowFrames > 0) shadowFrames--
    }
    for (const key of order) {
      const t = terms[key]
      const lit = !!t.shown || !!t.standby
      if (!lit) { t.light.intensity = 0; t.mat.color.setScalar(0.5 + 0.5 * (1 - P.night)); continue }
      // The picture and the light it sheds are set apart. The picture is held below the point where the tone
      // mapping presses light colours together, whatever the exposure of the hour; a bright picture is held a
      // little lower still. The light on the desk follows how bright the picture is, and takes its colour.
      const dusk = Math.min(1, Math.max(0, (glow - 0.2) / 0.8))
      const level = SCREEN.day + (SCREEN.night - SCREEN.day) * dusk
      const bright = Math.min(1, Math.max(0, (t.mean - 0.35) / 0.5))
      t.mat.color.setScalar(level / P.exp * (1 - SCREEN.adapt * bright * dusk) * (1 + (CHOSEN.screen - 1) * t.warm))
      t.light.color.copy(t.tone)
      t.light.intensity = (SCREEN.light[0] + SCREEN.light[1] * glow + (CHOSEN.light[0] + (CHOSEN.light[1] - CHOSEN.light[0]) * P.night) * t.warm) * (0.7 + 0.5 * t.mean)
    }
    dustMat.opacity = 0.08 + 0.3 * (1 - P.night)
    dustMat.color.copy(tmp.copy(P.wh).lerp(P.sun, 0.4))
    for (let i = 0; i < dustN; i++) {
      dustP[i * 3] += dt * 0.02
      dustP[i * 3 + 1] += Math.sin(U.uTime.value * 0.3 + i) * dt * 0.012
      if (dustP[i * 3] > 6.5) dustP[i * 3] = -6.5
    }
    dustGeo.attributes.position.needsUpdate = true
  }

  return { group: room, terms, hits, update, renderReflection, setSize, setQuality, setScreen, CHOSEN, forceEnv: () => updateEnv(U.uTime.value, -1, true) }
}
