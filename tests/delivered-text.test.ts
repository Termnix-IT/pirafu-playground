import { describe, expect, it } from 'vitest'
import { holds, holdsWhole, readingsOf } from '../scripts/delivered-text.mjs'

const title = '管理ツール "β" の紹介'
const escaped = [...title].map((c) => (c.charCodeAt(0) > 126 ? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}` : c)).join('')
const whole = (text: string, value = title) => holdsWhole(readingsOf(text), value)

describe('Finding text in what is delivered', () => {
  it.each([
    ['double quotes', `{title:${JSON.stringify(title)}}`],
    ['single quotes', `{title:'${title}'}`],
    ['backticks', `{title:\`${title}\`}`],
    ['escaped characters', `{title:'${escaped}'}`],
    ['data inside a string', `JSON.parse(${JSON.stringify(JSON.stringify({ title }))})`],
    ['data inside backticks', `JSON.parse(\`${JSON.stringify({ title }).replaceAll('\\', '\\\\')}\`)`],
    ['data inside a page', `<div data-work="{&quot;title&quot;:&quot;${escaped.replaceAll('"', '\\&quot;')}&quot;}"></div>`],
    ['a page', '<h1>\n  管理ツール &quot;&#x3b2;&quot; の紹介\n</h1>'],
  ])('finds a whole string written with %s', (_, text) => {
    expect(whole(text)).toBe(true)
  })
  it('finds one that holds a line break', () => {
    expect(whole('{description:`一行目\\n二行目`}', '一行目\n二行目')).toBe(true)
    expect(whole('{description:`一行目\n二行目`}', '一行目\n二行目')).toBe(true)
  })
  it('passes over a word that is only part of something else', () => {
    expect(whole('.a{overflow:hidden}', 'hidden')).toBe(false)
    expect(whole('{text:`hidden from view`}', 'hidden')).toBe(false)
    expect(whole('{text:`公開中`}')).toBe(false)
  })
  it('finds an address with its slashes escaped, and within a longer one', () => {
    const url = 'https://example.com/work/'
    expect(holds(readingsOf('{"url":"https:\\/\\/example.com\\/work\\/?a=1"}'), url)).toBe(true)
    expect(holds(readingsOf('{url:`https://example.com/other/`}'), url)).toBe(false)
  })
  it('reads through bytes that are no text at all', () => {
    expect(() => readingsOf('\\u{ffffff}\\u12&#x999999;\\')).not.toThrow()
  })
})
