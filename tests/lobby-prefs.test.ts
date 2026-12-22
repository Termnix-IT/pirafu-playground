import { describe, expect, it } from 'vitest'
import { readPrefs } from '../prototypes/playground-lobby/src/prefs.js'

const defaults = { scene: 'sky', time: 'auto', volume: 60, opaque: false }
const choices = { scene: ['sky', 'cloud'], time: ['auto', 'night'] }
const read = (kept: unknown) => readPrefs(typeof kept === 'string' ? kept : JSON.stringify(kept), defaults, choices)

describe('Settings of the lobby', () => {
  it('keeps what the visitor chose', () => {
    expect(read({ scene: 'cloud', time: 'night', volume: 20, opaque: true })).toEqual({ scene: 'cloud', time: 'night', volume: 20, opaque: true })
  })
  it('falls back for the setting that holds no choice of its own, and keeps the others', () => {
    expect(read({ scene: 'space', time: 'night', volume: '20', opaque: 'yes' })).toEqual({ ...defaults, time: 'night' })
  })
  it('keeps levels between 0 and 100', () => {
    expect(read({ volume: 480 }).volume).toBe(100)
    expect(read({ volume: -3 }).volume).toBe(0)
  })
  it('takes nothing that is not a setting', () => {
    expect(read({ scene: 'cloud', other: 1 })).toEqual({ ...defaults, scene: 'cloud' })
  })
  it('begins anew from what cannot be read', () => {
    for (const kept of [null, undefined, '', '{', 'null', '3', '[]']) expect(readPrefs(kept, defaults, choices)).toEqual(defaults)
  })
})
