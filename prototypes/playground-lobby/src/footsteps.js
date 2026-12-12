// The steps of the resident on the floor of the room.
//
// Her body says when a foot comes down and how long the step was (space/body.js); the stage adds how far from
// the camera that was, and to which side (stage.js); main.js passes it on as the cue `step`. Here it becomes a
// sound: one of the few steps of the list (sound/sounds.json: step; scripts/sound.mjs makes the files), played by
// the same voices as every short sound of the lobby (sfx.js), at the level of the sounds of the controls.
//
//   - Which of the steps: any but the two heard last, so that no walk is the same sound over and over.
//   - How loud: as her distance from the camera has it (half as loud at twice the distance, and no louder than at
//     NEAR metres), less for a short step (turning on the spot, bringing her feet together), a little up or down
//     each time.
//   - How high: a little faster or slower each time, and her two feet a little apart from each other.
//   - Where: to the side of the camera she is on.
//
// A step is heard only when her foot comes down: standing still, she makes none (turning on the spot she moves her
// feet, and that is heard). Nothing is fetched and nothing sounds while the sounds of the controls are off, and a
// step never makes the browser's sound start: until the page has sounded, which as a rule takes the visitor doing
// something on it, she walks in silence (sfx.js: `unasked`).
//
// level: dB on every step;  near: metres;  short: dB for a step of no length (a full stride has none);
// vary: dB up or down, at random;  rate: the share by which the speed, and with it the pitch, goes up or down at
// random;  feet: the share by which her left foot is lower and her right foot higher;  aside: how far to one side
// a step straight to the left or the right of the camera is heard (0 to 1).
export const STEP = { level: 0, near: 6, short: -6, vary: 1.5, rate: 0.05, feet: 0.012, aside: 0.7 }

const clamp = (x, a, b) => Math.min(b, Math.max(a, x))

/** What a step sounds like: the gain, the rate and the place of its sound. `spread()` gives a number from -1 to 1. */
export function voiceOf({ side, stride, far, aside }, spread = () => 0) {
  const db = STEP.level + STEP.short * (1 - clamp(stride, 0, 1)) + STEP.vary * spread() - 20 * Math.log10(Math.max(far, STEP.near) / STEP.near)
  return {
    gain: 10 ** (db / 20),
    rate: (1 + (side === 'left' ? -1 : 1) * STEP.feet) * (1 + STEP.rate * spread()),
    pan: clamp(aside, -1, 1) * STEP.aside,
  }
}

// sfx: the lobby's short sounds (sfx.js).  list: the `step` of sound/sounds.json.
export function createFootsteps({ sfx, list, random = Math.random }) {
  const names = Object.keys(list).map((name) => `step-${name}`)
  const lately = []
  const spread = () => random() * 2 - 1
  return {
    // side: 'left' | 'right'.  stride: the length of the step against a full one.  far: metres from the camera.
    // aside: -1 (straight to the left of the camera) to 1 (straight to its right).
    step(heard) {
      if (!names.length) return
      const free = names.filter((name) => !lately.includes(name))
      const name = free[Math.floor(random() * free.length)]
      // (only a step that was taken counts among those heard last: one refused while the sounds are off does not)
      if (!sfx.play(name, { kind: 'step', unasked: true, ...voiceOf(heard, spread) })) return
      lately.push(name)
      if (lately.length > Math.min(2, names.length - 1)) lately.shift()
    },
    // she sets off: her first step comes in a moment, and the sound is set going for it if it stands still
    ahead() { sfx.rouse() },
    // the steps are fetched when she has come into the room
    warm() { sfx.warm('step') },
  }
}
