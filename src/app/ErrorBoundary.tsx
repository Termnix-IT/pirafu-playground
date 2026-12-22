import { Component } from 'react'
import type { ReactNode } from 'react'

// Keeps an unexpected error from blanking the whole page: it says so and offers the way back to the works.
// `resetKey`: once it changes (another page is opened), the children are tried again.
// The link is a plain one, so the app is loaded afresh whatever state it was left in.
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  componentDidUpdate(previous: { resetKey?: string }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <div className="container page" role="alert">
      <div className="not-found__text">
        <h1 tabIndex={-1}>ページを表示できませんでした</h1>
        <p>もう一度読み込むか、作品一覧から開き直してください。</p>
        <a href="/" className="play-button">作品一覧へ</a>
      </div>
    </div>
  }
}
