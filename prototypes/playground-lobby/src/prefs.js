// @ts-check
// The settings the visitor made here before, read with care: what is kept may come from an older lobby, or have been
// changed by hand. Every setting that does not hold one of its own choices falls back to its default by itself, and
// the others stay. (A scene that no longer exists used to stop the lobby for good: the page threw before the way in
// had begun, and threw again on every reload.)

/**
 * @template {Record<string, string | number | boolean>} T
 * @param {string | null | undefined} kept  what the storage holds
 * @param {T} defaults  every setting there is, with the value it begins with
 * @param {Record<string, readonly string[]>} choices  for each setting that is chosen from a list: the list. A setting
 *   that is a number is a level from 0 to 100; one that is true or false is a switch.
 * @returns {T}
 */
export function readPrefs(kept, defaults, choices) {
  /** @type {Record<string, unknown>} */
  let saved = {}
  try { saved = Object(JSON.parse(kept ?? '{}')) } catch { /* not readable: the defaults */ }
  /** @type {Record<string, string | number | boolean>} */
  const prefs = { ...defaults }
  for (const [key, usual] of Object.entries(defaults)) {
    const value = saved[key]
    if (typeof value !== typeof usual) continue
    if (typeof value === 'number') { if (Number.isFinite(value)) prefs[key] = Math.min(100, Math.max(0, value)) }
    else if (typeof value === 'boolean') prefs[key] = value
    else if (typeof value === 'string' && choices[key]?.includes(value)) prefs[key] = value
  }
  return /** @type {T} */ (prefs)
}
