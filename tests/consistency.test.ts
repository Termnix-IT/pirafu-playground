// @vitest-environment jsdom
// Values that are written down in more than one place, because the places cannot read one another.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { markedFiles, originOf } from '../prototypes/playground-assets/ai-origin.mjs'
import { applyTheme, storeTheme, THEME_KEY } from '../src/app/theme'

const read = (name: string) => readFileSync(name, 'utf8')   // (the tests run at the root of the repository)

describe('Color theme', () => {
  const bootstrap = () => { new Function(read('public/theme.js'))(); return document.documentElement.dataset.theme }
  beforeEach(() => { window.localStorage.clear(); delete document.documentElement.dataset.theme })

  it('is applied before the first paint from where the app keeps it', () => {
    for (const theme of ['dark', 'light'] as const) {
      storeTheme(theme)
      expect(window.localStorage.getItem(THEME_KEY)).toBe(theme)
      expect(bootstrap()).toBe(theme)
    }
  })
  it('gives the browser the background of the page', () => {
    const css = read('src/styles/base.css')
    const background = (selector: string) => css.slice(css.indexOf(`\n${selector} {\n  color-scheme`)).match(/--bg: (#[0-9a-f]{6});/)?.[1]
    const backgrounds = { light: background(':root'), dark: background(':root[data-theme="dark"]') }
    expect(backgrounds.light).toBeDefined()
    expect(backgrounds.dark).not.toBe(backgrounds.light)
    const meta = document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }))
    for (const theme of ['light', 'dark'] as const) {
      applyTheme(theme)
      expect(meta.content).toBe(backgrounds[theme])
    }
    meta.remove()
    expect(read('index.html')).toContain(`<meta name="theme-color" content="${backgrounds.light}" />`)
  })
})

describe('Content security policy', () => {
  it('is the same for the lobby on its own as for the site', () => {
    const site = read('public/_headers').match(/^\s*Content-Security-Policy: (.+?)\s*$/m)?.[1]
    expect(site).toContain("default-src 'self'")
    expect(read('prototypes/playground-lobby/vite.config.js').match(/^const CSP = "(.+)"$/m)?.[1]).toBe(site)
  })
})

describe('Node.js', () => {
  it('has one major version in .node-version, engines and @types/node', () => {
    const { engines, devDependencies } = JSON.parse(read('package.json'))
    const major = read('.node-version').trim().split('.')[0]
    expect(major).toMatch(/^\d+$/)
    expect(engines.node).toMatch(new RegExp(`^>=${major}\\.\\d+\\.\\d+ <${Number(major) + 1}$`))
    expect(devDependencies['@types/node'].split('.')[0]).toBe(major)
  })
})

describe('Music of the lobby', () => {
  it('holds only songs downloaded from Suno on a paid plan', () => {
    const { groups } = JSON.parse(read('prototypes/playground-lobby/bgm/tracks.json')) as { groups: { tracks: string[] }[] }
    const { generation, tracks } = JSON.parse(read('prototypes/playground-audio/bgm/generation.json')) as { generation: { plan: string }, tracks: { lobbyTrack?: string, generatedAt?: string, download?: { status: string, plan: string } }[] }
    expect(generation.plan).toMatch(/^(?:Pro|Premier)/)
    const published = groups.flatMap((group) => group.tracks)
    expect(published.length).toBeGreaterThan(0)
    for (const id of published) {
      const records = tracks.filter((track) => track.lobbyTrack === id)
      expect(records, `${id} has one record in generation.json`).toHaveLength(1)
      expect(records[0].download, id).toMatchObject({ status: '取得済み', plan: expect.stringMatching(/^(?:Pro|Premier)$/) })
    }
  })
})

describe('Files made with generative AI', () => {
  it('say so themselves', async () => {
    const files = await markedFiles()
    expect(files.length).toBeGreaterThan(1)
    // A new file without the mark gets it from: node prototypes/playground-assets/ai-origin.mjs
    expect(files.filter(({ file, type }) => originOf(readFileSync(file)) !== type).map(({ file }) => file)).toEqual([])
  })
})
