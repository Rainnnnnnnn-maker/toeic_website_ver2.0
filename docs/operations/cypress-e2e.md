# Cypress E2Eテスト

最終更新日: 2026-11-26

## CIと同じ構成で実行（シークレット不要）

```bash
npm ci
npm run typecheck:e2e
npm run test:e2e:ci
```

サーバー起動もこのコマンドが行う。`.env.local`・ローカル単語ファイル・外部サービスのキーは不要。通常の開発環境のファイルとキャッシュは変更しない。既定ブラウザは同梱Electron。Chromeがインストール済みなら `E2E_BROWSER=chrome npm run test:e2e:ci` でCIと同じブラウザを使える。

`cypress/scripts/run-ci.mjs` はアプリを一時ディレクトリへコピーし、許可したOS変数だけを引き継ぐ。共有node_modulesシンボリックリンクに対応するWebpackで本番ビルドし、空きポートで本番サーバーを起動、テスト終了後は停止・一時コピーを削除する。

`cypress/fixtures/words.json` の固定9語をテスト用HTTPから既存のBlob直接URL経路へ渡し、Redis SDKのGETへ固定解説を返す。クイズページの事前生成で行う `MGET quiz:v1:<日付> ...` には、各日未生成を表す `null` の配列を返す。未知のテスト用HTTP要求は失敗扱い。実際の単語ローダー・キャッシュ・日次選定・保存・画面遷移を使い、Gemini生成・本物のRedis／Blobへの接続を必要としない。ゲスト認証用URLもローカルを指定する。広告・解析の外部ホストはCI実行時のCypress設定で遮断する。

GitHub Actionsの `nodejs-e2e` はPR・push・手動実行時にChromeで実行し、15分でタイムアウトする。workflow全体の既存 `paths-ignore` は引き継ぐ。Cypress本体をキャッシュし、他ジョブではバイナリのダウンロードを省略する。失敗時は `cypress/results/` のビルド／サーバーログ・スクリーンショット・動画をartifactとして7日保存する。実サービスの接続確認とSupabase同期はこのCIの対象外。

## 実データを使うローカル実行

Node.js 26.x（26.15.1以上）で `npm ci` を実行する（初回はCypress本体もダウンロードされる）。
既存の `.env.local` と `__words__/word.txt`・`word_mid.txt`・`word_high.txt` を準備する。
単語詳細は通常の `getWordDetail` 経由で取得するためRedis接続が必要で、未キャッシュの単語はGemini生成が発生する。ブラウザの `cy.intercept` でサーバー側の外部呼び出しは置き換えていない。

ターミナル1:

```bash
npm run dev -- --hostname 127.0.0.1
```

ターミナル2:

```bash
npm run typecheck:e2e
npm run test:e2e
```

画面を見ながらデバッグする場合は `npm run test:e2e:open`。
ポートが違う場合は `CYPRESS_BASE_URL=http://127.0.0.1:3001 npm run test:e2e`。
サーバーの起動・停止は実行者が行う。本番ビルドの確認には `npm run build` → `npm run start` でも同じテストを実行できる（単語一覧はBlobになる）。
Next.jsのdevサーバーは `localhost` と `--hostname` で指定したホスト以外のOriginからの `/_next` 開発リソースを既定で403にする。上記の `--hostname 127.0.0.1` を付けずに起動した `npm run dev`（エディタのプレビュー等）が3000番を使っていても動くよう、`next.config.ts` の `allowedDevOrigins` に `127.0.0.1` を登録している。これが無いとSSRだけで済む `today-navigation.cy.ts` は通るが、ハイドレーションが必要な `favorites.cy.ts` が失敗する。

## 検証範囲

- `favorites.cy.ts`: 未ログインの空状態から画面の星ボタンで追加し、再読み込み後も登録済みであることと一覧掲載を確認。一覧から詳細へ戻って削除し、詳細・一覧の再読み込み後も削除が維持されることを確認。別テストで、フィクスチャの3語を未ログインのお気に入りとしてlocalStorageに用意し、一覧の前方一致検索（大文字入力・完全一致・部分一致しないこと・0件時の空状態と検索クリア）を確認。
- `today-navigation.cy.ts`: `/today-words` に表示された順序を取得し、先頭から末尾、末尾から先頭へリンクで移動。各ページの見出し・URL・`from=today`・`picks` を確認し、先頭に前リンク、末尾に次リンクが存在しないこと、末尾で再読み込みしても順序が保持されることを確認。
- `word-detail-navigation.cy.ts`: フィクスチャの3語を未ログインのお気に入りとしてlocalStorageに用意し、中間の単語の詳細を開く。`from=review` では `queue=due|weak|all` と指定なしのいずれでも前後ナビが存在せず、「復習に戻る」が元キューの `/review` を指すことを確認。対照として `from=favorites` ではお気に入り順の前後リンクが表示されることを確認。
- `study-answer.cy.ts`: `/study` で「答えを見る」前は採点ボタンが無く、例文ヒントには訳が出ないことを確認。答えを開くとフィクスチャの訳・例文和訳と `?from=study` 付きの「詳しい解説を見る」が表示され、「覚えていない」でも `/study` に留まって次のカードの表面へ戻ることを確認。別テストで「詳しい解説を見る」→ヘッダの「学習モード」で戻ると、同じ単語の答え面と採点ボタンが復元されることを確認。さらに `cy.intercept` で単語詳細の Server Action（`/study` への `Next-Action` 付き POST）を遅延させ、答えが届くまで3つの採点ボタンが無効で、届くと有効になることを確認。500 を返した場合は「覚えている/覚えていない」が無効のまま「あとで」と「再読み込み」だけが使え、「あとで」で次のカードへ進めることを確認。
- `study-saved-words.cy.ts`: 12のシナリオで、未ログインの `/study` の複数語蓄積・再選択・分類移動・「覚えている」での削除と、再読み込み・再訪後の保持を確認する。終了確認画面には両一覧が表示され、「学習を続ける」で開いていた答え・詳細リンクのURL・フォーカスが復元されることを確認。375px幅の折りたたみ・単語選択・横スクロール防止、不正JSONからの復旧、文字列以外の要素の個別除去、変更がない採点でキーを作らないことも検証する。対象キーへの書き込み拒否時はタブ内で操作を続けられ、保持範囲が案内されることを確認する。未対応バージョンは全採点・終了確認・再読み込み後も元の文字列がそのまま残ること、対応版・未対応版から新たな未対応値への変更を最新値として保護すること、対応版へ戻された場合はタブ内の一時データを混ぜずに永続保存を再開することを確認する。別タブからの変更通知は `storage` イベントを発火して検証し、通知前の変更も次の採点で保護されることを確認する。「覚えていない」一覧の「一括お気に入り」は、登録済みの語を数えずに未登録の語だけを追加すること、押した後もボタンにフォーカスが残り「すべてお気に入り済み」で押せなくなること、学習一覧の保存値は変わらないこと、振り返り画面・再読み込み・`/favorites` でも結果が保たれることを確認する。375px幅で一覧を折りたたんだままでもボタンが見えることも確認する。

Cypress標準のtest isolationで各テストのCookie・localStorage・sessionStorageを初期化する。テスト中のreloadでは保存を消さない。Cookie同意のみ「同意しない」を設定する。ログイン操作は行わず、Supabaseアカウントの同期・別端末確認は対象外。

Vitestの純粋ロジックテストとは分離し、通常のlint・unit test・typecheckも継続する。

## デプロイとの関係

`vercel.json` の `git.deploymentEnabled: true` によりGit連携は有効で、Production Branchへのpushで本番を自動デプロイする。手動Production workflowも併存する。今回追加したCIは独立したチェックであり、本番公開を自動で待機・停止させるものではない。必要な場合はGitHubのrequired checksやVercel Deployment Checksを別途設定する。

参考: [Vercel Git設定](https://vercel.com/docs/project-configuration/git-configuration)、[Deployment Checks](https://vercel.com/docs/deployment-checks)。

## 失敗時

`cypress/screenshots/` に失敗時の画面を保存する（Git管理対象外）。ページ取得や見出し表示で失敗した場合は、Next.jsターミナルでRedis／Gemini接続や単語ファイルを確認する。未処理例外の一律無視、固定秒数待ち、自動再試行による失敗の隠蔽は行わない。

CIのChromeはバージョンを固定していない。GitHubのランナーイメージ更新（数日かけて順次切り替わる）に合わせて最新の安定版へ上がるため、同じコミットでも実行ごとに版が変わることがある。テスト開始前にCypress内部のエラーで止まる場合は、ログ冒頭の `Browser:` で版を確認し、Cypressの変更履歴でその版に対応したリリースへ上げる（例：Chrome 158ではCypress 16.0.0が2本目のspec開始時に `* is not a valid URL` で停止し、16.3.0で修正された）。手元で同じ版を再現するには `E2E_BROWSER=<Chromeの実行ファイルのパス> npm run test:e2e:ci` を使う。
