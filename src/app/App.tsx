import { useEffect, useRef } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router'
import type { Catalog } from '../features/catalog/types'
import { findProject } from '../features/catalog/selectors'
import { CatalogPage } from '../pages/CatalogPage'
import { ProjectPage } from '../pages/ProjectPage'
import { AboutPage } from '../pages/AboutPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { ThemeToggle } from '../components/ThemeToggle'
import { ErrorBoundary } from './ErrorBoundary'

// "/about/" is the same page as "/about": the router matches both, so the title and the menu do too.
const withoutTrailingSlash = (pathname: string) => pathname.replace(/\/+$/u, '') || '/'

// The element a hash points at. A malformed hash ("#%E0%A4%A") points at nothing.
function hashTarget(hash: string): HTMLElement | null {
  if (!hash) return null
  try { return document.getElementById(decodeURIComponent(hash.slice(1))) } catch { return null }
}

function RouteAccessibility({ catalog }: { catalog: Catalog }) {
  const { pathname: path, hash, key } = useLocation()
  const pathname = withoutTrailingSlash(path)
  const previousPath = useRef<string | null>(null)
  useEffect(() => {
    const match = /^\/projects\/([^/]+)$/u.exec(pathname)
    const project = match ? findProject(catalog.projects, match[1]) : undefined
    const title = pathname === '/' ? '作品一覧' : pathname === '/about' ? 'このサイトについて' : project?.title
    document.title = `${title ?? 'ページが見つかりません'} | Pirafu2411 Playground`
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]')
    if (!robots) { robots = document.createElement('meta'); robots.name = 'robots'; document.head.append(robots) }
    // Pages that do not exist answer with this same HTML and status 200, so they have to say so here.
    robots.content = !title || project?.visibility === 'unlisted' ? 'noindex, nofollow' : 'index, follow'
  }, [pathname, catalog])
  useEffect(() => {
    const changedPage = previousPath.current !== null && previousPath.current !== pathname
    previousPath.current = pathname
    // The staggered entrance is for the first page load only; later page changes use view transitions.
    if (changedPage) document.documentElement.dataset.navigated = ''
    // A hash brings its target into view and moves the focus there (to the heading, if it is a section), also when
    // the page is opened at that address. Otherwise the heading of a new page takes focus, which also brings the
    // top of the page into view. Nothing takes focus on a plain first load.
    const target = hashTarget(hash)
    if (target) {
      const focused = (target.matches('section') && target.querySelector<HTMLElement>('h2')) || target
      if (!focused.hasAttribute('tabindex')) focused.tabIndex = -1
      focused.focus({ preventScroll: true })
      target.scrollIntoView()
      // On a reload the browser also puts the page back where it was, before the fonts have settled the layout, and the
      // heading ends up under the header. At an address with a hash the place is ours to choose.
      history.scrollRestoration = 'manual'
      return () => { history.scrollRestoration = 'auto' }
    }
    if (changedPage) document.querySelector<HTMLElement>('main h1')?.focus()
    // (`key`: the same address chosen again scrolls again)
  }, [pathname, hash, key])
  return null
}

const navItems = [
  { to: '/', label: '作品', matches: (pathname: string) => pathname === '/' || pathname.startsWith('/projects/') },
  { to: '/about', label: 'このサイトについて', matches: (pathname: string) => pathname === '/about' },
]

// Every item keeps the same font weight so labels never shift; the selected item is underlined.
function SiteNav() {
  const pathname = withoutTrailingSlash(useLocation().pathname)
  return <nav aria-label="メインナビゲーション" className="site-nav">
    {navItems.map((item) => {
      const selected = item.matches(pathname)
      return <Link key={item.to} to={item.to} className={selected ? 'is-selected' : undefined}
        aria-current={pathname === item.to ? 'page' : selected ? 'true' : undefined}>
        <span className="nav-label">{item.label}</span>
      </Link>
    })}
    {/* The 3D lobby is a page of its own (scripts/build-lobby.mjs), outside this app: a plain link, loaded in full. */}
    <a href="/lobby/"><span className="nav-label">ロビー</span></a>
  </nav>
}

export function App({ catalog }: { catalog: Catalog }) {
  const { pathname } = useLocation()
  return <>
    <a className="skip-link" href="#main">本文へ移動</a>
    <header className="site-header">
      <div className="site-header__inner container">
        <Link to="/" className="site-logo">Pirafu2411 Playground</Link>
        <div className="header-actions">
          <SiteNav />
          <ThemeToggle />
        </div>
      </div>
    </header>
    <main id="main" tabIndex={-1} className="site-main">
      <ErrorBoundary resetKey={pathname}>
        <Routes>
          <Route path="/" element={<CatalogPage catalog={catalog} />} />
          <Route path="/projects/:id" element={<ProjectPage catalog={catalog} />} />
          <Route path="/about" element={<AboutPage catalog={catalog} />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </ErrorBoundary>
    </main>
    <footer className="site-footer">
      <div className="site-footer__inner container">
        <p className="site-footer__name">Pirafu2411 Playground</p>
        <Link to="/about">このサイトについて</Link>
      </div>
    </footer>
    <RouteAccessibility catalog={catalog} />
  </>
}
