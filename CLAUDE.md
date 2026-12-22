# CLAUDE.md

Pirafu2411 Playground は、個人制作のWebアプリ・ミニゲーム・ツールを紹介する静的Portalである。本番は https://pirafu2411.pages.dev 。作品本体はそれぞれ独立したリポジトリとCloudflare Pagesで公開し、このPortalは作品の掲載情報だけを持つ。掲載情報の生成と登録PRの作成は、別リポジトリの pirafu CLI（Termnix-IT/pirafu-cli）が担う。

設計の判断理由、データ契約、CLIの仕様、公開の手順は [docs/設計と実装計画.md](docs/設計と実装計画.md) にまとまっている。このファイルには、作業のたびに必要な要点だけを書く。

## コマンド

```powershell
npm run dev            # カタログを生成して開発サーバーを起動（作品JSONや画像を変えたら再起動する）
npm run verify         # Lint → 型検査 → 単体・UIテスト → 本番ビルド → 配信物検査
npm run test:e2e       # ビルド済みdistをChromiumで操作確認（先にverifyかbuildを実行する）
npm run browser:install  # e2e用Chromiumの導入（npm ci後は入れ直す）
npm run catalog:check  # 作品レコードと画像だけを検査
```

内蔵ブラウザで確認するときは、`.claude/launch.json` の `portal-dev`（port 5173）を `preview_start` で起動する。ブラウザペインが非表示のままだと描画が止まり、View Transitionsやアニメーションが完了しない。動きを確認するときはペインを表示する。

## 構成

- `src/features/catalog/`：検索・絞り込み・並べ替え・関連作品を返す純粋関数。表示から独立させ、`tests/catalog-selectors.test.ts`で検査する。
- `src/features/playground/`：404ページの文字タイルのパズルの規則（純粋関数）。`tests/tile-puzzle.test.ts`で検査する。パズルは本物のボタンで作り、キーボードでも遊べるようにする。
- `src/pages/`・`src/components/`・`src/styles/base.css`：画面。配色・余白・角丸は`base.css`冒頭のCSS変数にまとめている。
- `src/data/catalog.ts`：生成済みカタログ（`src/data/generated/`）を読む境界。生成物は手で編集もcommitもしない。
- `src/data/changelog.ts`：「このサイトについて」に出す更新履歴。新しい順に手書きする。
- `catalog/`：作品レコード（`projects/<id>.json`）と元画像（`media/<id>/`）。`contracts/v1/`のJSON Schemaで検証する。
- `prototypes/playground-lobby/`：3Dのロビー。`npm run build`は`scripts/build-lobby.mjs`でロビーを`dist/lobby/`へ出力する。本番では`/lobby/`で公開する。Portalとは別のページで、Portalのヘッダーにある「ロビー」から`<a>`でリンクしている。公開する3D空間と静止画には、Gitで管理している`space/`の写しを使う。3D空間を作り直したら、`node scripts/publish-space.mjs`で`space/`へ写してcommitする。ロビーのBGMには、Gitで管理している`bgm/`のMP3と、曲の一覧（`tracks.json`）を使う。`tracks.json`には、曲を切れ目なくくり返すためのループの場所（`loops`）も書く。元のWAVはGitに入れず、`node scripts/bgm.mjs`で、ループに合わせて切ったMP3に変換してcommitする。`loops`を書き換えたら、MP3も作り直す。作り直さないと、配信物の検査で落ちる。ロビーの効果音と環境音には、Gitで管理している`sound/`のMP3と、音の一覧（`sounds.json`）を使う。元のWAVはGitに入れず、`node scripts/sound.mjs`でMP3に変換してcommitする。`sound/`に置く音のファイルは、一覧にあるものだけにする。BGMも効果音も環境音も、`src/audio.js`の1つの出力を通して鳴らすので、音を足すときに別の出力を作らない。ロビーの部屋の住人（VRMのキャラクター）には、Gitで管理している`character/`のWeb用モデルを使う。元のVRMはGitに入れず、`node prototypes/playground-character/tools/build-web.mjs`でWeb用モデルに変換したものをcommitする。手順は`prototypes/playground-lobby/運用手順.md`にある。ロビーの画面には、押すものを見分けるための最小限の文字だけを出し、説明文や補足を足さない。画面に出る文字は、`tests/e2e/lobby.spec.ts`が全部を照合する。
- `src/assets/`：トップにあるロビーへの案内に使う、部屋の写真を置く。`node prototypes/playground-lobby/scripts/render-room.mjs`（ロビーの開発サーバーが必要）で撮る。部屋や住人の見た目を変えたら撮り直す。
- `scripts/sitemap.mjs`：`sitemap.xml`の内容を作る。載せるのは、トップ、「このサイトについて」、一覧に掲載している作品のページだけにする。ビルド時に`vite.config.ts`が書き出し、`verify-dist.mjs`が照合する。
- `scripts/verify-dist.mjs`：配信物を許可リストで検査する。非掲載作品の文字列や停止中のURLが配信物に紛れ込んでいないかも確かめる。
- `public/`：固定ファイルとして、`_headers`（CSPなど）、ファビコン、ホーム画面用アイコン、OGP画像、`robots.txt`、テーマの初期化スクリプト（`theme.js`）だけを置く。

## 作品の掲載と更新

- 実作品のレコードは`catalog/projects/`を直接編集しない。作品側の`pirafu.yaml`を原本として、`/pirafu-publisher` Skill（pirafu CLIの`register --update`）で登録・更新PRを作る。直接編集すると、作品側の原本とPortalの内容がずれる。
- CLIの登録ブランチ（`pirafu/register/<作品ID>`）は、CLI以外の方法で更新しない。`gh pr update-branch`などでCLI以外のコミットが入ると、CLIは次の登録更新を終了コード7で止める。登録PRがBEHINDにならないよう、登録PRはほかのPRより先にmergeされる順番にする。止まった場合は、そのブランチに未mergeの登録が残っていないことを確かめ、利用者の承認を得てリモートブランチを削除してから、CLIで計画し直す。
- 構成サンプル（`sample-*`）は一覧に出さない。Webアプリとツールのサンプルはhidden、showcase表示を確かめる`sample-unlisted`は一覧外（unlisted）にしている。e2eテストは実作品DOPASWEEPERと`sample-unlisted`を使うので、これらの掲載状態を変えたらe2eも直す。
- 作品の掲載・更新やサイトの目に見える変更をしたら、`src/data/changelog.ts`に1件足す。サイトの変更は`area`（ページ・文章・画像・システム）と、見る人が気づく変化を書いた`text`（「3Dのロビーを公開」のように、名詞で終える短い文）を指定する。`area`が「システム」の項目は、トップの最新の更新には出ない（全件の履歴には出る）。作品は`projectId`と`action`（追加・更新）だけを指定すると、表示が「DOPASWEEPERを追加」の形に自動でそろう。同じ日・同じ対象の項目がすでにあれば、足さない。日付順、作品IDの実在、同じ日の重複はテストが検査する。
- サイトの文章は、個人のサイトらしい素直なです・ます調で書く。「制作拠点」「紹介します」「一新しました」のような硬い言い回し、「つくったものが、あそび場に。」のようなキャッチコピー風の標語、「01 / PLAY」のような飾りの番号、「アンロック！」のような大げさな言葉、見る人に関係ない仕組みの説明は入れない。

## 画面の約束事

- アクセシビリティ：本物のリンクとボタンを使い、クリック可能なdivを作らない。開発状況などの状態は、色だけでなく記号や文字でも示す。ホバーだけで成り立つ操作を作らない。
- ヘッダーのメニューとカテゴリーのチップは、選択状態で文字の太さを変えない。太さが変わると幅が変わり、切り替えのたびに文字がずれる。
- トップは作品が主役なので、作品の行より上に遊びや飾りの要素を足さない。ロビーへの案内も作品の行より下に置く。パズルは404ページのおまけだけにしている。検索欄は外してあり、検索の純粋関数とURLの`q`・`status`による絞り込みだけを残している。
- 演出はReact 19の`<ViewTransition>`で付けている。これは`BrowserRouter`がURL更新を`startTransition`で反映することを前提にしているので、`useTransitions={false}`を指定しない。`prefers-reduced-motion`ではCSSで動きを止める。
- CSPは`script-src`・`style-src`・`img-src`とも`'self'`だけを許可している。外部CDN・外部画像・外部のWebフォント配信は使わない。フォントはFontsourceのnpmパッケージで同梱している（`src/main.tsx`）。日本語フォントの`@font-face`は大きいので`src/styles/fonts-ja.ts`に分けて動的importし、初回描画を止めないようにしている。フォントは`.woff2`だけを配信し、小さな素材も`data:`URLに埋め込まない（`vite.config.ts`）。CSSの`data:`画像もCSPで止まる。Reactの`style`プロップ（CSSOM経由）は使えるが、HTMLの`style`属性は使えない。
- 配色はライト・ダークの2テーマで、`<html data-theme>`と`base.css`冒頭のテーマ別CSS変数で切り替える。色は変数で書き、固定の色を直接書かない。どちらのテーマでも文字のコントラストを確かめる。色は作品の画面写真に任せ、サイト側の塗りは起動ボタンの`--accent`（文字は`--on-accent`）と、選択中のチップなどの`--inverse`（文字は`--on-inverse`）だけにする。強調文字には`--accent-text`、フォーカスの輪には`--focus`を使う。面は細い線（`--line`）で区切り、影は付けない。カテゴリーは色分けせず文字で示す。テーマの初期化は`public/theme.js`（描画前に実行）と`src/app/theme.ts`が同じキー`pirafu-theme`を使う。
- `public/`へファイルを足すときは、`scripts/verify-dist.mjs`の許可リストも更新する。更新しないとビルドの検査で落ちる。
- OGPはPortalの中で共通にし、ロビーだけ専用にしている。`og:url`と`og:image`は本番の絶対URLなので、ドメインを変えるときは、`index.html`、`prototypes/playground-lobby/index.html`、`public/robots.txt`、`scripts/sitemap.mjs`も直す。
- 作品の画像は`WorkImage`で表示する。`<img>`に元のPNGを直接指定すると、幅に合わせた軽いWebPが使われない。

## Git・PR

- mainは保護されている。PRを作り、必須チェック Verify（ubuntu-latest / windows-latest）を通し、squashでmergeする。mainはbaseに追いついている必要がある（strict）。
- mainへのmergeが承認されたPRは、作成直後に`gh pr merge <番号> --squash --auto --match-head-commit <SHA>`で自動mergeを予約する。CIの完了は待たない（ポーリングしない）。
- 同じbaseから作った複数のPRは、1つがmergeされると残りがBEHINDになる。`gh pr update-branch`で追従させたら、新しい先頭コミットで自動mergeを予約し直す。
- mainへのmergeはCloudflare Pagesの本番公開につながる。`docs/`だけの変更はPagesのビルド対象から外している。
