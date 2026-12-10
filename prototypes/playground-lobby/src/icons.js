// Line icons drawn for the lobby. Square caps and mitred joins keep them as sharp as the slabs they sit on.
// (The entries of the dock have pictures of their own: src/nav-icons.)
// Every icon is decorative: the text beside it, or the name and the state of its button, carries the meaning.
const PATHS = {
  sky: '<path d="M8.4 12a3.6 3.6 0 1 0 7.2 0 3.6 3.6 0 1 0-7.2 0zM12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18"/>',
  moon: '<path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7z"/>',
  cloud: '<path d="M7.5 18h9.2a3.8 3.8 0 0 0 .5-7.57A5.6 5.6 0 0 0 6.5 11.3 3.4 3.4 0 0 0 7.5 18z"/>',
  water: '<path d="M3 9c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>',
  clock: '<path d="M4.5 12a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0zM12 7.5V12l3 2"/>',
  rise: '<path d="M3.5 17.5h17M7 17.5a5 5 0 0 1 10 0M12 4v4.5M9.5 6.5L12 4l2.5 2.5M5.2 11.2l1.5 1.5M18.8 11.2l-1.5 1.5"/>',
  set: '<path d="M3.5 17.5h17M7 17.5a5 5 0 0 1 10 0M12 8.5V4M9.5 6L12 8.5 14.5 6M5.2 11.2l1.5 1.5M18.8 11.2l-1.5 1.5"/>',
  out: '<path d="M7.5 16.5l9-9M9.5 7.5h7v7"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  pause: '<path d="M8.5 6v12M15.5 6v12"/>',
  play: '<path d="M8.5 6l9.5 6-9.5 6z"/>',
  updates: '<path d="M5.5 4.5h13v15h-13zM8.5 9h7M8.5 12.5h7M8.5 16h4"/>',
  retry: '<path d="M5.5 12a6.5 6.5 0 1 0 2-4.7M5.5 5v3.5H9"/>',
  prev: '<path d="M14 6.5L8.5 12l5.5 5.5"/>',
  next: '<path d="M10 6.5l5.5 5.5-5.5 5.5"/>',
  // the music: a speaker that sounds, and one that is crossed out
  sound: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3zM15.2 9.4a3.7 3.7 0 0 1 0 5.2M17.8 6.9a7.2 7.2 0 0 1 0 10.2"/>',
  mute: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3zM15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  // something that did not work
  alert: '<path d="M12 4.5l8.5 14.5h-17zM12 10.5v4M12 16.6v.3"/>',
}

export function icon(name, size = 20) {
  return `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${PATHS[name] ?? ''}</svg>`
}

// The site's mark: the pixel "P" of the portal's favicon, in one colour so that it sits in the title bar.
export const MARK = '<svg class="mark-svg" viewBox="0 0 7 9" width="14" height="18" aria-hidden="true" focusable="false" shape-rendering="crispEdges"><path d="M1 1h4v1h1v2h-1v1h-3v3h-1zM2 2v2h3v-2z" fill-rule="evenodd"/></svg>'
