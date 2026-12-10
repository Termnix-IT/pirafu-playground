// The lobby's music: one track at a time, streamed from its file and played round and round.
//
// Nothing sounds, and nothing is downloaded, until the visitor turns the music on. A browser lets a page start
// sound only from something the visitor did, so a page that opens with the music already on holds it back
// ("waiting") until the first press or key, and begins there. The music stops while the page is out of sight
// (another tab, a work opened from here) and goes on from where it was when the page is back.
//
// The level is set by a gain node and not by the element's own volume, which iOS ignores. Where Web Audio is
// missing the element's volume is used, and nothing fades.
//
//   off      not wanted
//   waiting  wanted, and held back until the visitor does something on the page
//   loading  asked for, not sounding yet
//   playing
//   failed   the file could not be played; asking again tries again
const FADE_IN = 1.4
const FADE_OUT = 0.35
// what a browser may take as the visitor's own doing (which of them counts differs from browser to browser)
const GESTURES = ['pointerup', 'click', 'keydown', 'touchend']

// urlOf(id), titleOf(id): the file and the name of a track.  onState(state): the state has changed.
// onToggle(on): the music was turned on or off from outside the page (the keys or controls of the device).
export function createBgm({ urlOf, titleOf, onState, onToggle }) {
  const audio = new Audio()
  audio.preload = 'none'
  audio.loop = true
  let ctx = null, gain = null
  let want = false, track = null, loaded = null, level = 0, state = 'off'
  let turn = 0          // every start and stop takes the next number; an older one that is still under way gives up
  let ours = false      // the pause that is about to be reported is this module's own

  function setState(next) {
    if (state === next) return
    state = next
    for (const type of GESTURES) (next === 'waiting' ? addEventListener : removeEventListener)(type, start, true)
    onState(next)
  }
  function graph() {
    if (ctx !== null) return
    try {
      ctx = new (window.AudioContext ?? window.webkitAudioContext)()
      gain = ctx.createGain()
      gain.gain.value = 0
      ctx.createMediaElementSource(audio).connect(gain).connect(ctx.destination)
      // the device may stop the sound of the page (a call, another app) and give it back later
      ctx.addEventListener('statechange', () => {
        if (!want || document.hidden) return
        if (ctx.state === 'running' && state === 'waiting') start()
        else if (ctx.state !== 'running' && state === 'playing') { turn += 1; halt(); setState('waiting') }
      })
    } catch { ctx = false; gain = null }
  }
  // moves the level towards `to`, nearly all the way within `seconds`
  function fade(to, seconds) {
    if (!gain) { audio.volume = to; return }
    gain.gain.cancelScheduledValues(ctx.currentTime)
    gain.gain.setTargetAtTime(to, ctx.currentTime, seconds / 4)
  }
  function halt() { if (!audio.paused) { ours = true; audio.pause() } }

  async function start() {
    if (!want || document.hidden) return
    const mine = turn += 1
    graph()
    if (loaded !== track) { loaded = track; audio.src = urlOf(track) }
    setState('loading')
    if (ctx) ctx.resume().catch(() => {})
    try { await audio.play() } catch (err) {
      if (mine !== turn) return
      // not allowed yet: wait for the visitor. (AbortError: another start or stop took over.)
      if (err.name === 'NotAllowedError') setState('waiting')
      else if (err.name !== 'AbortError') fail()
      return
    }
    if (mine !== turn) return
    // the element runs but its sound has nowhere to go yet: begin again once it has
    if (ctx && ctx.state !== 'running') { halt(); setState('waiting'); return }
    fade(level, FADE_IN)
    setState('playing')
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: titleOf(track), artist: 'Pirafu2411 Playground' })
  }
  function stop() {
    const mine = turn += 1
    fade(0, FADE_OUT)
    setTimeout(() => { if (mine === turn) halt() }, gain ? FADE_OUT * 1000 : 0)
    setState('off')
  }
  function fail() { turn += 1; want = false; loaded = null; setState('failed') }

  audio.addEventListener('error', () => { if (want) fail() })
  audio.addEventListener('pause', () => {
    if (ours) { ours = false; return }
    // paused by something else. A page on its way out of sight is paused by the browser a moment before it says
    // so: only a pause that is still there with the page in view means that the music was turned off.
    setTimeout(() => { if (want && state === 'playing' && audio.paused && !document.hidden) onToggle(false) }, 400)
  })
  document.addEventListener('visibilitychange', () => {
    if (!want) return
    if (document.hidden) { turn += 1; fade(0, 0); halt() } else start()
  })
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => onToggle(true))
      navigator.mediaSession.setActionHandler('pause', () => onToggle(false))
    } catch { /* a browser that knows no such action keeps its own */ }
  }

  return {
    state: () => state,
    // on: whether the music is wanted.  track: its id.  volume: 0 to 1, as the slider shows it.
    // byHand: the visitor has just asked for this, so the sound may start at once.
    set({ on, track: id, volume }, byHand) {
      const other = id !== track
      track = id
      level = volume * volume   // the ear takes equal steps of the slider as equal steps of loudness
      if (!on) { if (want) { want = false; stop() } return }
      want = true
      if (document.hidden) return
      if (!other && state === 'playing') { fade(level, 0.1); return }
      if (!other && state === 'loading') return
      if (!byHand) { setState('waiting'); return }
      if (state !== 'playing') { start(); return }
      // another track: the one that sounds goes out first
      const mine = turn += 1
      fade(0, FADE_OUT)
      setState('loading')
      setTimeout(() => { if (mine === turn) { halt(); start() } }, FADE_OUT * 1000)
    },
  }
}
