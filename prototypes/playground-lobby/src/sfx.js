// The short sounds of the lobby: those of its controls, the notes of the way in, and the steps of its resident.
//
// Each is a small file (sound/sounds.json names them; scripts/sound.mjs makes them), fetched and decoded before it
// is needed and played from memory. A sound that is not in memory when its moment comes, and is not there within a
// moment either, is left out: a sound that comes late says the wrong thing. Nothing sounds, and nothing is asked
// of the visitor, while the browser does not let the page sound yet (audio.js).
//
//   ui(role)             a control has done something (cues.js names the moments)
//   boot(moment, short)  the way in has come to a moment (intro/system.js)
//   play(name, options)  any sound of the list: a step of the resident on the floor (footsteps.js)
//
// The controls: the same sound does not begin again within AGAIN seconds, and no more than VOICES sound at once
// (the oldest makes room), so that a key held down or a pointer run along the dock stays a few sounds. The steps
// are counted by themselves: they take no voice from the controls, and the controls none from them.
//
// The way in: its notes are set on the clock of the sound, not on that of the page. The page tells its moments
// late while the room is being drawn (by a third of a second, measured), and notes that follow the page would
// stumble. Two moments are taken from the page: `power`, where it begins, and `open`, where the porthole opens
// (which waits for the room). Every note is set after one of the two (sounds.json: boot.full, boot.short).
const AGAIN = 0.06
const VOICES = { ui: 6, step: 4 }
const WAIT = 150      // a sound that is asked for still begins if what it waits for takes no longer than this (ms)
const LATE = 0.25     // a note of the way in that could not begin on time still begins if it is no later than this
const OUT = 0.15      // how fast the way in falls silent when it is cut short
// An MP3 begins with a short silence that some browsers take away and some keep (up to this long): a sound is
// played from where it begins to sound.
const HEAD = 0.06

// audio: the lobby's sound (audio.js).  list: sound/sounds.json.  urlOf(file): the address of "ui-nav.mp3".
// shift(boot): how many semitones the sounds are moved by, to sit in the key of the music that plays (or, for the
// way in, of the music that is about to).
export function createSfx({ audio, list, urlOf, shift = () => 0 }) {
  const sounds = new Map()   // name -> { buffer, head } once decoded; a promise of it until then; null if it failed
  const live = { ui: new Set(), boot: new Set(), step: new Set() }
  const last = new Map()     // when each sound of the controls last began
  let on = false
  let entry = 0              // every way in, and every end of one, takes the next number
  const told = []            // the last sounds that were played, for scripts/check.mjs

  function load(name) {
    if (!sounds.has(name)) {
      const got = fetch(urlOf(`${name}.mp3`))
        .then((res) => { if (!res.ok) throw new Error(`${res.status}`); return res.arrayBuffer() })
        .then((data) => audio.decode(data))
        .then((buffer) => {
          const limit = Math.min(buffer.length, Math.round(HEAD * buffer.sampleRate))
          let head = limit
          for (let c = 0; c < buffer.numberOfChannels; c += 1) {
            const samples = buffer.getChannelData(c)
            let i = 0
            while (i < head && Math.abs(samples[i]) < 1e-3) i += 1
            head = i
          }
          const sound = { buffer, head: head === limit ? 0 : head / buffer.sampleRate }
          // (kept only if it is still wanted: `forget` may have let go of it meanwhile)
          if (sounds.get(name) === got) sounds.set(name, sound)
          return sound
        })
        .catch(() => { if (sounds.get(name) === got) sounds.set(name, null); return null })
      sounds.set(name, got)
    }
    return Promise.resolve(sounds.get(name))
  }
  const ready = (name) => { const sound = sounds.get(name); return sound && !(sound instanceof Promise) ? sound : null }

  // Plays a sound that is in memory, now or at `at` (a moment of the context's clock). `kind` says which of the
  // sounds it counts among; `gain` is its own level, `rate` its speed (and with it its pitch), `pan` the side it
  // is heard on (-1 left to 1 right; in the middle it is the file as it is).
  function voice(name, sound, kind, { at = 0, gain = 1, rate = 1, pan = 0 } = {}) {
    const ctx = audio.context()
    const node = new AudioBufferSourceNode(ctx, { buffer: sound.buffer, playbackRate: rate })
    const own = new GainNode(ctx, { gain })
    const side = pan ? new StereoPannerNode(ctx, { pan }) : null
    if (side) node.connect(own).connect(side).connect(audio.bus('sfx')); else node.connect(own).connect(audio.bus('sfx'))
    node.start(at, sound.head)
    const one = { node, own, began: Math.max(at, ctx.currentTime) }
    live[kind].add(one)
    told.push({ name, kind, at: one.began, when: performance.now(), rate, gain, pan })
    if (told.length > 60) told.shift()
    node.onended = () => { live[kind].delete(one); own.disconnect(); side?.disconnect() }
    audio.touch()
    return one
  }
  function fall(one, seconds) {
    const ctx = audio.context()
    // (one that has not begun yet never begins)
    if (one.began > ctx.currentTime) { one.node.stop(); return }
    one.own.gain.cancelScheduledValues(ctx.currentTime)
    one.own.gain.setTargetAtTime(0, ctx.currentTime, seconds / 4)
    one.node.stop(ctx.currentTime + seconds)
  }
  const pitch = (boot) => 2 ** (shift(boot) / 12)

  // `unasked`: a sound the visitor did nothing for (a step of the resident). It does not make the browser's sound
  // start: where this page has not sounded yet, it is left out, and the browser is not asked.
  // `by`: the moment (of performance.now()) after which the sound is no longer worth beginning. Whatever has to
  // be waited for first, the fetching and the context, shares this one wait.
  // Tells whether the sound was taken: false where it is refused outright (the sounds are off, the page is out of
  // sight, it is unasked on a page that has not sounded, or the same sound has only just begun).
  function play(name, { kind = 'ui', gain = 1, rate = pitch(false), pan = 0, unasked = false, by = performance.now() + WAIT } = {}) {
    // (out of sight the sound is on its way out: one begun now would stand still half played, and end on return)
    if (!on || audio.away() || (unasked && !audio.ran())) return false
    const again = () => play(name, { kind, gain, rate, pan, unasked, by })
    const sound = ready(name)
    // (not in memory yet: it is fetched, and still played if that takes no time to speak of)
    if (!sound) {
      if (sounds.get(name) !== null) load(name).then((got) => { if (got && performance.now() <= by) again() })
      return true
    }
    // (a context that stands still is set going; the sound is played only if that takes no time to speak of)
    if (!audio.running()) {
      audio.wake().then((runs) => { if (runs && performance.now() <= by) again(); else if (runs) audio.touch() })
      return true
    }
    const ctx = audio.context(), now = ctx.currentTime
    if (now - (last.get(name) ?? -1) < AGAIN) return false
    last.set(name, now)
    if (live[kind].size >= VOICES[kind]) {
      const oldest = [...live[kind]].reduce((a, b) => (a.began <= b.began ? a : b))
      live[kind].delete(oldest)   // (it no longer counts, though it takes a moment to fall silent)
      fall(oldest, 0.03)
    }
    voice(name, sound, kind, { gain, rate, pan })
    return true
  }
  // A sound is about to be asked for that the visitor did nothing for: where the page has sounded before and the
  // context has come to rest since, it is set going now, so that the sound is on time.
  let rousing = false
  function rouse() {
    if (rousing || !on || audio.away() || !audio.ran() || audio.running()) return
    rousing = true
    audio.wake().then((runs) => { rousing = false; if (runs) audio.touch() })
  }

  // The way in has come to `moment`. Its notes are asked for when the page starts (`warm`), so that they are in
  // memory by now; one that is not yet may still come in a little late.
  function boot(moment, short) {
    if (moment === 'skip') { entry += 1; for (const one of live.boot) fall(one, OUT); return }
    const steps = list.boot[short ? 'short' : 'full'][moment]
    if (!on || !steps || audio.away() || !audio.running()) return
    const ctx = audio.context(), mine = entry, rate = pitch(true)
    const fits = () => on && mine === entry && !audio.away() && audio.running()
    let from = ctx.currentTime
    // The first note may not be in memory at its moment (the page has only just begun). It then begins a little
    // late, and the notes after it keep their distance from it: the tune stays the tune.
    load(`boot-${steps[0][0]}`).then(() => {
      if (!fits()) return
      const late = ctx.currentTime - (from + steps[0][1])
      if (late > 0 && late <= LATE) from += late
      for (const [name, after] of steps) {
        load(`boot-${name}`).then((sound) => {
          if (!sound || !fits()) return
          const at = from + after
          if (ctx.currentTime - at <= LATE) voice(`boot-${name}`, sound, 'boot', { at: Math.max(at, ctx.currentTime), rate })
        })
      }
    })
  }

  return {
    ui: (role) => { if (list.ui[role]) play(`ui-${role}`) },
    boot,
    play,
    rouse,
    // fetches sounds ahead of their moment: 'ui' those of the controls, 'step' the steps of the resident, 'boot'
    // those of the way in (short or not)
    warm(kind, short) {
      if (!on) return
      if (kind === 'ui') for (const role of Object.keys(list.ui)) load(`ui-${role}`)
      else if (kind === 'step') for (const name of Object.keys(list.step)) load(`step-${name}`)
      else for (const steps of Object.values(list.boot[short ? 'short' : 'full'])) for (const [name] of steps) load(`boot-${name}`)
    },
    // lets go of the sounds of a kind ('boot' once the way in is over: they are not needed again on this page)
    forget(kind) { for (const name of [...sounds.keys()]) if (name.startsWith(`${kind}-`)) sounds.delete(name) },
    set(wanted) {
      if (on === wanted) return
      on = wanted
      if (!on) for (const voices of Object.values(live)) for (const one of voices) fall(one, 0.05)
    },
    // for scripts/check.mjs
    probe: () => ({ on, ready: [...sounds].filter(([, sound]) => sound && !(sound instanceof Promise)).map(([name]) => name), ui: live.ui.size, boot: live.boot.size, step: live.step.size, told: [...told] }),
  }
}
