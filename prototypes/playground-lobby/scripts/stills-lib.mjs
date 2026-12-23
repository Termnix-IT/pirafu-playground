// The stills of the room there are to be: one for every time of day and scene, each in three sizes. Shared by
// render-stills.mjs, which takes them, and publish-space.mjs, which lets no incomplete set go out.

// the hours match the middle of each phase the lobby tells apart (main.js: phaseOf)
export const PHASES = { morning: 7.6, day: 12.5, evening: 18.2, night: 22 }
export const SCENES = ['sky', 'cloud', 'water']
// whole, for small screens (-s), and the view out of the window for the settings (-t)
export const SIZES = ['', '-s', '-t']
export const STILL_FILES = Object.keys(PHASES).flatMap((phase) => SCENES.flatMap((scene) => SIZES.map((size) => `${phase}-${scene}${size}.webp`)))
