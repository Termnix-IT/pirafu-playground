// The lobby's sound, in one place: one Web Audio context, and the levels everything goes through on its way out.
//
//   music (bgm.js)  ───────────────────────►  bgm ─┐
//   controls and the way in (sfx.js)  ─►  sfx ─┐   ├─►  master  ─►  out
//   the air (ambient.js)  ─────────────►  air ─┴─►  guard ─┘
//
// `master` is the level of everything (and its silence, when the sound is muted); `sfx` and `air` are the levels of
// their kinds, and the music keeps its own (bgm.js). The guard is a limiter for the short sounds: many of them at
// once cannot add up to more than the loudest of them alone. The music does not pass through it.
//
// A browser lets a page sound only after the visitor has done something on it, or has come from a page of the same
// site. Until then the context stands still and whatever is asked of it stays silent; nobody is asked to press
// anything for the sake of the sound. The first press or key anywhere on the page sets it going.
//
// The context runs only while something needs it: the music or the air is on (`hold`), or a short sound was played
// within the last IDLE seconds (`touch`). While the page is out of sight (another tab, a work opened from here)
// everything fades and the context stops, unless the visitor chose to keep the sound going there.
const RATE = 48000   // the rate of the files (samples a second)
const IDLE = 12
const AWAY_FADE = 0.25
// what a browser may take as the visitor's own doing (which of them counts differs from browser to browser)
const GESTURES = ['pointerdown', 'pointerup', 'click', 'keydown', 'touchend']
const BUSES = ['bgm', 'sfx', 'air']

export function createAudio() {
  let ctx = null, master = null, taking = null
  const buses = {}
  const levels = { master: 1, sfx: 1, air: 1 }
  const holds = new Set()
  const heard = { run: new Set(), away: new Set() }
  let wanted = false       // some kind of sound is turned on
  let leave = true         // whether the sound stops while the page is out of sight
  let away = document.hidden   // it has stopped for that reason (a page opened in a tab behind begins so)
  let resting = 0, leaving = 0
  let asked = 0            // every time something needs the context takes the next number
  let ran = false          // the context has run at some time: the browser lets this page sound

  const tell = (what, value) => { for (const fn of heard[what]) { try { fn(value) } catch (err) { console.error(err) } } }
  // the ear takes equal steps of a slider as equal steps of loudness
  const gainOf = (v) => v * v
  function graph() {
    if (ctx !== null) return
    try {
      ctx = new AudioContext()
      // Sound is decoded to the rate the context runs at. Where the device runs faster than the files, it would be
      // held at that rate and take as much more memory (twice at 96 kHz): the sound is run at the files' rate.
      if (ctx.sampleRate > RATE) {
        try { const lean = new AudioContext({ sampleRate: RATE }); ctx.close(); ctx = lean } catch { /* a browser that cannot: as it is */ }
      }
      master = new GainNode(ctx, { gain: away ? 0 : gainOf(levels.master) })
      master.connect(ctx.destination)
      // (the same limiter the sounds were chosen through: prototypes/playground-audio/sound/sound.js)
      const guard = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 6, ratio: 12, attack: 0.003, release: 0.1 })
      guard.connect(master)
      for (const name of BUSES) {
        buses[name] = new GainNode(ctx, { gain: name in levels ? gainOf(levels[name]) : 1 })
        buses[name].connect(name === 'bgm' ? master : guard)
      }
      session()
      // the device may stop the sound of the page (a call, another app) and give it back later
      // (a context that runs with nothing to do, as one made for a way in that was cut short, comes to rest)
      ctx.addEventListener('statechange', () => { if (ctx.state === 'running') { ran = true; rest() } tell('run', ctx.state === 'running') })
      // (made while the page is out of sight: it stands still until the page is back)
      if (away) ctx.suspend().catch(() => {})
      else rest()
    } catch { ctx = false }
  }
  // On an iPhone, sound made by Web Audio is silenced by the ring switch unless the page says it plays music. The
  // page says so only while its music is on: the sounds of the controls alone stay under the switch.
  function session() {
    if (navigator.audioSession) { try { navigator.audioSession.type = holds.has('bgm') ? 'playback' : 'ambient' } catch { /* a type this browser does not know */ } }
  }
  const running = () => !!ctx && ctx.state === 'running'
  // sets the context going; tells whether it runs (it does not before the visitor has done something)
  function wake() {
    graph()
    if (!ctx || away) return Promise.resolve(false)
    asked += 1
    clearTimeout(resting)
    if (ctx.state === 'running') return Promise.resolve(true)
    return Promise.race([ctx.resume().then(() => ctx.state === 'running', () => false), new Promise((done) => { setTimeout(done, 400, false) })])
  }
  // nothing needs the context: after a while it stops
  function rest() {
    asked += 1
    clearTimeout(resting)
    if (!ctx || holds.size) return
    resting = setTimeout(() => {
      if (holds.size || ctx.state !== 'running') return
      // (stopping takes a moment, in which the context still says that it runs: whatever came to need it in that
      // moment would be left standing still, so it is set going again)
      const then = asked
      ctx.suspend().then(() => { if (!away && (holds.size || asked !== then)) ctx.resume().catch(() => {}) }, () => {})
    }, IDLE * 1000)
  }
  function level(node, to, seconds) {
    if (!ctx) return
    node.gain.cancelScheduledValues(ctx.currentTime)
    node.gain.setTargetAtTime(to, ctx.currentTime, seconds / 4)
  }
  function setAway(gone) {
    if (gone === away) return
    away = gone
    clearTimeout(leaving)
    if (ctx) {
      level(master, gone ? 0 : gainOf(levels.master), AWAY_FADE)
      // (short sounds that had just begun, as when a work is opened in another tab, are heard out)
      if (gone) leaving = setTimeout(() => { if (away) ctx.suspend().catch(() => {}) }, 600)
      else if (holds.size) ctx.resume().catch(() => {})
    }
    tell('away', gone)
  }
  document.addEventListener('visibilitychange', () => setAway(document.hidden && leave))
  for (const type of GESTURES) {
    addEventListener(type, () => {
      if (!wanted || away) return
      graph()
      if (ctx && ctx.state !== 'running') { ctx.resume().catch(() => {}); rest() }
    }, true)
  }

  return {
    // the context, made when it is first asked for; null where the browser has none
    context() { graph(); return ctx || null },
    // where a kind of sound is sent: 'bgm', 'sfx' or 'air'
    bus(name) { graph(); return ctx ? buses[name] : null },
    // whether the context has run at some time. Before it has, the browser may be keeping this page silent until
    // the visitor does something; once it has, a context that stands still can be set going again without them.
    ran: () => ran || (ran = running()),
    running,
    wake,
    away: () => away,
    // `name` needs the context running until it says otherwise
    hold(name, on) {
      if (holds.has(name) === on) return
      if (on) holds.add(name); else holds.delete(name)
      if (ctx) session()
      if (on) { asked += 1; clearTimeout(resting) } else rest()
    },
    // a short sound is played: the context is kept running a while longer
    touch: rest,
    // run(running): the context has started or stopped.  away(gone): the sound stops, or is back, with the page.
    on(what, fn) { heard[what].add(fn) },
    // The samples of a file. This does not need the context (which may not be there yet), and gives the sound at
    // the files' rate whatever the device runs at.
    decode(data) {
      taking ??= new OfflineAudioContext(2, 1, RATE)
      return taking.decodeAudioData(data)
    },
    // master, sfx, air: 0 to 1, as the sliders show them.  wanted: some kind of sound is on.
    // leave: the sound stops while the page is out of sight.
    set({ master: all, sfx, air, wanted: any, leave: stops }) {
      Object.assign(levels, { master: all, sfx, air })
      wanted = any
      leave = stops
      if (ctx) {
        if (!away) level(master, gainOf(all), 0.1)
        level(buses.sfx, gainOf(sfx), 0.1)
        level(buses.air, gainOf(air), 0.1)
      }
      setAway(document.hidden && leave)
    },
    // for scripts/check.mjs
    probe: () => ({ context: ctx ? ctx.state : null, sampleRate: ctx ? ctx.sampleRate : null, holds: [...holds], away, levels: { ...levels } }),
  }
}
