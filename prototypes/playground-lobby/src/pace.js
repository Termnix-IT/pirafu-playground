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
