// The lobby's music: one track at a time, played round and round without a seam.
//
// A track is downloaded whole, decoded, and played from memory by a Web Audio source that goes back from the end
// of the track's loop to its start (bgm/tracks.json gives the two moments; a track without a loop goes back from
// its end to its beginning). An <audio> element cannot do this: it goes round with a gap, because an MP3 has a
// short silence at its head and tail and an element does not go back on an exact sample. The file is made so that
// the sound around the end of the loop is the sound around its start (scripts/bgm.mjs), so the jump leaves no step
// in the waveform even where a browser decodes the file a little early or late.
//
// Nothing sounds, and nothing is downloaded, until the visitor turns the music on, and only the chosen track is
// ever downloaded. A browser lets a page start sound only from something the visitor did, so a page that opens
// with the music already on holds it back ("waiting") until the first press or key, and begins there; where the
// browser does let the page sound (the visitor came from a page of this site), it begins by itself. The music
// stops while the page is out of sight (another tab, a work opened from here), unless the visitor chose otherwise,
// and goes on from where it was when the page is back. A decoded track takes some tens of megabytes (two channels
// of 32-bit samples, 0.37 MB a second at 48 kHz), so it is let go of once the music has been silent for KEEP
// seconds, and is fetched again, from the browser's cache, when the music goes on.
//
// The context it plays through, and the level of the whole lobby, are those of audio.js, which the other sounds
// share: the music only has its own level in front of them.
//
//   off      not wanted
//   waiting  wanted, and held back until the visitor does something on the page
//   loading  asked for, not sounding yet
//   playing
//   failed   the file could not be played; asking again tries again
const FADE_IN = 1.4
const FADE_OUT = 0.35
const KEEP = 20
// with `nearSeam`, a track begins this many seconds before the end of its loop
const LEAD = 8
// what a browser may take as the visitor's own doing (which of them counts differs from browser to browser)
const GESTURES = ['pointerup', 'click', 'keydown', 'touchend']

// audio: the lobby's sound (audio.js).
// urlOf(id), titleOf(id): the file and the name of a track.
// loopOf(id): { start, end } in seconds, or nothing for a track that is played to its end.
// onState(state): the state has changed.
// onToggle(on): the music was turned on or off from outside the page (the keys or controls of the device).
// nearSeam: tracks begin shortly before their loop goes round, for checking the seam by ear (?bgm=seam).
export function createBgm({ audio, urlOf, titleOf, loopOf, onState, onToggle, nearSeam = false }) {
  let ctx = null, gain = null
  let want = false, track = null, level = 0, state = 'off'
  let turn = 0          // every start and stop takes the next number; an older one that is still under way gives up
  let held = null       // the track that is in memory, or on its way there: { id, sound: a promise of its samples, drop() }
  let voice = null      // the source that plays it: { id, node, time, from, start, end }
  let left = null       // where a track was when its source was let go of: { id, seconds }
  let parting = 0       // the timer that lets go of the track

  function setState(next) {
    if (state === next) return
    state = next
    for (const type of GESTURES) (next === 'waiting' ? addEventListener : removeEventListener)(type, start, true)
    // a page that plays through Web Audio has to say itself whether it is playing, for the device's controls
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = next === 'playing' ? 'playing' : want ? 'paused' : 'none'
    onState(next)
  }
  function graph() {
    if (ctx !== null) return
    ctx = audio.context() ?? false
    if (!ctx) return
    gain = new GainNode(ctx, { gain: 0 })
    gain.connect(audio.bus('bgm'))
    // the device may stop the sound of the page (a call, another app, its own pause button) and give it back later;
    // and a page that was held back may be let go
    audio.on('run', (running) => {
      if (!want || audio.away()) return
      if (running && state === 'waiting') start()
      else if (!running && state === 'playing') { turn += 1; shelve(); setState('waiting') }
    })
  }
  // (the context is kept running for the music as long as it is wanted)
  function wanted(on) { want = on; audio.hold('bgm', on) }
  // moves the level towards `to`, nearly all the way within `seconds`
  function fade(to, seconds) {
    if (!gain) return
    gain.gain.cancelScheduledValues(ctx.currentTime)
    gain.gain.setTargetAtTime(to, ctx.currentTime, seconds / 4)
  }

  // the samples of a track: from memory, or downloaded and decoded
  function load(id) {
    if (held?.id !== id) {
      held?.drop()
      const asked = new AbortController()
      const sound = fetch(urlOf(id), { signal: asked.signal })
        .then((res) => { if (!res.ok) throw new Error(`${res.status}`); return res.arrayBuffer() })
        .then((data) => ctx.decodeAudioData(data))
      const mine = held = { id, sound, drop: () => asked.abort() }
      sound.catch(() => { if (held === mine) held = null })
    }
    return held.sound
  }
  // where in its track (seconds) the source is
  function where() {
    const at = voice.from + ctx.currentTime - voice.time
    return at < voice.end ? at : voice.start + (at - voice.start) % (voice.end - voice.start)
  }
  function sing(buffer) {
    // every moment is brought to a whole sample of the decoded sound: a source that goes round between samples
    // has to make up the values in between, which dulls the sound from the second time round
    const whole = (seconds) => Math.round(seconds * buffer.sampleRate) / buffer.sampleRate
    const loop = loopOf(track)
    const start = loop ? whole(loop.start) : 0, end = loop ? Math.min(whole(loop.end), buffer.duration) : buffer.duration
    const first = left?.id === track ? left.seconds : nearSeam && loop ? end - LEAD : 0
    const from = whole(Math.min(Math.max(first, 0), end - 0.05))
    const node = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart: start, loopEnd: loop ? end : 0 })
    node.connect(gain)
    node.start(0, from)
    voice = { id: track, node, time: ctx.currentTime, from, start, end }
    left = null
  }
  function hush() {
    if (!voice) return
    voice.node.stop()
    voice.node.disconnect()
    voice = null
  }
  // a while later the track is let go of
  function shelve() {
    clearTimeout(parting)
    parting = setTimeout(() => {
      if (voice) { left = { id: voice.id, seconds: where() }; hush() }
      held?.drop()
      held = null
    }, KEEP * 1000)
  }
  // The sound stops here and now, and where it was is kept. (The context may go on running for the other sounds,
  // so the source cannot simply be left to stand still with it.)
  function pause() {
    if (voice) { left = { id: voice.id, seconds: where() }; hush() }
    shelve()
  }

  async function start() {
    if (!want || audio.away()) return
    const mine = turn += 1
    clearTimeout(parting)
    graph()
    if (!ctx) { fail(); return }
    // asked for first of all, while the browser still takes this as the visitor's doing
    const cold = ctx.state !== 'running' || voice?.id !== track
    const allowed = audio.wake()
    setState('loading')
    if (!await allowed) {
      // not allowed yet: wait for the visitor
      if (mine === turn) { shelve(); setState('waiting') }
      return
    }
    if (mine !== turn) return
    if (voice?.id !== track) {
      hush()
      if (left?.id !== track) left = null
      let buffer
      try { buffer = await load(track) } catch { if (mine === turn) fail(); return }
      if (mine !== turn) return
      // (the device took the sound away while the track was read: it waits, in memory, until the sound is back)
      if (!audio.running()) { shelve(); setState('waiting'); return }
      sing(buffer)
    }
    // from silence, whatever the level was left at when the sound was cut off
    if (cold) { gain.gain.cancelScheduledValues(ctx.currentTime); gain.gain.setValueAtTime(0, ctx.currentTime) }
    gain.gain.setTargetAtTime(level, ctx.currentTime, FADE_IN / 4)
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: titleOf(track), artist: 'Pirafu2411 Playground' })
    setState('playing')
  }
  function stop() {
    const mine = turn += 1
    fade(0, FADE_OUT)
    setTimeout(() => { if (mine === turn) pause() }, FADE_OUT * 1000)
    setState('off')
  }
  function fail() {
    turn += 1
    wanted(false)
    hush()
    held?.drop()
    held = left = null
    pause()
    setState('failed')
  }

  // out of sight: audio.js fades everything, and then the music stops where it is
  audio.on('away', (gone) => {
    if (!want) return
    if (!gone) { start(); return }
    const mine = turn += 1
    setTimeout(() => { if (mine === turn) pause() }, 300)
  })
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => onToggle(true))
      navigator.mediaSession.setActionHandler('pause', () => onToggle(false))
    } catch { /* a browser that knows no such action keeps its own */ }
  }

  return {
    state: () => state,
    // what is in memory and what the source is doing, for scripts/check.mjs
    probe: () => ({
      held: held?.id ?? null, context: ctx ? ctx.state : null, sampleRate: ctx ? ctx.sampleRate : null, left,
      voice: voice && { id: voice.id, at: where(), loop: voice.node.loop, loopStart: voice.node.loopStart, loopEnd: voice.node.loopEnd, duration: voice.node.buffer.duration },
    }),
    // on: whether the music is wanted.  track: its id.  volume: 0 to 1, as the slider shows it.
    // byHand: the visitor has just asked for this, so the sound may start at once.
    set({ on, track: id, volume }, byHand) {
      const other = id !== track
      track = id
      level = volume * volume   // the ear takes equal steps of the slider as equal steps of loudness
      if (!on) { if (want) { wanted(false); stop() } return }
      wanted(true)
      if (audio.away()) return
      if (!other && state === 'playing') { fade(level, 0.1); return }
      if (!other && state === 'loading') return
      // not asked for just now (the page has opened with the music on): it begins if the browser lets the page
      // sound already, and waits for the visitor if not
      if (!byHand && !audio.running()) {
        graph()
        // (a browser without Web Audio has nothing to wait for)
        if (!ctx) { fail(); return }
        setState('waiting')
        return
      }
      if (state !== 'playing') { start(); return }
      // another track: the one that sounds goes out first
      const mine = turn += 1
      fade(0, FADE_OUT)
      setState('loading')
      setTimeout(() => { if (mine === turn) start() }, FADE_OUT * 1000)
    },
  }
}
