import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { App } from '../src/app/App'
import { ErrorBoundary } from '../src/app/ErrorBoundary'
import type { Catalog, CatalogProject } from '../src/features/catalog/types'

const base: CatalogProject = {
  id: 'demo', title: 'ノート', description: '紹介文', category: 'apps', status: 'stable', tags: ['note'],
  featured: true, visibility: 'public', launch: { type: 'external', url: 'https://example.com/app/' },
  launchEnabled: true, screenshots: [],
}
function open(path = '/', project: CatalogProject = base) {
  const catalog: Catalog = { schemaVersion: 1, categories: [{ id: 'apps', label: 'Webアプリ' }], projects: [project] }
  return render(<MemoryRouter initialEntries={[path]}><App catalog={catalog} /></MemoryRouter>)
}

// jsdom has no layout, so it has no scrolling either.
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  // jsdom knows the element of a dialog, but not how to open one over the page.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})

describe('Portal user flows', () => {
  it('restores a bookmarked category and counts the matching works', () => {
    open('/?category=apps')
    expect(screen.getByRole('link', { name: 'Webアプリ' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('link', { name: 'すべて' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('status')).toHaveTextContent('1件')
    expect(screen.queryByRole('link', { name: '条件を解除' })).not.toBeInTheDocument()
  })
  it('names a search word that arrives in the URL and offers the way back to every work', async () => {
    open('/?q=ない作品&category=apps')
    expect(screen.getByRole('status')).toHaveTextContent('0件')
    expect(screen.getByText(/該当する作品がありません/)).toBeVisible()
    expect(screen.getByText('「ない作品」で絞り込んでいます。')).toBeVisible()
    expect(screen.getByRole('link', { name: 'すべて' })).toHaveAttribute('href', '/?q=%E3%81%AA%E3%81%84%E4%BD%9C%E5%93%81')
    await userEvent.click(screen.getByRole('link', { name: '条件を解除' }))
    expect(screen.getByRole('status')).toHaveTextContent('1件')
    expect(screen.getByRole('link', { name: 'Webアプリ' })).toHaveAttribute('aria-current', 'true')
  })
  it('shows every work when the address names a category that does not exist', () => {
    open('/?category=gone')
    expect(screen.getByRole('region', { name: 'すべての作品' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'すべて' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('1件')
  })
  it('leads to the lobby from under the works', () => {
    open()
    expect(within(screen.getByRole('region', { name: 'ロビー' })).getByRole('link', { name: 'ロビーへ行く' })).toHaveAttribute('href', '/lobby/')
  })
  it('leaves categories without a listed work out of the chips', () => {
    const catalog: Catalog = { schemaVersion: 1, categories: [{ id: 'apps', label: 'Webアプリ' }, { id: 'other', label: 'その他' }], projects: [base] }
    render(<MemoryRouter><App catalog={catalog} /></MemoryRouter>)
    const chips = screen.getByRole('navigation', { name: 'カテゴリー' })
    expect(within(chips).getAllByRole('link').map((link) => link.textContent)).toEqual(['すべて1', 'Webアプリ1'])
  })
  it('moves focus and changes the title after internal navigation', async () => {
    open()
    const works = screen.getByRole('region', { name: 'すべての作品' })
    await userEvent.click(within(works).getByRole('link', { name: 'ノート' }))
    expect(screen.getByRole('heading', { level: 1, name: 'ノート' })).toHaveFocus()
    expect(document.title).toBe('ノート | Pirafu2411 Playground')
    const link = screen.getByRole('link', { name: 'つかう（別タブ）' })
    expect(link).toHaveAttribute('href', 'https://example.com/app/')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })
  it('puts the launch link and the detail link on each row of the home page', () => {
    open()
    const row = screen.getByRole('article', { name: 'ノート' })
    expect(within(row).getByRole('link', { name: 'つかう（別タブ）' })).toHaveAttribute('href', 'https://example.com/app/')
    expect(within(row).getByRole('link', { name: 'ノートをくわしく見る' })).toHaveAttribute('href', '/projects/demo')
    expect(within(row).getByText('#note')).toBeVisible()
  })
  it('announces the solved HOME puzzle', async () => {
    open('/missing-page')
    const puzzle = screen.getByRole('group', { name: 'HOMEのタイルパズル' })
    // The first order is M E H O: swap M with H, then E with O.
    await userEvent.click(within(puzzle).getByRole('button', { name: 'M（1番目）' }))
    expect(within(puzzle).getByRole('button', { name: 'M（1番目）' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(puzzle).getByRole('button', { name: 'H（3番目）' }))
    await userEvent.click(within(puzzle).getByRole('button', { name: 'E（2番目）' }))
    await userEvent.click(within(puzzle).getByRole('button', { name: 'O（4番目）' }))
    expect(within(puzzle).getAllByRole('button').map((button) => button.textContent)).toEqual(['H', 'O', 'M', 'E'])
    expect(screen.getByText('HOMEの順に並びました。')).toBeInTheDocument()
  })
  it('moves a chosen tile with the arrow keys and moves focus without one', async () => {
    open('/missing-page')
    const puzzle = screen.getByRole('group', { name: 'HOMEのタイルパズル' })
    const first = within(puzzle).getByRole('button', { name: 'M（1番目）' })
    first.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(within(puzzle).getByRole('button', { name: 'E（2番目）' })).toHaveFocus()
    await userEvent.keyboard('{Enter}{ArrowLeft}')
    expect(within(puzzle).getByRole('button', { name: 'E（1番目）' })).toHaveFocus()
    expect(within(puzzle).getByRole('button', { name: 'M（2番目）' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '作品一覧へ' })).toHaveAttribute('href', '/')
  })
  it('keeps the single tab stop on the clicked tile after a click swap', async () => {
    open('/missing-page')
    const puzzle = screen.getByRole('group', { name: 'HOMEのタイルパズル' })
    await userEvent.click(within(puzzle).getByRole('button', { name: 'M（1番目）' }))
    await userEvent.click(within(puzzle).getByRole('button', { name: 'E（2番目）' }))
    const moved = within(puzzle).getByRole('button', { name: 'E（1番目）' })
    expect(moved).toHaveFocus()
    expect(within(puzzle).getAllByRole('button').filter((button) => button.tabIndex === 0)).toEqual([moved])
  })
  it('labels the launch link for games as playing', () => {
    open('/projects/demo', { ...base, category: 'games' })
    expect(screen.getByRole('link', { name: 'あそぶ（別タブ）' })).toHaveAttribute('href', 'https://example.com/app/')
  })
  it('never displays a launch link for disabled or showcase projects', () => {
    const view = open('/projects/demo', { ...base, launchEnabled: false })
    expect(screen.getByText('ただいま準備中です。')).toBeVisible()
    expect(screen.queryByRole('link', { name: /あそぶ|つかう/ })).not.toBeInTheDocument()
    view.unmount()
    open('/projects/demo', { ...base, launch: { type: 'showcase' }, launchEnabled: false })
    expect(screen.getByText('この作品は紹介だけです。')).toBeVisible()
    expect(screen.queryByRole('link', { name: /あそぶ|つかう/ })).not.toBeInTheDocument()
  })
  it('omits unlisted projects from the list but permits their detail with a noindex hint', () => {
    const view = open('/', { ...base, visibility: 'unlisted' })
    expect(screen.queryByRole('link', { name: 'ノート' })).not.toBeInTheDocument()
    view.unmount()
    open('/projects/demo', { ...base, visibility: 'unlisted' })
    expect(screen.getByRole('heading', { name: 'ノート' })).toBeVisible()
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  })
  it('switches between light and dark themes and remembers the choice', async () => {
    try {
      open()
      expect(document.documentElement.dataset.theme).toBe('light')
      await userEvent.click(screen.getByRole('button', { name: 'ダークテーマに切り替え' }))
      expect(document.documentElement.dataset.theme).toBe('dark')
      expect(window.localStorage.getItem('pirafu-theme')).toBe('dark')
      expect(screen.getByRole('button', { name: 'ライトテーマに切り替え' })).toBeVisible()
    } finally {
      delete document.documentElement.dataset.theme
      window.localStorage.removeItem('pirafu-theme')
    }
  })
  it('shows the update history on the About page', () => {
    open('/about')
    expect(screen.getByRole('heading', { level: 2, name: '更新履歴' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'このサイトについて', current: 'page' })).toBeVisible()
  })
  it('treats an address with a trailing slash as the same page', () => {
    const view = open('/about/')
    expect(document.title).toBe('このサイトについて | Pirafu2411 Playground')
    expect(screen.getByRole('link', { name: 'このサイトについて', current: 'page' })).toBeVisible()
    view.unmount()
    open('/projects/demo/')
    expect(document.title).toBe('ノート | Pirafu2411 Playground')
  })
  it('moves focus to the section named in the address, also on the first load', () => {
    const view = open('/about#changelog')
    expect(screen.getByRole('heading', { level: 2, name: '更新履歴' })).toHaveFocus()
    view.unmount()
    open('/?category=apps#works')
    expect(screen.getByRole('heading', { level: 2, name: 'すべての作品' })).toHaveFocus()
  })
  it('shows the page as usual when the hash is malformed', () => {
    open('/about#%E0%A4%A')
    expect(screen.getByRole('heading', { level: 1, name: 'このサイトについて' })).toBeVisible()
  })
  it('offers the way back to the works when a page fails to draw', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = () => { throw new Error('broken') }
    const view = render(<ErrorBoundary resetKey="/a"><Broken /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toHaveTextContent('ページを表示できませんでした')
    expect(screen.getByRole('link', { name: '作品一覧へ' })).toHaveAttribute('href', '/')
    view.rerender(<ErrorBoundary resetKey="/b"><p>次のページ</p></ErrorBoundary>)
    expect(screen.getByText('次のページ')).toBeVisible()
    quiet.mockRestore()
  })
  it('uses Not Found for missing projects and preserves text instead of rendering HTML', () => {
    const view = open('/projects/missing')
    expect(screen.getByRole('heading', { name: 'ページが見つかりません' })).toBeVisible()
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
    view.unmount()
    open('/projects/demo', { ...base, description: '<script>unsafe()</script>' })
    expect(screen.getByText('<script>unsafe()</script>')).toBeVisible()
    expect(document.querySelector('main script')).toBeNull()
  })
  it('replaces broken images with their description', () => {
    open('/projects/demo', { ...base, thumbnail: { src: '/generated/media/demo/image.png', alt: '画面の説明', width: 100, height: 60 } })
    fireEvent.error(screen.getByRole('img', { name: '画面の説明' }))
    expect(screen.getByRole('status')).toHaveTextContent('画像を表示できません：画面の説明')
    expect(screen.queryByRole('button', { name: /画面の説明/ })).not.toBeInTheDocument()
  })
  it('offers the lighter copies of an image to the browser', () => {
    open('/projects/demo', { ...base, thumbnail: { src: '/m/a.png', alt: '画面の説明', width: 900, height: 600, sources: [{ src: '/m/a-640.webp', width: 640 }, { src: '/m/a-900.webp', width: 900 }] } })
    expect(screen.getByRole('img', { name: '画面の説明' })).toHaveAttribute('srcset', '/m/a-640.webp 640w, /m/a-900.webp 900w')
  })
  it('opens an image large and moves to the others with the arrow keys', async () => {
    const image = (name: string) => ({ src: `/m/${name}.png`, alt: `${name}の画面`, width: 100, height: 60 })
    open('/projects/demo', { ...base, thumbnail: image('最初'), screenshots: [image('次')] })
    await userEvent.click(screen.getByRole('button', { name: /最初の画面/ }))
    const viewer = screen.getByRole('dialog', { name: '画像の拡大表示' })
    expect(within(viewer).getByRole('img', { name: '最初の画面' })).toBeVisible()
    fireEvent.keyDown(viewer, { key: 'ArrowRight' })
    expect(within(viewer).getByRole('img', { name: '次の画面' })).toBeVisible()
    expect(within(viewer).getByRole('status')).toHaveTextContent('2枚中2 / 2枚目')
    await userEvent.click(within(viewer).getByRole('button', { name: '次の画像' }))
    expect(within(viewer).getByRole('img', { name: '最初の画面' })).toBeVisible()
    await userEvent.click(within(viewer).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
