# CLAUDE.md

Pirafu2411 Playground は、個人制作のWebアプリ・ミニゲーム・ツールを紹介する静的サイトである。作品を一覧で見せるPortalと、3Dのロビー（`/lobby/`）からなり、どちらも https://pirafu2411.pages.dev で公開している。作品本体はそれぞれ別のリポジトリで開発して作品ごとのCloudflare Pagesで公開し、Portalは掲載情報だけを持つ。掲載情報と登録PRは、別リポジトリの pirafu CLI（Termnix-IT/pirafu-cli）が作る。

このファイルには、作業のたびに必要で、検査では守れない要点だけを書く。詳しい手順と理由は次の資料にある。

- [docs/設計と実装計画.md](docs/設計と実装計画.md)：設計の判断理由、データ契約、CLIの仕様、Pagesの設定、公開と停止の手順
- [ロビーの運用手順](prototypes/playground-lobby/運用手順.md)：3Dロビーの素材・音・住人・検査・公開の手順。ロビーを変える前に読む
- [3D空間の制作手順](prototypes/playground-3d/制作手順.md)：部屋の3DモデルをBlenderで作り直す手順

## コマンド

```powershell
npm run dev            # カタログを生成して開発サーバーを起動（作品JSONや画像を変えたら再起動する）
npm run verify         # Lint → 型検査 → 単体・UIテスト → 本番ビルド → 配信物検査
npm run test:e2e       # ビルド済みdistをChromiumで操作確認（先にverifyかbuildを実行する）
npm run browser:install  # e2e用Chromiumの導入（npm ci後は入れ直す）
npm run catalog:check  # 作品レコードと画像だけを検査
```

内蔵ブラウザで確認するときは、`.claude/launch.json` の `portal-dev`（port 5173）を `preview_start` で起動する。ブラウザペインが非表示のままだと描画が止まり、View Transitionsやアニメーションが完了しないので、動きを確認するときはペインを表示する。

## 構成

- `src/`：Portalの画面。検索・並べ替え（`features/catalog/`）とパズルの規則（`features/playground/`）は、表示から独立した純粋関数にしている。
- `src/data/generated/`と`public/generated/`：`catalog/`から作る生成物。手で編集もcommitもしない。画面からは`src/data/catalog.ts`を通して読む。
- `catalog/`：作品レコードと元画像。形は`contracts/v1/`のJSON Schemaで決めている。
- `prototypes/playground-lobby/`：3Dのロビー。`npm run build`で`dist/lobby/`へ出力する。
- `prototypes/`のほかのフォルダー：ロビーの3D空間、音、住人を作るための資料と道具。`playground-cinematic/`は中止した計画の記録で、公開版では使っていない。
- `scripts/`：カタログの生成、サイトマップの生成、配信物の検査。

配信物に置けるファイル、サイトマップの内容、素材の写しの一致、ロビーの画面の文字、更新履歴の形式などは、`npm run verify`とe2eテストが検査する。検査が落ちたら、そのメッセージに従って直す。許可リストを変えるのは、配信するファイルを意図して増減させたときだけにする。

## 作品の掲載と文章

- `catalog/projects/`にある実作品のレコードは直接編集しない。作品側の`pirafu.yaml`を原本として、`/pirafu-publisher` Skill（pirafu CLIの`register --update`）で登録・更新PRを作る。直接編集すると、原本とPortalの内容がずれる。掲載を停止するときだけは例外で、Portal側の`publication`の値（`visibility`、`launchEnabled`）を通常のPRで変える。
- CLIの登録ブランチ（`pirafu/register/<作品ID>`）を、CLI以外の方法で更新しない（`gh pr update-branch`も使わない）。CLI以外のコミットが入ると、次の登録更新が終了コード7で止まる。登録PRは、ほかのPRより先にmergeする。止まったときの復旧手順は設計書の6章にある。
- 構成サンプル（`sample-*`）は一覧に出さない。e2eテストは実作品DOPASWEEPERと`sample-unlisted`を使うので、この2つの掲載状態を変えたらe2eテストも直す。
- 作品を掲載・更新したときや、見て分かる形でサイトを変えたときは、`src/data/changelog.ts`に1件足す。サイトの変更の`text`は、「3Dのロビーを公開」のように、見る人が気づく変化を、名詞で終わる短い文で書く。
- サイトの文章は、個人のサイトらしい素直なです・ます調で書く。「制作拠点」のような硬い言い回し、キャッチコピー風の標語、飾りの番号、大げさな言葉、見る人に関係ない仕組みの説明は入れない。

## 画面の約束事

- 本物のリンクとボタンを使い、クリック可能なdivを作らない。状態は色だけでなく記号や文字でも示す。ホバーだけで成り立つ操作を作らない。
- ヘッダーのメニューとカテゴリーのチップは、選択状態で文字の太さを変えない。幅が変わり、切り替えのたびに文字がずれるためである。
- トップは作品が主役なので、作品の行より上に遊びや飾りの要素を足さない。ロビーへの案内も作品の行より下に置く。検索欄は、作品が少ない間は使う場面がないので意図して外している。
- 画面の切り替えの演出は、`BrowserRouter`がURL更新を`startTransition`で反映することを前提にしている。`useTransitions={false}`を指定しない。
- CSPは`'self'`だけを許可している。外部のCDN・画像・Webフォント配信、`data:`URL、HTMLの`style`属性は使えない。Reactの`style`プロップは使える。日本語フォントは、初回描画を止めないように`src/styles/fonts-ja.ts`で遅らせて読み込む。
- 色は`src/styles/base.css`冒頭のテーマ別CSS変数で書き、固定の色を直接書かない。どちらのテーマでも、文字のコントラストを4.5:1以上にする。サイト側の塗りは起動ボタンの`--accent`と、選択中のチップなどの`--inverse`だけにする。面は細い線で区切り、影は付けない。カテゴリーは色分けしない。
- テーマの保存キーは、`public/theme.js`と`src/app/theme.ts`で同じ値にする。
- 作品の画像は`WorkImage`で表示する。`<img>`に元のPNGを直接指定すると、幅に合わせた軽いWebPが使われない。
- ドメインを変えるときは、`index.html`、`prototypes/playground-lobby/index.html`、`public/robots.txt`、`scripts/sitemap.mjs`、`prototypes/playground-lobby/src/main.js`（定数`PORTAL`）の5か所を直す。

## ロビーの約束事

- 音は、BGMも効果音も環境音も`prototypes/playground-lobby/src/audio.js`の1つの出力を通して鳴らす。音を足すときに別の出力を作らない。
- 画面には、押すものを見分けるための最小限の文字だけを出す。説明文や補足を足さない。
- 部屋、光、住人の見た目を変えたら、3Dを表示しないときに出す部屋の静止画と、トップのロビー案内の写真（`src/assets/`）を撮り直す。
- 公開する素材（`space/`、`bgm/`、`sound/`、`character/`）は、運用手順のスクリプトで作った写しをcommitする。元のWAV、VRM、生成モデルはGitに入れない。失うと公開中の素材を作り直せないので、動かしたり消したりしない。

## Git・PR

- mainは保護されているため、PRを作り、必須チェック Verify（ubuntu-latest / windows-latest）と Lobby (software) を通してからsquashでmergeする。mainに追いついていないPRはmergeできない（strict）。
- mainへのmergeはCloudflare Pagesの本番公開につながる。`docs/`だけの変更はPagesのビルド対象から外している。
- mergeが承認されたPRは、`gh pr merge <番号> --squash --auto --match-head-commit <SHA>`で自動mergeを予約し、CIの完了を待たない。ほかのPRがmergeされて遅れたら、`gh pr update-branch`で追従させ、新しい先頭コミットで予約し直す（CLIの登録PRは除く）。
