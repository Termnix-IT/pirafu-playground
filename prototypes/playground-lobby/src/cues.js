// The moments of the lobby that a sound may answer: what the visitor has just done, and what the way in is showing.
// The lobby only says what happened, at the point where it is settled (a page is shown, a setting is kept), not where
// a key or a button was pressed: the keyboard, the pointer and Back then say the same thing once. Whoever makes
// the sound listens here (main.js hands the cues to sfx.js).
//
//   open  close      a sheet comes in, or goes (also the whole UI, hidden and shown again)
//   nav              from one page of the dock to another
//   item             another work of the same page
//   confirm          a work is opened            out     a link that leaves the site (a new tab)
//   change           a setting is changed        on off  a switch is turned
//   tick             a tab of the settings, or the topics turned by hand
//   hover  camera    the pointer of a mouse comes over an entry of the dock; the camera sets off
//   boot-power  boot-ring  boot-name  boot-icons  boot-open  boot-expand  boot-land  boot-skip
//                    the way in (intro/system.js says when each comes)
//   step             a foot of the resident comes down on the floor of the room (stage.js says how far away and to
//                    which side; footsteps.js makes it heard)
//   bgm  sky         not moments but news: the state of the music and its track; the hour and the view outside
const heard = new Set()

export function cue(name, detail = null) {
  for (const fn of heard) { try { fn(name, detail) } catch (err) { console.error(err) } }
}

/** Listens to every cue; returns a function that stops listening. */
export function onCue(fn) {
  heard.add(fn)
  return () => heard.delete(fn)
}

// The comparison page of prototypes/playground-audio holds the lobby in a frame and plays the candidate sounds
// itself: while developing, and only when asked with ?cues, the cues are passed on to it.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('cues') && parent !== window) {
  onCue((name, detail) => parent.postMessage({ lobbyCue: name, detail }, '*'))
}
