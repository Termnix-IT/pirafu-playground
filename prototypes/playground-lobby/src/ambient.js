// The air around the lobby: the sea, the wind, and the hum of a terminal that is being looked at.
//
// Each is a sound that ends as it begins, played round and round from memory, as the music is (bgm.js). Its file
// has a little of its end in front and of its beginning behind, and the playing goes round between the two
// moments sounds.json gives: wherever a browser takes the file to begin, what goes round is one turn of the sound
// (scripts/sound.mjs). The sea and the wind are mixed by what is outside the windows and by the hour: the sea is
// nearer over the water and further above the clouds, the night is quieter and duller than the day. The hum is
// there only while the camera is at a terminal of the room.
//
// Off until the visitor turns it on. Nothing is downloaded before that, and the hum not before a terminal is
// first looked at. The decoded sound takes memory (the sea and the wind together about 33 MB), so it is let go of
// when the air is turned off.
//
// by the view and by the hour: the two layers in dB, and how much of the high end is let through (`cut`: Hz by the
// hour, and the part of it the view leaves). These are the values the air was chosen with
// (prototypes/playground-audio/sound/sound.js).
const SCENE = { sky: { sea: -8, wind: 0, cut: 1 }, cloud: { sea: -14, wind: -5, cut: 0.5 }, water: { sea: 0, wind: -8, cut: 1 } }
const PHASE = { morning: { sea: -2, wind: 0, cut: 6000 }, day: { sea: 0, wind: 0, cut: 8000 }, evening: { sea: -3, wind: -3, cut: 4000 }, night: { sea: -7, wind: -8, cut: 2500 } }
const HUM = -4
const TURN = 0.5      // how slowly the mix follows a change (the time it takes to go most of the way, in seconds)
const FADE_OUT = 0.6

// audio: the lobby's sound (audio.js).  list: the `air` of sound/sounds.json.  urlOf(file): the address of "air-sea.mp3".
export function createAir({ audio, list, urlOf }) {
  const layers = {}    // name -> { sound: a promise of its samples, node, filter, gain }
  let on = false, phase = 'day', scene = 'sky', near = false
  let turn = 0         // every turning on and off takes the next number

  function load(name) {
    const layer = layers[name] ??= {}
    layer.sound ??= fetch(urlOf(`air-${name}.mp3`))
      .then((res) => { if (!res.ok) throw new Error(`${res.status}`); return res.arrayBuffer() })
      .then((data) => audio.decode(data))
      .catch(() => { layer.sound = null; return null })
    return layer.sound
  }
  // the level and the colour of every layer that sounds, as things are now
  function mix(seconds = TURN) {
    const ctx = audio.context()
    if (!ctx) return
    const view = SCENE[scene] ?? SCENE.sky, hour = PHASE[phase] ?? PHASE.day
    const level = { sea: view.sea + hour.sea, wind: view.wind + hour.wind, hum: near ? HUM : null }
    for (const [name, layer] of Object.entries(layers)) {
      if (!layer.node) continue
      const to = on && level[name] !== null ? 10 ** (level[name] / 20) : 0
      layer.gain.gain.cancelScheduledValues(ctx.currentTime)
      layer.gain.gain.setTargetAtTime(to, ctx.currentTime, seconds)
      layer.filter.frequency.setTargetAtTime(name === 'hum' ? 8000 : Math.round(hour.cut * view.cut), ctx.currentTime, seconds)
    }
  }
  async function sing(name) {
    const mine = turn
    const buffer = await load(name)
    const ctx = audio.context()
    if (!buffer || !ctx || mine !== turn || !on || layers[name].node) return
    // (every moment is brought to a whole sample, as for the music)
    const whole = (seconds) => Math.round(seconds * buffer.sampleRate) / buffer.sampleRate
    const { start, end } = list[name].loop
    const node = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart: whole(start), loopEnd: Math.min(whole(end), buffer.duration) })
    const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 8000, Q: 0.5 })
    const gain = new GainNode(ctx, { gain: 0 })
    node.connect(filter).connect(gain).connect(audio.bus('air'))
    node.start(0, whole(start))
    Object.assign(layers[name], { node, filter, gain })
    mix(1)
  }
  function begin() {
    audio.hold('air', true)
    // (where the browser does not let the page sound yet, the sources are in place and begin with the first press)
    audio.wake()
    sing('sea')
    sing('wind')
    if (near) sing('hum')
    // (turned on again while it was still fading out, the layers are there already: they come back up)
    mix(1)
  }
  function end() {
    const mine = turn
    mix(FADE_OUT / 4)
    setTimeout(() => {
      if (mine !== turn) return
      for (const name of Object.keys(layers)) { layers[name].node?.stop(); layers[name].gain?.disconnect(); delete layers[name] }
      audio.hold('air', false)
    }, FADE_OUT * 1000)
  }

  return {
    // on: whether the air is wanted.  phase: 'morning' | 'day' | 'evening' | 'night'.  scene: 'sky' | 'cloud' | 'water'.
    // near: the camera is at a terminal of the room.
    set(next) {
      const was = on
      ;({ on, phase, scene, near } = next)
      if (on !== was) { turn += 1; if (on) begin(); else end(); return }
      if (!on) return
      if (near && !layers.hum?.node) sing('hum')
      mix()
    },
    // for scripts/check.mjs
    probe: () => ({
      on, phase, scene, near,
      layers: Object.fromEntries(Object.entries(layers).filter(([, layer]) => layer.node).map(([name, layer]) => [name, { gain: layer.gain.gain.value, cut: layer.filter.frequency.value, loopStart: layer.node.loopStart, loopEnd: layer.node.loopEnd, duration: layer.node.buffer.duration }])),
    }),
  }
}
