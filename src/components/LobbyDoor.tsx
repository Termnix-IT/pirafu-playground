import day1280 from '../assets/lobby-day-1280.webp'
import day640 from '../assets/lobby-day-640.webp'
import night1280 from '../assets/lobby-night-1280.webp'
import night640 from '../assets/lobby-night-640.webp'
import { ArrowRightIcon } from './Icons'

// The way to the 3D lobby, under the works: a photograph of the room itself (prototypes/playground-lobby/scripts/
// render-room.mjs), by day on the light theme and by night on the dark one. The picture of the other theme is
// display: none and lazy, so the browser does not fetch it. The lobby is a page of its own: a plain link.
export function LobbyDoor() {
  const photo = (theme: 'light' | 'dark', small: string, large: string, alt: string) => <img className={`lobby-door__photo lobby-door__photo--${theme}`}
    src={large} srcSet={`${small} 640w, ${large} 1280w`} sizes="(min-width: 75rem) 69rem, 100vw" width={1280} height={548} loading="lazy"
    alt={alt} />
  return <section className="lobby-door" aria-labelledby="lobby-title">
    <div className="lobby-door__frame">
      {photo('light', day640, day1280, '昼の海の上にある部屋。机の端末にゲームやツールの画面が映り、薄緑の長い髪の住人が立っている')}
      {photo('dark', night640, night1280, '夜の海の上にある部屋。机の端末にゲームやツールの画面が映り、薄緑の長い髪の住人が立っている')}
    </div>
    <div className="lobby-door__text">
      <h2 id="lobby-title">ロビー</h2>
      <p>作品を3Dの部屋に並べたロビーもあります。部屋の明るさは、見る時刻に合わせて変わります。<span className="lobby-door__small">スマートフォンでは空の景色だけを表示します。部屋を見るには、ロビーの設定で切り替えてください。</span></p>
    </div>
    <a href="/lobby/" className="button lobby-door__link">ロビーへ行く<ArrowRightIcon size={18} /></a>
  </section>
}
