// Whether this machine keeps up with the level of quality it draws at, judged from the time between one frame and
// the next while 60 a second are asked for. It is asked once a frame, and says when the level is to go down a step.
//
// It leaves out the first 40 frames after a change of level, then looks at 60 frames together: where more than six
// in ten of them came late, the level goes down. Neither count is waited for longer than its frames would take at
// 35 ms each, just under 30 a second. So while no frame takes longer than that, the level is judged on the very
// frames it always was; and a run of slower frames, which used to be waited out for all hundred of them (8 seconds
// at 13 frames a second, minutes where a frame takes seconds), is found out within four seconds or so. Two
// seconds of slow frames among quick ones are enough, too, where they once were not: that is the price of it.
//
// A frame counts for 0.4 s at the most, however long it took. So one long halt (a program being compiled, the tab
// coming back) is one late frame among the others it is looked at with, and no machine goes down a level on fewer
// than four late frames in six.
export const PACE = {
  late: 24,       // ms since the frame before, past which a frame came late (60 a second is 16.7 ms)
  settle: 40,     // frames left out after a change of level
  judged: 60,     // frames looked at together
  bound: 35,      // ms a frame: neither count is waited for longer than its frames would take at this pace
  most: 400,      // ms that one frame counts for at the most
  share: 0.6,     // the share of late frames past which the level goes down
  early: 3,       // ms a frame may come before its time and still be drawn (putsOff)
  beats: 8,       // times the beat of the display is taken from (createBeat)
}

export function createPace() {
  let left = 0, leftFor = 0, frames = 0, time = 0, late = 0
  return {
    /** A frame was drawn `took` ms after the one before. True when the level is to go down a step. */
    frame(took) {
      if (!(took > 0)) return false   // (not a time between two frames)
      const counted = Math.min(took, PACE.most)
      if (left < PACE.settle && leftFor < PACE.settle * PACE.bound) { left += 1; leftFor += counted; return false }
      frames += 1; time += counted
      if (took > PACE.late) late += 1
      if (frames < PACE.judged && time < PACE.judged * PACE.bound) return false
      const down = late > frames * PACE.share
      frames = 0; time = 0; late = 0
      if (down) { left = 0; leftFor = 0 }
      return down
    },
    /** The level was changed: the judging begins anew, after a moment to settle. */
    reset() { left = 0; leftFor = 0; frames = 0; time = 0; late = 0 },
  }
}

// The beat of the display: the time from one callback of the browser to the next, where the browser was not kept
// waiting. That is so after a callback at which nothing was drawn (`rest`): the page has nothing to do then, and
// the next callback comes when the display is drawn anew. After a frame was drawn it need not be so: the next
// callback may come two or three beats later, and a fast display would be taken for a slow one. But it never comes
// sooner than the display is drawn anew; so a time after a frame is taken too where it is shorter (by half a
// millisecond) than the beat is taken for: the window is on a faster display now, or the beat is uneven.
//
// The beat is the second shortest of the last eight such times (at least two), so that it is known soon, follows
// the window to another display, and is neither lengthened by a callback that came late for once nor shortened by
// one that came out of step. Times that no display has (under 2 ms, over 50 ms) are passed over. It is not
// forgotten with time: while every callback is drawn there is nothing new to take it from.
//
// It may be taken for longer than it is where the browser itself is slow to call after a callback passed over
// (most of eight times): the lobby then draws as for a display of that beat (putsOff), which is what the browser
// gives it, until callbacks are passed over again.
export function createBeat() {
  const seen = []
  let last = null, rested = false, beat = 0
  return {
    /** The browser called, at `now`. Gives the beat in ms, or 0 while it is not known. */
    at(now) {
      const gone = now - last
      if (last !== null && gone >= 2 && gone <= 50 && (rested || (beat > 0 && gone < beat - 0.5))) {
        seen.push(gone)
        if (seen.length > PACE.beats) seen.shift()
        beat = seen.length >= 2 ? [...seen].sort((a, b) => a - b)[1] : 0
      }
      last = now
      rested = false
      return beat
    },
    /** Nothing is drawn at this callback, and nothing else keeps the browser waiting. */
    rest() { rested = true },
  }
}

/**
 * Whether a callback of the browser is passed over, `since` ms after the frame before, where `target` frames a
 * second are wanted: it is while the frame would come too early (by more than PACE.early).
 *
 * At the full rate there is one case more. On a display whose beat is a little shorter than the time wanted (75 Hz:
 * 13.3 ms against 16.7), every callback would come too early, and every other one would be drawn, 26.7 ms apart:
 * each frame late (pace: over 24 ms), by the lobby's own doing, and the level of quality would go down on a machine
 * that keeps up. So a callback is not passed over where the next one would come late, or within a millisecond of
 * it (times may be rounded to the millisecond): `beat` is the time to the next one (createBeat). Such a display, of
 * 73 to 83 Hz, is drawn at its own rate (one of 84 to 86 Hz too, where times are not rounded: passed over, its
 * frames are 23 to 24 ms apart, and not late either).
 *
 * This holds only where a whole beat has gone by since the frame before (but for the rounding); where less has,
 * the beat is not what it was taken for, and the callback is passed over as ever. So frames drawn in this way are
 * 10.75 ms apart at the least, whatever the beat is taken for: 93 a second at the most.
 */
export function putsOff(since, target, beat = 0) {
  if (since >= 1000 / target - PACE.early) return false
  return !(target >= 60 && beat > 0 && since > beat - 1.5 && since + beat > PACE.late - 1)
}
