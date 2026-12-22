// Visitor-facing update history shown on the home and About pages. Add new entries at the top.
// changelogText() writes the line of an entry: works read "{title}を追加/更新", the opening reads "サイトを公開",
// and a site change reads its own `text`, which says what a visitor would notice ("3Dのロビーを公開"), ending
// in a noun like the lines of the works. A site entry without `text` reads "サイトの{area}改善".
// Record one site entry per area and date; several changes to the same area on one day share it.
import type { CatalogProject } from '../features/catalog/types'

export type SiteArea = 'ページ' | '文章' | '画像' | 'システム'

export type ChangelogEntry =
  | { date: string; kind: 'site'; area: SiteArea; text?: string }
  | { date: string; kind: 'project'; projectId: string; action: '追加' | '更新' }
  | { date: string; kind: 'launch' }

export const changelog: ChangelogEntry[] = [
  { date: '2026-12-23', kind: 'site', area: 'ページ', text: 'ロビーの画面を作り直し、文字を減らして整理' },
  { date: '2026-12-22', kind: 'site', area: 'ページ', text: 'トップにロビーの紹介を追加' },
  { date: '2026-12-22', kind: 'site', area: '画像', text: '作品の画像に拡大表示を追加' },
  { date: '2026-12-22', kind: 'site', area: 'システム', text: '画像の読み込みを高速化し、ロビーの不具合を修正' },
  { date: '2026-12-14', kind: 'site', area: 'システム', text: '75 Hzのディスプレイでロビーの画質が下がる問題を修正' },
  { date: '2026-12-13', kind: 'site', area: 'システム', text: 'ロビーの画質の自動調整を、遅い端末で早く効くように変更' },
  { date: '2026-12-12', kind: 'site', area: 'ページ', text: 'ロビーに住人の若葉ひよりを追加' },
  { date: '2026-12-11', kind: 'site', area: 'ページ', text: 'ロビーにBGM、効果音、環境音を追加' },
  { date: '2026-12-10', kind: 'site', area: 'ページ', text: 'ロビーにXとYouTube、端末のキー操作を追加' },
  { date: '2026-12-09', kind: 'site', area: 'ページ', text: 'ロビーの入場演出を作り直し、奥の壁を撤去' },
  { date: '2026-12-07', kind: 'site', area: 'ページ', text: 'ロビーの入場演出を追加' },
  { date: '2026-12-06', kind: 'site', area: '文章', text: 'ロビーの紹介文を短く整理' },
  { date: '2026-12-06', kind: 'site', area: 'ページ', text: 'ロビーのパネルと枠を軽いデザインに変更' },
  { date: '2026-12-05', kind: 'site', area: 'ページ', text: 'ロビーにアイコンと、作品を選ぶ行を追加' },
  { date: '2026-12-03', kind: 'site', area: 'ページ', text: '3Dのロビーを公開' },
  { date: '2026-11-10', kind: 'site', area: 'ページ', text: 'トップページを、作品が並ぶ棚の形に変更' },
  { date: '2026-11-09', kind: 'site', area: 'ページ', text: 'トップページの線と塗りを軽く調整' },
  { date: '2026-11-08', kind: 'site', area: 'ページ', text: 'トップページを文字タイルの遊び場に変更' },
  { date: '2026-11-08', kind: 'site', area: '文章', text: 'サイトの文章を、内容をそのまま書く形に変更' },
  { date: '2026-10-27', kind: 'site', area: 'ページ', text: 'トップの紹介文と注目の作品を1つに統合' },
  { date: '2026-10-26', kind: 'project', projectId: 'poseref', action: '追加' },
  { date: '2026-10-18', kind: 'project', projectId: 'blue-archive-db', action: '追加' },
  { date: '2026-10-18', kind: 'project', projectId: 'dopasweeper', action: '更新' },
  { date: '2026-10-17', kind: 'site', area: 'ページ', text: 'ライトテーマと切り替えボタンを追加' },
  { date: '2026-10-17', kind: 'site', area: 'システム', text: '日本語フォントの読み込みを高速化' },
  { date: '2026-10-16', kind: 'site', area: 'ページ', text: 'デザインを作り直し、画面の切り替えに動きを追加' },
  { date: '2026-10-16', kind: 'site', area: '文章', text: 'サイトの文章を見直し' },
  { date: '2026-10-16', kind: 'site', area: '画像', text: 'ファビコンと共有用の画像を追加' },
  { date: '2026-10-16', kind: 'project', projectId: 'dopasweeper', action: '追加' },
  { date: '2026-10-15', kind: 'launch' },
]

// What the home page shows: the newest entries that say something to a visitor who comes for
// the first time. Fixes and tuning (システム) are on the full list of the About page only, and so is a work that is no
// longer on the list of works.
export function latestUpdates(count: number, projects: Pick<CatalogProject, 'id' | 'visibility'>[], entries = changelog): ChangelogEntry[] {
  const listed = new Set(projects.filter(({ visibility }) => visibility === 'public').map(({ id }) => id))
  return entries.filter((entry) => entry.kind === 'project' ? listed.has(entry.projectId) : entry.kind !== 'site' || entry.area !== 'システム').slice(0, count)
}

export function changelogText(entry: ChangelogEntry, projects: CatalogProject[]): string {
  switch (entry.kind) {
    case 'site': return entry.text ?? `サイトの${entry.area}改善`
    case 'launch': return 'サイトを公開'
    case 'project': return `${projects.find(({ id }) => id === entry.projectId)?.title ?? entry.projectId}を${entry.action}`
  }
}
