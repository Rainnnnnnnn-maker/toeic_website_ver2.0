# TOEIC重要単語（toeic_website_ver2.0）技術ドキュメント

最終更新日: 2026-12-20

### SEO・コンテンツ改善の初回対応（2026-10-02）

- 単語詳細の説明本文を取得できた全語に、Server Componentで誤り報告欄を表示する。編集済み語だけにあった報告リンクを共通化し、メールの件名・本文へ単語と正規URLをURLエンコードして事前入力する。メールアプリが使えない場合は既存`/contact`へ案内する。報告リンクはメールの作成画面を開き、送信は利用者が行う。
- TOP固有のOpen Graph／Twitter metadataはページtitle・descriptionを共用する。metadataのネスト項目は浅いマージで置き換わるため、siteName・locale・type・画像も明示する。他ページの共通metadataは維持する。
- `src/app/robots.ts`のHost出力を削除する。Allow／Disallow／Sitemapの方針は維持する。
- 人による確認バッジ、単語lastmod、RAGは未実装。進捗と残作業は[SEO・コンテンツ改善計画](plans/seo-content-improvement-plan.md)で管理する。

## 1. プロジェクト概要

### 1.1 目的と背景

* TOEIC頻出の重要単語を、一覧・検索・詳細表示（AI生成の解説）で効率良く学習できるWebアプリを提供する

* 単語の詳細解説は、外部AI（Google Gemini）で生成し、再利用可能なキャッシュ（Upstash Redis）でコストと待ち時間を削減する

* 発音確認のため、外部TTS（Google Cloud Text-to-Speech）で音声を生成する

* 単語学習モード（ランダム出題）で、学習のリズムを作る

### 1.2 主要な技術スタックとバージョン情報

#### フレームワーク/ランタイム

| 区分       | 技術                |    バージョン | 用途                            |
| -------- | ----------------- | -------: | ----------------------------- |
| フロント/サーバ | Next.js           |   16.5.0 | App RouterでUIとAPIを同一プロジェクトで提供 |
| UI       | React / React DOM |   19.2.1 | コンポーネントUI                     |
| デザイン | Tailwind CSS      |      4.3 | ユーティリティファーストCSSフレームワーク（設定は `src/app/globals.css` の `@theme`） |
| 言語       | TypeScript        |       ^5 | 型安全な実装                        |
| 実行環境     | Node.js           | 24以上（CIは24） | 開発/ビルド/実行                     |
| コンパイラ | React Compiler | 1.0.0 | 自動メモ化最適化 (babel-plugin-react-compiler) |

#### 外部サービス

| 区分    | 技術                                    | 用途                  |
| ----- | ------------------------------------- | ------------------- |
| 生成AI  | Google Gemini（@google/genai の GoogleGenAI）  | 単語詳細JSONの生成 (gemini-2.5-flash-lite)、セマンティック検索用embedding生成 (gemini-embedding-001) |
| キャッシュ | Upstash Redis（@upstash/redis）         | 生成結果の永続キャッシュ（TTLあり） |
| ベクトル検索 | Upstash Vector（@upstash/vector）      | セマンティック検索（意味で探す）。768次元・cosineインデックスに1語=1ベクトルを格納 |
| 音声合成  | Google Cloud Text-to-Speech（HTTP API） | 発音音声（MP3）生成         |
| 認証/DB | Supabase（@supabase/supabase-js + @supabase/ssr） | 任意ログイン（Google OAuth）と、お気に入りの永続化・複数端末同期（Postgres + RLS） |

#### 開発ツール/ライブラリ

| 区分      | 技術                          |       バージョン | 用途                           |
| ------- | --------------------------- | ----------: | ---------------------------- |
| Lint    | ESLint / eslint-config-next | ^9 / 16.5.0 | Next.js推奨ルールに準拠              |
| テスト       | Vitest                      |     ^4.0.15 | 純粋ロジックのユニットテスト（CIで実行）。主要2フローはCypress E2E、その他の結合/UIは手動テスト |
| SNSシェア | react-share | ^5.2.2 | Twitter/Facebook/LINEへのシェアボタン機能 |
| ユーティリティ | server-only | ^0.0.1 | サーバー専用コードの誤import防止 |

### 1.3 システムアーキテクチャ概要図

```
ユーザー（ブラウザ）
  └─ 表示・操作
       └─ Next.js（App Router）
            ├─ ページ
            │    ├─ /        （トップ・一覧）
            │    ├─ /study   （学習モード）
            │    ├─ /favorites （お気に入り）
            │    ├─ /favorites/listen（お気に入り単語 聞き流しモード／ログイン必須）
            │    ├─ /review    （復習モード／ログイン必須）
            │    ├─ /today-words（今日おすすめ6単語）
            │    ├─ /today-words/listen（今日おすすめ6単語 聞き流しモード／Beta）
            │    ├─ /words   （全単語一覧インデックス）
            │    ├─ /words/[word]（単語詳細）
            │    ├─ /about, /privacy, /terms, /contact, /donate （静的ページ）
            │    └─ /guide, /guide/[slug] （学習ガイド一覧／個別記事 ─ SSG）
            │
            ├─ サーバ側データ取得（Server Component）
            │    └─ src/data/word-detail.ts:getWordDetail
            │         ├─ L1: Next.js Data Cache（"use cache" + cacheLife("max") + cacheTag(`word-detail-${slug}`, "word-detail")）
            │         ├─ L2: Upstash Redis（src/lib/wordCache.ts）
            │         └─ L3: Google Gemini で詳細JSON生成→正規化→Redis保存
            │    （Server Action `fetchWordDetail` は `src/actions/word.ts` に定義された `getWordDetail` の薄いラッパー）
            │
            ├─ 単語リスト取得（src/data/words.ts）
            │    └─ Vercel Blobから取得（Next.js Data Cache: cacheTag("word-list") + cacheLife("max")）
            │
            ├─ Proxy（src/proxy.ts）
            │    └─ 拡張子なしページルートのみを対象に、Server Actions以外のPOSTを405で遮断
            │       （現在はVercel Middlewareの利用量を削減するため、matcherを空にして無効化中）
            │
            └─ API（Route Handlers）
                 ├─ POST /api/tts
                 │    └─ Google Cloud Text-to-Speech を呼び出し、Base64音声(MP3)を返却
                 ├─ GET /api/revalidate/words
                 │    └─ Next.js Data Cache（word-list）を無効化し、最新の単語リストを再取得させる
                 ├─ GET /api/revalidate/word
                 │    └─ L1（Next.js Data Cache `word-detail-${slug}`）の特定単語キャッシュをクリア。upstash=trueパラメータでL2（Redis）もクリア可能。
                 ├─ GET /api/revalidate/upstash-word
                 │    └─ Upstash Redis（L2）の `word:<slug>` キーを削除（L1は触らない）
                 └─ GET /api/sitemap
                      └─ サイトマップ(XML)を動的生成して返却（`/sitemap.xml` から rewrite）。
```

## 2. 基本仕様

### 2.1 システム要件（ハードウェア/ソフトウェア）

#### 開発（ローカル）

* ソフトウェア: Node.js 26.x の 26.15.1 以上（`package.json` の `engines.node` は `26.x`、CIは `^26.15.1`）、npm（`package-lock.json`に基づき `npm ci` を推奨）

* ハードウェア: Node.js/Next.jsの開発サーバが動作する一般的なPC

#### 本番（推奨）

* Vercel等のNext.js実行環境（リポジトリにはVercel用ワークフローが同梱）

* Node.js 26.x: Vercel は `engines.node` の範囲に合う最新メジャーで動かすため、`>=24` のような上限なしの指定だと新しいメジャーが出たときに自動で上がる。そのため `26.x` とメジャーを固定している。Node.js 26.0.0〜26.15.0 は CVE-2026-143945（`JSON.parse()` のメモリ破壊、認証なしでリクエスト本文から到達可能）の影響を受ける。Vercel のマネージドランタイムは Functions・ビルドとも 26.15.1 に更新済み（[Vercel のセキュリティ情報](https://vercel.com/kb/bulletin/node-js-json-parse-vulnerability-cve-2026-143945)、2026-12-19）。CI はランナーのキャッシュに残った古い 26.x を使わないよう `^26.15.1` を指定している。メジャーを上げるときは、移行先の版に未修正の重大な脆弱性がないことと、Vercel の実行環境に修正版が届いていることを確認する

### 2.2 動作環境条件

#### 必須の環境変数

`.env.example` に定義された以下を設定する（開発は `.env.local` を推奨）。

* `GEMINI_API_KEY`: Gemini APIキー

* `TTS_API_KEY`: Google Cloud Text-to-Speech APIキー

* `UPSTASH_REDIS_REST_URL`: Upstash Redis REST URL

* `UPSTASH_REDIS_REST_TOKEN`: Upstash Redis REST Token

* `UPSTASH_VECTOR_REST_URL`: Upstash Vector REST URL（セマンティック検索。インデックスは768次元・cosineで作成すること）

* `UPSTASH_VECTOR_REST_TOKEN`: Upstash Vector REST Token（セマンティック検索）

* `SEMANTIC_SEARCH_MIN_SCORE`: セマンティック検索で返す最低類似度（任意、既定値 `0.82`、範囲 `0`〜`1`）

* `WORD_CACHE_TTL_DAYS`: 単語詳細キャッシュTTL（日）。未設定時は30日

* `BLOB_READ_WRITE_TOKEN`: Vercel Blob（単語リストファイル取得）用のトークン

* `BLOB_URL_IMPORTANT`: 重要単語ファイルの直接URL（設定時、Vercelのlist操作をスキップ）

* `BLOB_URL_MEDIUM`: 中重要単語ファイルの直接URL（設定時、Vercelのlist操作をスキップ）

* `BLOB_URL_HIGH`: 上級単語ファイルの直接URL（設定時、Vercelのlist操作をスキップ）

* `REVALIDATION_TOKEN`: キャッシュ再検証API保護用のトークン（推測困難なランダム文字列推奨）

* `NEXT_PUBLIC_GA_ID`: Google Analytics 4 測定ID（G-XXXXXXXXXX）

* `NEXT_PUBLIC_AFFILIATE_ADS_ENABLED`: `true` の場合だけA8バナーを表示。既定は非表示。検索公開とは独立し、旧 `NEXT_PUBLIC_ADSENSE_REVIEW` は廃止。

* `NEXT_PUBLIC_SUPABASE_URL`: Supabase プロジェクト URL（任意ログイン + お気に入り同期）

* `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: Supabase Publishable キー（クライアント公開前提。データアクセスは RLS で保護）

#### 開発支援MCP用の環境変数（任意）

リポジトリ直下の `.mcp.json` をClaude Codeで利用する場合は、Claude Codeを起動する親シェルに以下を設定する。アプリ用の `.env.local` は親シェルへ自動exportされないため、MCP認証情報はシェル環境または安全なシークレット管理手段から渡す。

* `GITHUB_MCP_PAT`: GitHub MCPの認証用Personal Access Token。必要最小限のリポジトリ権限を付与する

* `UPSTASH_EMAIL`: Upstashアカウントのメールアドレス

* `UPSTASH_API_KEY`: UpstashアカウントAPIキー。リソース変更が不要な場合は読み取り専用キーを使用する

認証情報の実値は `.mcp.json` やその他のGit管理対象ファイルへ保存しない。

#### データ要件

* 単語一覧は Vercel Blob 上の `words-file/word.txt`（最重要単語: 600点レベル）、`words-file/word_mid.txt`（中級単語: 730〜800点レベル）、`words-file/word_high.txt`（上級単語: 800点以上レベル）の3ファイルをソースとして読み込む

  * 実装は `src/data/words.ts` でデータ取得を行う（`NODE_ENV=development` 時はローカルの `__words__/` 配下を読む）。ローカル／Blob の分岐と取得処理そのものは `src/lib/word-source.ts`（`server-only` なし）に集約し、`src/data/words.ts` はキャッシュ層（`'use cache'` / `cacheTag('word-list')`）としてこれを呼び出す。CLI の `scripts/embed-words.ts` も同じモジュールを使うため、サイトと投入対象のコーパスが一致する

  * 環境変数 `BLOB_URL_IMPORTANT`, `BLOB_URL_MEDIUM`, `BLOB_URL_HIGH` の3つがすべて設定されている場合は、`list` 操作を行わず指定URLから直接取得する（高速化・API節約）

  * 上記環境変数が未設定の場合は、`@vercel/blob` の `list` を用いてBlobから単語ファイルを取得する（`BLOB_READ_WRITE_TOKEN` が必要）

  * 取得結果は Next.js の `"use cache"` 指示により `cacheTag('word-list')` / `cacheLife('max')` 付きでキャッシュされる

  * Blob 取得の失敗（非 200 応答・fetch 例外・対象 Blob の欠損）は空配列で握りつぶさず例外を投げる。例外時はキャッシュに書き込まれず、バックグラウンド再検証の失敗時は直前の正常なキャッシュが使われ続けるため、「空の単語リストが長期キャッシュされて単語が消える」事故を防ぐ（ビルド時に Blob 取得が失敗した場合はビルド自体が失敗する）

  * `slug` は `term.toLowerCase()` で生成し、最重要/中級/上級を統合する際に同一slugは重複排除される（各単語は `level: 'important' | 'medium' | 'high'` を保持）

#### データ更新フロー

1. Vercel Blob 上の単語ファイルを更新・アップロードする
2. `GET /api/revalidate/words?token=...` を呼び出す
3. Next.js Data Cache が Stale（期限切れ）となり、次回のアクセスで最新データが再取得される

   * 環境変数 `BLOB_URL_*` 設定時: 直接URLへアクセス（list操作なし）

   * 環境変数未設定時: Blobの `list` 操作を行い、新しいURLを取得してアクセス

### 2.3 対応ブラウザ/デバイス

* 主要なモダンブラウザ（最新2世代を目安）

  * Chrome / Edge / Firefox / Safari

* PC/スマートフォンのWebブラウザ（レスポンシブはCSSで調整）
* 640px未満では、単語詳細の発音・英日例文再生・お気に入りボタンと、TOP/お気に入り一覧のページ送りボタンに44×44px以上の操作領域を確保する。アイコンの寸法は変えず、640px以上では従来のコンパクトなボタン寸法を使う。

### 2.4 パフォーマンス指標

外部API（Gemini/TTS）の応答時間に強く依存するため、本項は「観測可能な指標」と「目標」を定義する。

#### 観測可能な指標

* キャッシュ階層

  * L1: Next.js Data Cache（`src/actions/word.ts` の `getWordDetail` が `cacheLife("max")` を指定）

  * L2: Upstash Redis（`src/lib/wordCache.ts` が `WORD_CACHE_TTL_DAYS` をTTLとして設定）

* 生成時の挙動

  * Redisが利用できない場合でも Gemini 生成は継続し、生成結果はRedisへ保存できない（ログに警告が出る）

#### 目標（運用基準）

* L1/L2キャッシュヒット時は体感的に即時（待ちを最小化）

* 生成（Gemini）に失敗した場合も、ユーザーが一覧へ戻れるUIを提供する

## 3. 技術詳細

### 3.1 採用技術の選定理由

* Next.js（App Router）

  * ページ/UIとAPI（Route Handlers）を同一リポジトリで管理でき、Vercelへのデプロイが容易

  * 静的生成/サーバ実行を用途に応じて使い分け可能

* Google Gemini（@google/genai の GoogleGenAI）

  * モデル: `gemini-2.5-flash-lite` を採用し、高速かつ安価に生成
  * TOEIC向けの「所定JSONスキーマ」で語義・例文等を生成する用途に適合

* Upstash Redis

  * サーバレス環境と相性が良いRESTベースのRedisで、生成結果を長期TTLで再利用可能

* Google Cloud Text-to-Speech

  * 発音音声をMP3で生成し、ブラウザで即再生できる
  * 高品質なニューラル音声（Neural2）やWaveNet音声を使用

#### 外部API呼び出しのタイムアウトとリトライ

外部HTTP呼び出しの方針は `src/lib/http-retry.ts` に集約する。`server-only` は付けない（`scripts/embed-words.ts` からも使うため）。クライアントコンポーネントからは import しないこと。

* **すべての外部呼び出しにタイムアウトを設ける**。応答を返さない上流を掴んだままだと Vercel の Function が `maxDuration` まで枠を占有する。用途別の値は `HTTP_TIMEOUT_MS`（`tts` / `blob` / `font` / `redis` / `vector`）。Vercel Blob の `list()` だけは、SDK 2.x が `AbortSignal.timeout()` の `TimeoutError` を network error として再送し得るため、timer から reason なしの `AbortController.abort()` を呼んで `AbortError` として即時停止させる
* **素の `fetch` は `fetchWithRetry` を通す**（Google TTS、Vercel Blob の単語リスト、Google Fonts、Upstash Vector の Custom Requester）。`consume` callback で `json()` / `text()` / `arrayBuffer()` まで retry 境界内に置き、ヘッダー到着後の切断・本文タイムアウトも再送する。失敗時は `.status` を持つ `HttpResponseError` で reject するため、呼び出し側が 4xx / 5xx を区別できる
* **再送で結果が変わり得るものだけ再送する**。`isRetryableStatus` は `408/425/500/502/503/504` を許可し、**429 は意図的に除外**する（Gemini・Google Cloud TTS は従量課金で、レート超過時の再送は quota を余計に消費するだけ）。`501/505` は恒久的な非対応として除外
* **`AbortSignal.timeout()` はワンショットなので、必ず試行ごとに生成する**。リトライループの外で1度だけ作ると2回目以降が即中断され、リトライが実質無効になる。この退行を防ぐテストを `http-retry.test.ts` に置いている
* **Gemini SDK の内蔵リトライは使わない**。`@google/genai` 1.50.x は `retryOptions` が存在すると429も再送し、最終エラーを `status` のない通常の `Error` に変える（`attempts: 1` でも status は失われる）。各呼び出しを `retryWithTimeout` + `GEMINI_RETRY_POLICY` で包み、429を再送せず、試行ごとに timeout signal を作り直す。`generateWordDetail` の第2プロンプトは空／不正JSONのときだけ送り、transport/API失敗時は送らない
* **Upstash Redis と Vector は方針を分ける**。Redis は公式SDKの command 全体 timeout と network retry 1回だけを使い、曖昧な失敗後に `INCR` 等を二重実行し得る HTTP 5xx 再送は行わない。Vector は公開 Custom Requester（`src/lib/vector-requester.ts`）を使い、同じ入力の再送が安全な query / upsert / delete 等に対して対象HTTP 5xxを2回再送し、statusを保持する
* **Route Handler は `classifyUpstreamFailure` で上流障害を写像する**。SDK固有エラーの `status` / `statusCode` とネストした `cause` も構造的に読み、上流429→429、上流5xx→502、タイムアウト／abort→504、それ以外→500とする。すべて500に丸めると「上流の一時障害」「レート超過」「こちらのバグ」をクライアントもログも区別できない

### 3.2 主要なライブラリと依存関係

* `next`, `react`, `react-dom`: アプリ本体
* `tailwindcss`, `@tailwindcss/postcss`, `postcss`: CSSフレームワークとビルドツール（ベンダープレフィックスは Tailwind v4 が付与するため `autoprefixer` は不要）
* `@google/genai`（`GoogleGenAI`）: サーバ側データ取得（`src/data/word-detail.ts`）でGeminiを呼び出す
* `@upstash/redis`: サーバ側キャッシュ（`src/lib/upstash.ts`, `src/lib/wordCache.ts`）
* `@vercel/blob`: Vercel Blob から単語リストファイル（`words-file/word.txt`, `word_mid.txt`, `word_high.txt`）を取得する
* `@vercel/analytics`, `@vercel/speed-insights`: アクセス解析・パフォーマンス計測
* `@next/third-parties`: Google Analytics 4 (`<GoogleAnalytics>`) 組み込み用
* `lucide-react`: UI内で利用するアイコンコンポーネント
* `react-share`: SNSシェア機能の実装
* `p-retry`: 外部HTTP呼び出しとSDK処理の選択的再送（`src/lib/http-retry.ts`）。Google TTS / Vercel Blob / Google Fonts / Upstash Vector Custom Requester の `fetchWithRetry` と、内蔵retryを無効化したGeminiの `retryWithTimeout` に使用する。Redisは非冪等コマンド保護のためSDKのnetwork retryだけを使う
* `server-only`: Next.js のモジュールグラフ内で、サーバー専用コードの Client Component への誤 import を防止する。`scripts/embed-words.ts` のようにNode/`tsx` が直接実行するCLIでは、通常のNode条件でパッケージの既定エントリが例外を投げるため import しない。代わりに Client Component から参照不可とする
* `babel-plugin-react-compiler`: React Compilerによる自動メモ化（`next.config.ts` で `reactCompiler: true` を指定、`cacheComponents: true` も併用）。`partialPrefetching`（Next.js 16.3 で追加。`cacheComponents` 有効時に未指定だと警告が出る）は `false` を明示し、従来のプリフェッチ動作を維持する。有効化すると既定・`prefetch={true}` のリンクが取得する内容が変わるため、切り替える前に `node_modules/next/dist/docs/app/guides/adopting-partial-prefetching.md` の手順で確認する。次のメジャーで常時有効になり、このオプションは削除される予定

#### セキュリティヘッダー

`next.config.ts` の `headers()` で、全レスポンスに固定値のヘッダーを付ける。

* `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`（他サイトの iframe への埋め込み、プラグイン、`<base>` の書き換え、外部へのフォーム送信を禁止）
* `X-Content-Type-Options: nosniff`
* `Referrer-Policy: strict-origin-when-cross-origin`

`script-src` / `connect-src` は含めていない。nonce 方式はリクエストごとの動的レンダリングが必要で、静的プリレンダーと `src/proxy.ts` の matcher を絞る方針に反するため採用しない。これらを追加する場合は、GA4・Supabase・TTS 音声再生が壊れないことを `Content-Security-Policy-Report-Only` で先に確認する。

### 3.3 開発環境構築手順

1. 依存関係インストール

   * `npm ci`
2. 環境変数の設定

   * `.env.example` を参考に `.env.local` を作成し、各キーを設定
3. 単語データ配置

   * `./__words__/word.txt`（最重要）、`./__words__/word_mid.txt`（中級）、`./__words__/word_high.txt`（上級）が存在することを確認（1行1単語）
4. 開発サーバ起動

   * `npm run dev`
5. 動作確認

   * `http://localhost:3000` を開き、単語一覧→詳細→音声再生を確認

#### MCP開発支援（任意）

* `.mcp.json` はClaude Codeのプロジェクトスコープ設定として、次の4サーバーを定義する

  * `next-devtools`: 実行中のNext.js 16開発サーバーから、ルート・ログ・ランタイムエラー等を取得する
  * `playwright`: ブラウザ操作と手動スモークテストを支援する
  * `github`: GitHub APIをMCP経由で操作する（`GITHUB_MCP_PAT` が必要）
  * `upstash`: UpstashリソースをMCP経由で確認・操作する（`UPSTASH_EMAIL` / `UPSTASH_API_KEY` が必要）

* 認証が必要なMCPを使う場合は、Claude Codeの起動前に親シェルへ環境変数をexportする

  ```bash
  export GITHUB_MCP_PAT=<your-github-pat>
  export UPSTASH_EMAIL=<your-upstash-email>
  export UPSTASH_API_KEY=<your-upstash-api-key>
  claude
  ```

* Upstash MCPは現行CLI形式（`@upstash/mcp-server@latest --email ... --api-key ...`）で起動する。書き込み操作が不要な開発者は読み取り専用APIキーを使用する
* プロジェクトスコープのMCPサーバーは、Claude Codeの初回利用時に内容を確認して承認する

### 3.4 ビルド/デプロイ方法

#### ローカルビルド

* `npm run build`

* `npm run start`

#### GitHub Actions（CI）

* 定義: `.github/workflows/ci.yml`

* 実行: PR・全ブランチへのpush・手動実行。lint、アプリ型チェック、Vitest／coverage、依存監査と、Chromeの `nodejs-e2e` を各ジョブで実行する

* 変更ファイルがすべて `*.sql` の push／PR 更新は `paths-ignore` でワークフロー自体を起動しない。SQL とソースコードが混在する変更は通常どおり実行する

  * `npm run test`（Vitest）は純粋ロジックのユニットテストのみを対象とし、外部シークレット（Gemini/Redis/Blob/TTS）を必要としない
  * 依存監査は本番依存の `npm audit --audit-level=high --omit=dev` と全依存の `npm run audit:ci` に分離する。後者は根本アドバイザリ単位で high／critical を判定し、理由・見直し期限つきの許可済み項目だけを除外する。許可済み high と同じ親依存に合流した moderate 以下は失敗にしない。監査APIエラー、未知形式、根本原因を解決できない high／critical、重大度不明の未許可アドバイザリは失敗にする。
  * `nodejs-e2e` は `npm run typecheck:e2e` と `npm run test:e2e:ci` を実行する。固定データで一時コピーを本番ビルドし、Chromeで2フローを検証する。実Blobコーパスを使う通常の `npm run build` は引き続きローカルで確認する。

#### Vercelデプロイ（Git連携＋GitHub Actions）

* Preview: `.github/workflows/vercel-preview.yml`

  * `main` 以外への push で実行するが、変更ファイルがすべて `*.sql` の場合は `paths-ignore` で起動しない

* Production: `.github/workflows/vercel-production.yml`

  * `workflow_dispatch`（手動実行）で Production へデプロイ

* `vercel.json` の `git.deploymentEnabled` は `true`。Vercel Git連携が有効で、Vercel側のProduction Branchへのpushで本番を自動デプロイする。上記ActionsのPreview／手動Production経路も併存する。ActionsのSQL等の除外条件はGit連携には適用されない。
* CI追加だけではVercel自動デプロイの待機条件にならない。必要なPRチェックやVercel Deployment Checksは別途設定する。本変更ではデプロイ設定・ブランチ保護を変更しない。

## 4. コンポーネント仕様

### 4.1 各コンポーネントの役割と機能

#### ページ/UI

* 主要画面の背景デザイン

  * TOP、全単語一覧、ログイン、お気に入り、今日のおすすめ、聞き流し、学習、復習は、視認性を高めた青系の放射グラデーションを使用する
  * 単語詳細は画面の識別性を保つためティール系を維持し、同様に背景濃度を上げる

* トップページ `src/app/page.tsx`

  * `Home` 本体は単語データ取得を直接 `await` せず、ページシェル・CTA・静的説明・学習ガイド導線を先に描画可能にする
  * 「今日おすすめの6単語」コンパクトセクション、ヒーローの収録語数バッジ、最重要/中級/上級の単語一覧、FAQ/FAQPage JSON-LD はそれぞれ async Server Component に分離し、個別の `<Suspense>` 境界とスケルトン fallback でストリーミング表示する（語数バッジと一覧は `cache()` 済みの `getHomeWordData` を共有する）
  * 最重要/中級/上級の3レベルの単語を取得し、クライアント側一覧UIへ渡す
  * ヒーローのボタンは学習モード・お気に入りの2つ（グラデーション＋hover時の光沢アニメーション）とし、今日のおすすめはその直下に置く。今日のおすすめ内の「聞き流し」は淡色ボタンとし、SNSシェアはページ末尾へ置く
  * 表示順：ヒーロー → 今日おすすめの6単語 → 意味で探す（`SemanticSearchLauncher`）→ レベル別単語一覧（つづり検索）→ 全単語一覧 → はじめての方へ → 学習ガイド最新記事 → このサイトについて（3つの機能・使い方ガイド・運営者メッセージ）→ FAQ → 解説記事 → SNSシェア
  * 2つの検索は見出し・説明・placeholder で「意味で探す」「英単語のつづりで検索」と役割を明示する
  * WebSite / BreadcrumbList / FAQPage のJSON-LDおよび収録語数・3つの機能・使い方ガイドを表示する。資格を授与しないサイトのため `EducationalOrganization` / `educationalCredentialAwarded` は出力しない
  * Google検索のサイト名候補だけを「TOEIC語彙ラボ」にする。対象は `WebSite.name`（初期サーバーHTMLへ直接出力）、`og:site_name`、Next.js `applicationName`。既存の上位表示を保護するため、SEOタイトル・description・H1・canonical・子ページタイトル末尾・publisher/author・PWA/OGP表記は従来の「TOEIC重要単語」を維持する。TOPの小ラベルとFooterでは「TOEIC語彙ラボ」と「TOEIC重要単語」を併記し、Googleのサイト名認識と既存キーワードの両方を補助する

* 全単語一覧インデックスページ `src/app/words/page.tsx`

  * 「TOEIC重要単語」検索上位獲得を目的とした全単語のハブページ
  * ファーストビューを学習ハブ化し、今日おすすめ6単語・暗記テスト・お気に入り・学習ガイドへの導線を配置する
  * 全1,300語超をレベル別（最重要/中級/上級）・アルファベット順に掲載する。完全索引は Server Component の通常 `<a href>` を維持したまま、ネイティブ `<details>` で「レベル → 頭文字」の二段階に折りたたみ、内部リンク構造とモバイルの一覧性を両立する
  * 目標スコア別の学習ポイントは一覧から分離したアコーディオンで表示し、検索結果への到達を妨げずに静的なSEO本文を維持する
  * metadata description の固定レベル別件数を廃止し、単語リスト更新後に件数が乖離しない「1,300語以上」表記へ変更する
  * パンくずリスト（BreadcrumbList）やアイテムリスト（ItemList）の構造化データを配置

* 今日おすすめ6単語ページ `src/app/today-words/page.tsx`

  * `getTodayRecommendedSelection()` で選定済みの6語を取得し、「今日おすすめの6単語」表示コンポーネントへ渡す
  * 学習モード/トップへ戻る導線を提供する

* 今日おすすめ6単語UI `src/components/features/words/TodayRecommendedWordsClient.tsx`（Client Component）

  * Server側で選定した6語を props で受け取る dumb component。詳細リンクへ表示順のslug配列をJSONの `picks` クエリとして載せる。
  * 「聞き流し」リンクを併設し、`/today-words/listen` へ遷移できる
  * TOPのプレビューエリア・`/today-words` フルビューの両方で同一実装を使い、選定ロジックの単一ソース化を達成
  * 過去はクライアント側で全単語を再ソートしていたが、bundle 削減と「ホーム/聞き流しで選ばれる6単語の整合性」を担保するためサーバー側選定に統一済み

* 今日の単語 聞き流しページ `src/app/today-words/listen/page.tsx`

  * Server Component。`getTodayRecommendedWords()` で選定済みの6語を取得して `TodayWordsListenClient` に渡す
  * `Suspense` でストリーミング表示

* 今日の単語 聞き流しUI `src/components/features/today-words/TodayWordsListenClient.tsx`（Client Component）

  * 6単語に対して「単語 → 英語例文 → 日本語例文」の3ステップを順次自動再生するオートプレイモード
  * 状態機械を ref ベース（`audioRef` / `stepRef` / `indexRef` / `playingRef`）で管理し、`audio.onended` の race 対策として「自分が現役の audio か」「ステップ・index が遷移中ではないか」を都度検査
  * `currentIndex` 変化時に現在語＋次の語の `WordDetails` を prefetch し、例文プレビューの即時表示とステップ間の無音時間短縮を実現
  * 例文の取り出しは `pickExample(detail)` で一元化（`toeicExamples[0]` → なければ `meanings[0].detailedMeanings[0]` のフォールバック）
  * Play/Pause/Skip-Prev/Skip-Next を提供し、6単語完了時は完了メッセージを表示。再生ボタンで先頭から再開
  * 戻るボタンは `router.back()`、履歴がない場合のみ `/` にフォールバック
  * `/api/tts` から 429 を受けた場合はユーザー向けエラーメッセージを表示して停止
  * 内部で `useTTS().fetchTTS` を直接利用し、Audio 要素を Component 側で制御

* 単語一覧UI `src/components/features/words/WordsListClient.tsx`（Client Component）

  * 英単語検索の正規化は `src/lib/word-search.ts:normalizeTermQuery` に集約（NFKC・空白圧縮・trim・小文字化）。TOP/全単語一覧は `filterWordsByTermQuery`、お気に入りは `filterWordsByTermPrefix` を使用し、前方一致では完全一致を先頭に寄せる。TOP/全単語一覧の `*`（全角 `＊` も可）は全体一致パターンとして扱い、その他の正規表現記号は文字として扱う。ワイルドカード検索の結果は元の順序を維持する。

  * タブ切り替え（最重要単語/中級単語/上級単語の3タブ）、検索（前方一致＋ワイルドカード `*` 対応）、ページング（20件/ページ）
  * 検索結果表示時にはカテゴリバッジ（最重要/中級/上級、`WORD_LEVEL_INFO` / `WORD_LEVEL_CARD_STYLES` の共通定義）を単語カードに表示する
  * 空白以外の検索語で0件の場合、スペル・前方一致の案内、「検索をクリア」、「意味で探す」を表示する。クリアは入力欄へフォーカスを戻し、選択中の難易度の1ページ目を表示する。意味検索リンクは `/words?mode=meaning#word-explorer` を開き、検索語の転送や自動検索は行わない。
  * 詳細ページへの遷移リンク（`/words/[slug]?from=top`等で状態を引き継ぐ）

* 全単語ハブ検索UI `src/components/features/words/WordsExplorerClient.tsx`（Client Component）

  * `/words` 専用。全レベル横断の前方一致／ワイルドカード（`*`）検索、目標スコア4区分（全件・600点・730〜800点・800点以上）、A〜Z頭文字フィルターを組み合わせて絞り込む
  * レベルチップの件数は、検索語・頭文字に一致した集合からレベル自身を除外して算出する。検索入力時は頭文字を、A〜Z選択時は検索語を解除し、条件の意図しないAND結合を防ぐ
  * 初期表示は36語で、同数ずつ「さらに表示」する。完全な内部リンク一覧は Server Component 側のA〜Z索引が担うため、検索UIの表示件数を抑えてもクローラビリティを失わない
  * 表示中のカードだけに `WordLinkPending` を組み込み、完全索引の1,300件超のリンクはClient Component境界を持たない
  * 検索語は入力停止700ms後・2文字以上・同一語重複なしの条件でGA4推奨イベント `search` として送信する。`words_filter` / `word_detail_open` で絞り込み・詳細遷移も計測する

* タブUI `src/components/common/TabNavigation.tsx`（Client Component）

  * 単語一覧のカテゴリ切り替えを提供する

* 単語詳細ページ `src/app/words/[word]/page.tsx`

  * Server Component内で `getWordDetail`（`src/data/word-detail.ts`）を呼び出し、初期データをSSRで配信する

  * データ取得は内部コンポーネント `WordDetailFetcher` に閉じ込め、`Suspense` で包むことでストリーミングレンダリング（スケルトン表示）を有効化

  * `generateStaticParams` で全単語をビルド時にSSG（Bot等のアクセスによるISR Function実行を削減）

  * Vercel Hobbyプランのビルドタイムアウト対策として `maxDuration = 60` を指定

  * 存在しない単語（`getWordBySlug` がヒットしない場合）は `notFound()` により404ページを表示する

  * 生成失敗時（`getWordDetail` が `null` を返す等）は、ページ内にエラーメッセージを表示する

  * `generateMetadata` 内でメタデータ（title, description, OGP, canonical）を動的に生成する

  * 単語別OGP画像 `src/app/words/[word]/opengraph-image.tsx`（Noto Sans JP 動的ロード）を配信

* 単語詳細UI `src/components/features/words/WordDetailClient.tsx`（Client Component）

  * Server Componentから渡された `initialData`, `linkedWords`（類義語の内部リンクマップ）, `relatedWords`（同レベル関連単語）, `level`（レベルバッジ表示）を描画する

  * 主要な日本語訳は常時表示し、品詞別の詳説・ニュアンス・語源・コロケーション・語形変化・類義語・TOEIC例文・学習アドバイス・同レベル単語は、内容量が閾値を超えた場合だけ `WordDetailSection` / `WordDetailDisclosure` のネイティブ `<details>` で開閉可能にする。開閉対象もページ初回表示ではすべて展開し、ユーザーが必要に応じて閉じられる。短いセクションは常時表示し、不要な操作を増やさない

  * 開閉見出しは件数、「見る／閉じる」、回転するChevronを表示し、閉じた場合だけ1行プレビューを表示する。`summary` のキーボード操作・フォーカスリングを維持し、本文は閉じた状態でもHTMLに残るため、SSR済みコンテンツと内部リンクを失わない

  * 内容量の判定は純粋関数 `src/lib/word-detail-disclosure.ts` に集約する。補足文は空白除外96文字超、タグ一覧は4件超または合計96文字超、TOEIC例文は2件超または合計280文字超、品詞別詳説は詳細2件以上または合計280文字超を開閉対象とし、`word-detail-disclosure.test.ts` で境界を検証する

  * 発音ボタンで `POST /api/tts` を呼び出し、返却されたBase64音声を再生（`useTTS` フック使用。単語再生・例文再生の両方対応）

  * お気に入り登録/解除の機能を提供する（`FavoritesContext`）

  * SNSシェアボタン（`SnsShareButtons`）を `ShareTargetContext` 経由で `createPortal` 表示

  * 学習アドバイス `StudyAdvice` コンポーネントを併設

* SNSシェア `src/components/features/sns/SnsShareButtons.tsx`

  * Twitter, Facebook, LINEへのシェア機能を提供する
  * シェア時にGA4イベントを送信する

* 単語詳細ヘッダ/前後ナビ `src/components/features/words/WordNavigation.tsx`（Server Component） / `WordNavigationClient.tsx`
  * Server Component は長期キャッシュ対象の `getAllWords()` のみ取得し、日次キャッシュの `getTodayRecommendedSelection()` には依存しない
  * 「今日おすすめ」からは `from=today&picks=<JSON slug配列>` を渡す。`buildTodayNavigationQuery()` を入口と前後リンクで共有し、表示した順序を維持する。
  * 表示したslugの順序をそのまま持ち回るため、端末時計・日付境界・Cron時刻・単語リスト版のずれでナビ対象が変わらない。
  * `resolveTodayNavigation()` は最大 `TODAY_WORDS_COUNT` 語、重複なし、全slugの存在、現在語の所属を検証する。日付・版から再選定しない。不正・対象語欠落時は前後リンクを隠し `/today-words` への案内を表示する。旧日付・版URLは従来の厳密検証に成功した場合だけ復元し、次のリンクをsnapshot形式にする。
  * これにより `today-recommended-words` タグが約1,350件の `/words/[word]` プリレンダリングへ伝播することを防ぐ

  * 現在単語のパンくずと、前/次単語への遷移を提供する
  * クエリパラメータ `?from=` を判定し、戻るボタンの遷移先と前後ナビゲーションの対象リスト（`favorites` / `mypage` はお気に入り、`today` は表示snapshot、それ以外は全単語）を切り替える
  * `?from=review` では `queue` の値（指定なしを含む）を問わず前後ナビを表示しない。戻り先はヘッダの「復習に戻る」だけにし、同じ復習セッションで未採点の単語詳細を先に見て採点が実力より甘くなることを防ぐ

* お気に入り一覧 `src/app/favorites/page.tsx` / `src/components/features/favorites/FavoritesListClient.tsx`

  * 登録されたお気に入り単語を一覧表示する

  * `localStorage` に保存されたお気に入りデータを読み込む（`FavoritesContext` 経由）

  * 一覧の上に英単語の前方一致検索欄を置く。照合は純ロジック `src/lib/word-search.ts` の `filterWordsByTermPrefix`（NFKC → 空白圧縮 → trim → 小文字化で正規化し、全角入力も一致させる）。完全一致を先頭に寄せ、それ以外は新しく登録した順を保つ。部分一致・ワイルドカード（`*`）は扱わない。検索語の変更でページを1へ戻し、「◯件 / 全◯件」を `aria-live` で通知する。0件時は検索クリアを促す空状態を出す（お気に入り自体が0件のときの空状態とは別）。検索語は URL・GA4 に送らない

  * 全件削除ボタンは検索欄のクリアと混同しないよう表示を「すべて削除」とする（確認モーダルは従来どおり。検索中でも絞り込み結果ではなく全件を削除する）

  * 復習モードへの遷移ボタン（`ReviewModeButton`）と、お気に入り単語を聞き流すための遷移ボタン（`ListenModeButton`）を表示する。どちらも**ログイン中かつ Supabase 由来のお気に入りが取得済み（`favoritesStatus === "ready"`）のときだけ**表示する

  * 未ログインのときは、上記2ボタンの代わりに `FavoritePracticeLoginCard` を一覧の上に表示する。「忘却曲線 × 間隔反復」を見出しに据え、お気に入り件数・復習間隔（`REVIEW_INTERVAL_DAYS` の 1→3→7→14→30 日）の図解・`/login?next=/mypage` への主ボタン（`/mypage` を経由させず、ログインまでのタップ数を増やさない）・解説記事 `/guide/forgetting-curve` へのリンク・「お気に入りの登録・一覧はログイン不要」の注記を1枚にまとめる。記事タイトルと読了目安は `page.tsx`（Server Component）が `getGuideArticleBySlug` から props で渡し、記事データをクライアントバンドルに含めない。お気に入り0件のゲストにも表示する（別端末で登録済みのユーザー向けに「ログインするとここに表示される」と案内）が、空状態を押し下げないよう間隔の図解は省く

* ログインページ `src/app/login/page.tsx` / `src/components/features/auth/LoginClient.tsx`

  * Google OAuth による任意ログインとログアウトを提供する

  * ログイン済み・未ログインの両方で、共通スタイルのtopページへの戻るボタンを表示する

  * TOPのログインリンクは `prefetch={false}` を維持しつつ、子要素の `useLinkStatus()` でクリック直後にスピナーと「移動中…」を表示する

  * `/login/loading.tsx` とページ内の `<Suspense>` は `LoginCardFallback` の同一スケルトンを表示し、ルート遷移、Client Component の解決、Supabaseの初期認証判定までレイアウトを安定させる

* お気に入り単語 聞き流しページ（**ログイン必須**） `src/app/favorites/listen/page.tsx` / `src/components/features/favorites/FavoritesListenClient.tsx` / `FavoritesListenPlayer.tsx`

  * `TodayWordsListenClient` と同様に、「単語 → 英語例文 → 日本語例文」の3ステップを順次自動再生する
  * お気に入り登録された順（`FavoritesContext` の順序）に沿って全単語データを抽出し、再生リストを構築する
  * `FavoritesListenClient` は状態分岐（`guest` → `FavoritePracticeLoginGate` / `loading` → スケルトン / `error` → 再読み込み / `ready` → 再生）だけを担当し、`FavoritesListenPlayer` は認証状態を見ない。`useListenPlayer` を条件付きで呼ばないための分割であり、未ログインでは `/api/tts` を一切呼ばない（TTS は従量課金のため、ゲート前に再生を始めないことが重要）
  * ページ下部の解説セクションはゲート表示時もそのまま残す（`noindex` だが説明として有用なため）

* 復習モード（**ログイン必須**） `src/app/review/page.tsx` / `src/components/features/review/ReviewWrapper.tsx`

  * お気に入り登録した単語を出題し、重点的に学習するモード
  * 未ログインではセッションを開始せず `FavoritePracticeLoginGate` を表示する。ブックマークから `?queue=` 付きで直接開かれた場合も、ログイン後は必ずマイページに戻し、そこから復習キューを選択する
  * `?queue=` で出題対象を切り替える。`due`＝復習期限が来た単語（最大 `REVIEW_SESSION_LIMIT`＝10語）、`weak`＝「覚えていない」と答えた回数が多い単語、未指定/`all`＝お気に入り全件（**従来どおりの挙動**）
  * `due` / `weak` は Supabase のお気に入りと復習進捗が必要なため**両方が取得済みのときだけ**有効。進捗取得に失敗した場合は全件へフォールバックするが、お気に入り取得失敗は別アカウント由来のローカル値を表示しないよう再試行画面で安全停止する（ゲストへのフォールバックは廃止し、ログイン案内に統一した）
  * `due` / `weak` は開始時に最大10語を一度だけ固定し、採点済みslugだけを除外する。進捗更新後も11語目以降を途中補充せず、固定集合を消化したら完了画面を表示する
  * 絞り込み結果が0件の場合は全件へフォールバックする。`storageKey` はキュー＋ユーザーID＋`authEpoch` で分離し、異なるアカウント／キューの `sessionStorage` 進捗が混ざらないようにする（ログイン必須化に伴い、ゲスト用の共有キーは廃止した）
  * お気に入り・進捗が取得済みのときだけ `StudyClient` に `onGrade` を渡し、採点結果をユーザー別アウトボックス経由で Supabase に記録する
  * `useSearchParams` を使うため `src/app/review/page.tsx` 側で `<Suspense>` 境界を張る

* 復習モードボタン `src/components/features/review/ReviewModeButton.tsx`（Client Component）

  * お気に入りページから復習モードへ遷移するためのボタンコンポーネント。`ListenModeButton` と同様、`favoritesStatus === "ready"` かつお気に入りが1件以上のときだけ表示する

* お気に入り復習のログイン案内 `src/components/features/auth/FavoritePracticeLoginGate.tsx` / `src/components/features/favorites/FavoritePracticeLoginCard.tsx`（Client Component）

  * `FavoritePracticeLoginGate` は `/review` と `/favorites/listen` で共有するログイン案内。`feature`（`review` / `listen`）で見出しを切り替え、同期・自動スケジュール・連続日数の3点と、「初回ログイン時にこの端末のお気に入りを引き継ぐ」「お気に入りの登録・一覧・学習モード・今日の6単語はログイン不要」を併記する
  * 主ボタンは `/login?next=/mypage`、副ボタンは `/favorites` へ戻る。アクセス元の機能にかかわらず、ログイン後はマイページへ統一して誘導する
  * 認証判定は従来どおりクライアント側（`AuthContext` / `FavoritesContext`）で行い、`src/proxy.ts` の matcher は広げない

* マイページ `src/app/mypage/page.tsx` / `src/components/features/mypage/*`（**ログイン必須**・noindex）

  * 「今日どれを復習すべきか」を提示し、既存の復習モードへ送り込むための個人向け画面。ユーザー情報の表示は最小限（アバター・表示名・ログアウト）に留める
  * ページ本体は Server Component で `getAllWords()` のみを渡す薄い作り。個人データはすべてクライアントから Supabase を読むため、ページシェルは静的なまま保てる（`src/proxy.ts` の matcher は広げない）。見出しと TOP リンクは `MyPageShell` が描画し、`getAllWords()` を待つ本体だけを `<Suspense fallback={<MyPageContentFallback />}>` で包む（TOP と同じく、単語リストの取得待ちで見出しを止めない）
  * `/mypage/loading.tsx` も `MyPageShell` ＋ `MyPageContentFallback` を表示する。`prefetch={false}` のリンクではクリック直後には出ないが、低速回線ではページの応答（RSC）を受け取った時点で表示され、マイページの JS チャンクが届くまで遷移元の画面で止まって見えるのを防ぐ。loading 内にクライアント部品があると JS の到着まで描画を待たされるため、TOP リンクも `htmlTopLink` で素の `<a>` にする
  * `MyPageClient` が状態分岐（`guest` / `loading` / `ready` / `error`）とパーツ単位のスケルトン差し替えを担当する。認証判定中（プリレンダリング時を含む）は全パーツをスケルトンで表示し、ログインが分かった時点でアカウント行と既存機能への導線を本体に差し替え、Supabase のお気に入りと復習記録の両方が揃ってから集計パーツ（`MyPageDashboard`：今日の復習・継続・定着度・苦手単語）をマウントする。現在時刻に依存する集計を Dashboard 側へ閉じ込めることで、Cache Components のプリレンダリング時に `new Date()` が評価されない
  * スケルトンは `MyPageFallback.tsx`（フックを持たず `"use client"` なし。Suspense fallback と Client Component の両方から使う）。各パーツと同じ外枠・文字サイズ・文言で組んで文字だけを透明にし（`TextBar`）、端末幅ごとの折り返しまで本物と揃えて差し替え時のレイアウトシフトを抑える。苦手単語パネルは該当語があるときだけ出るため場所を確保しない
  * **お気に入りは Supabase 由来のものだけを表示する**。`FavoritesContext.favoritesStatus === "ready"` を待ってから描画するため、ログイン直後に一瞬 `localStorage` の値が混ざることがない
  * 構成: アカウント行 → 今日の復習ヒーローカード（期限到来数・進捗リング・CTA） → 継続パネル（連続学習日数／自己ベスト／直近7日の復習語数） → 定着度の内訳（未着手・復習中・定着間近・定着済みの4区分バー） → 苦手単語トップ7（`WEAK_WORDS_LIMIT`） → 既存機能への導線 → 忘却曲線の解説記事へのリンク
  * お気に入り0件のときは「今日の6単語」から始める空状態、期限到来0件のときは完了表示＋次回予定日＋先取り復習CTAへ切り替える
  * 未ログイン時は `MyPageLoginGate` を表示する。同期・自動スケジュール・連続日数の3点を提示しつつ、ログインなしで使える機能（お気に入りの登録・一覧／学習モード／今日の6単語）へのリンクも併記する。ログイン導線は `/login?next=/mypage` で、ログイン後にマイページへ戻る
  * TOP は `AuthStatus` の1つの認証枠を使い、未ログイン時の「ログイン」を認証完了後に `MyPageLinkButton` の「マイページ」へ自動で置き換える（ログイン中バッジや別のマイページボタンは重ねない）。`/favorites` ヘッダーには `MyPageLinkButton` の solid 版を置き、どちらも**ログイン中のみ**マイページ導線を表示する
  * GA4: `mypage_view`（期限到来数・お気に入り数・連続日数）、`mypage_login_gate_view`、`mypage_cta_click`（遷移先）。お気に入り復習・聞き流しのゲートは `favorite_practice_gate_view` と `favorite_practice_gate_cta`（いずれも `feature`＝`review` / `listen` / `card`。`/favorites` のカードは view に `has_favorites`、cta の `target` に `login` / `guide`）を送る

* 学習モード `src/app/study/page.tsx` / `src/components/features/study/StudyClient.tsx`

  * ランダムに単語を提示し、「答えを見る」→「覚えている/覚えていない/あとで」の3択（従来と同じ並び）で学習を進める。表面は単語・発音ボタン・任意の例文ヒント（英文のみ）、答え面は品詞・主要訳・例文と和訳・「詳しい解説を見る」リンク。採点ボタンは答えを開いた後にだけ表示し、意味を確かめずに自己採点できないようにする。押せるボタンは答えの取得状態で決める（`getGradeAvailability`）。読み込み中は3つとも無効、取得失敗時は「覚えている/覚えていない」を無効にし、判定ではなく先送りの「あとで」とカード内の「再読み込み」だけを残す（解説を取れない単語でも先へ進める）。採点ハンドラ側でも同じ判定で弾く
  * 3択はいずれも同じ画面で次のカードへ進む（「覚えていない」でも単語詳細へは遷移しない）。単語詳細へは答え面の「詳しい解説を見る」からだけ移動する
  * `/study` は `saveWordLists={true}` を明示し、「覚えていない」と「あとで」の一覧を端末内に持ち越す。PC（`lg` 以上）は左・中央カード・右の3列、モバイルはカード下の件数付き折りたたみ一覧とする。一覧の単語を選ぶと、その単語のカード表面から確認できる。分類は排他的で、「覚えていない」と「あとで」は一覧間の移動、「覚えている」は両一覧からの削除となる。`/review` はこの props を渡さず、従来のセッション内の「あとで確認」一覧を使う
  * 持ち越すデータは `localStorage` の `toeic-study-saved-words-v1` に `{ v: 1, forgottenSlugs, laterSlugs }` のみを保存する。ログインは任意で、同じブラウザ・端末の一覧を使い、アカウント連携や Supabase 同期はしない。再読み込み・再訪・タブを開き直した後も保持し、自動期限は設けない。ブラウザのサイトデータを削除すると一覧も消える。既知の版では配列型を検証し、重複と空値を除去する。配列内の文字列以外の要素は1件ずつ捨て、残りの単語は保持する。表示時は現行コーパスにある単語だけを対象にする
  * `parseSavedStudyWords()` は `{ status, words }` を返し、正常値・未保存を `ready`、不正JSONや既知の版の不正な構造を `invalid`、明示された `v` が `1` 以外なら `unsupported-version` として区別する。未知の版はスキーマを解釈する前に判定し、元の保存文字列を上書き・削除・自動移行しない。採点はタブ内メモリで継続でき、「以前の保存データを保護」と「今回の一覧はこのタブ内でのみ保持」を案内する。不正JSONや既知の版の不正な構造は、従来どおり次に一覧が変わる採点で正常な値へ復旧する
  * ランダム出題には自動的な終端がないため、「学習を終えて確認」で「保存した単語を確認」画面を開く。過去の学習分を含む両一覧を展開表示し、単語選択でカード表面へ戻る。「学習を続ける」では中断したカードへ戻る。終了操作では保存一覧を消去しない
  * 「覚えていない」一覧（学習中のサイドバーと「保存した単語を確認」画面の両方）には「一括お気に入り（N語）」ボタンを置き、未登録の語だけをまとめてお気に入りへ追加する。追加専用で一括解除はせず、追加しても学習一覧からは外さない（学習一覧から外れるのは従来どおり「覚えている」のみ）。モバイルで一覧を折りたたんでいても押せるよう、ボタンは一覧の外に置く。一覧の登録済みの語には★と読み上げ用の「お気に入り登録済み」を付ける。全語が登録済みなら「すべてお気に入り済み」、ログイン直後に Supabase から読み込む間（`favoritesStatus === 'loading'`）は未登録数がずれるため押せない状態にする。押せない状態でもフォーカスを失わないよう `disabled` ではなく `aria-disabled` を使い、追加語数を `role="status"` で伝える。GA4 には `favorite_bulk_add`（`count` と押下場所 `source`＝`study_sidebar` / `study_summary`）を1回だけ送り、単語名は送らない。「あとで確認」一覧と `/review` には出さない
  * カードを表示した時点で AI 詳細（`fetchWordDetail`）を1回だけ先読みし、「答えを見る」とヒントで共有する。取得状態（読み込み中・取得済み・失敗）は `src/hooks/useStudyWordDetails.ts` が slug ごとに保持し、失敗時はカード上の「再読み込み」で再要求する
  * 学習状況（表示中カード・連続正解数・答えの開閉＝`revealed` を含む）は既存の `sessionStorage` に保存し、戻る/進むや単語詳細からの復帰でも同じカードの同じ面から続けられる。再読み込みではこの一時状態をリセットするが、`/study` の保存一覧は保持する
  * 学習・復習カードの単語／例文の音声ボタンは全画面幅で44×44px、アイコン20pxとし、単語詳細と同じ青系の配色とキーボードフォーカス表示を使う。単語横のボタンは縮まないようにする。例文は文章とボタンを横並びの別要素に分け、44pxのボタンが最終行の行高だけを押し広げないようにする。
  * 採点ボタンは色だけに頼らず、明度の違う配色（青・オレンジ淡色・白）とアイコン・文字で区別する。答えを開くとフォーカスを答え領域へ移し、採点後は次のカードの「答えを見る」へ戻す
  * `StudyClient.tsx` は状態のオーケストレーションに専念し、UI は同ディレクトリの `StudyCard` / `StudyActions` / `SavedStudyWordsPanel` / `StudyBulkFavoriteButton` / `StudySavedWordsSummary` / `StudySavedWordsNotice` / `LaterWordsSidebar` / `ExampleSentence` / `AutoResizingText` に分割
  * 学習進捗（覚えた/覚えていない/あとで・連続正解数・答えの開閉）と `sessionStorage` 永続化は `src/hooks/useStudyProgress.ts` が担当
  * 保存一覧の検証・分類移動・コーパス絞り込みは純粋関数 `src/lib/study-saved-words.ts`、永続化は `src/lib/study-saved-words-store.ts` が担当する。一覧が変わる採点だけを同期保存し（保存語がない状態での「覚えている」のように変化がなければ書き込みも通知もしない）、`useSyncExternalStore` の固定空サーバースナップショットでハイドレーションを揃える。同一タブの変更通知と別タブの `storage` イベントを購読し、メモリ保持中も採点ごとに最新の保存値を読み直すため、通知前に未知の版へ変わった場合も保護できる。外部から対応する保存値へ戻された場合はその一覧を正本として復元し、互換性のないタブ内データを混ぜずに永続保存を再開する。`getSavedStudyWordsPersistenceSnapshot()` は `persistent` / `memory-only` / `unsupported-version` を返し、`StudySavedWordsNotice` が学習画面・終了確認画面で保持範囲を案内する。ストレージ拒否時もタブ内メモリで操作を続けられる
  * 出題選定（連続正解数による難易度プール選択・同一単語の再抽選・順番出題）、保存状態のパース、例文ハイライト分割などの純粋ロジックは `src/lib/study-utils.ts` に集約（ユニットテスト対象）
  * 任意 props `onGrade` を受け取り、「覚えている/覚えていない/あとで」の採点を外部へ通知できる。復習モード（ログイン中）だけが渡し、学習モードでは `undefined`。3択とも採点ハンドラ内で同期的に呼び、次のカードへ進める
  * 任意 props `wordDetailFrom` / `reviewQueue` で「詳しい解説を見る」の `?from=` と元キューを指定できる。`/words/[word]` の戻るリンク（「復習に戻る」）に `queue=due|weak|all` を引き継ぎ、元の復習文脈を失わない。詳細画面には前後ナビを出さず、同じセッションの未採点カードを先に見られないようにする。採点前に詳細を開いても採点は行われず、戻ると同じカードの答え面から採点できるため、二重採点も採点漏れも起きない。`from=mypage` はマイページへ直接戻す

* 静的ページ・法的文書 `src/app/(about|privacy|terms|contact|donate)/page.tsx`
  * アプリの概要、プライバシーポリシー、利用規約、お問い合わせ、寄付のお願いページを提供する
  * ユーザーの信頼性向上とSEO要件に対応
  * `/privacy` は Google AdSense 審査要件に準拠し、AdSense / 第三者配信事業者の Cookie 利用、Google Analytics 利用、各オプトアウト URL を明記。「意味で探す」の検索語がGemini APIへ送信されること、Redis/GA4には本文を保存・送信しないことも開示
  * `/about` は E-E-A-T 強化のため、運営者情報・サイト開設動機・単語選定根拠・AI 解説の品質管理フロー・更新方針を掲載
  * `/donate` は Amazon ギフト券による任意の寄付を募集し、寄付方法・使い道・留意事項を掲載（フッターからリンク）

* 学習ガイド `src/app/(web-info)/guide/page.tsx`、`src/app/(web-info)/guide/[slug]/page.tsx`
  * `src/data/guide-articles.ts` の `GUIDE_ARTICLES` を SSG（`generateStaticParams` で全 slug を静的生成）
  * 一覧ページは `BreadcrumbList` + `ItemList` JSON-LD、詳細ページは `BreadcrumbList` + `Article` JSON-LD を埋め込み
  * 記事ブロックは `p / h2 / h3 / ul / ol / callout / table / wordLinks` の判別共用体で表現し、`renderBlock` で描画
  * `wordLinks` ブロックは `/words/[word]` への内部リンクを生成し、記事から個別単語ページへの導線を確保

#### 共有/ユーティリティ/Hooks

* 単語データ `src/data/words.ts` / 取得元ローダー `src/lib/word-source.ts`

  * 開発時は `__words__/word.txt`, `__words__/word_mid.txt`, `__words__/word_high.txt` を読み込み、本番は Vercel Blob から取得（分岐は `word-source.ts` の `resolveDefaultWordSource()` に集約）

  * `"use cache"` + `cacheTag('word-list')` + `cacheLife('max')` でデータキャッシュ（React の `cache()` でリクエスト内メモ化）。本番の Blob 取得失敗は例外として伝播させ、空リストの長期キャッシュ化を防ぐ

  * `getAllWords` / `getImportantWords` / `getMediumWords` / `getHighWords` / `getWordBySlug` / `getTodayRecommendedSelection` / `getTodayRecommendedWords` を提供
  * `getTodayRecommendedSelection(limit)` は `'use cache'` + `cacheTag('today-recommended-words', 'word-list')` + `cacheLife('max')` を付与した Cache Component。`limit` の既定値は `TODAY_WORDS_COUNT`。選定6語 `words`、日付キー `dateKey`、slug集合から作る8桁の `wordListVersion` を返す。`word-list` タグも持つため単語リスト更新時に派生選定も stale になる。JST 7:05 の Vercel Cron が `revalidateTag('today-recommended-words', 'max')` を実行するため、時間ベースの日次再検証は併用しない
  * `getTodayRecommendedWords(limit)` は `getTodayRecommendedSelection` を包んで `words` だけを返す**キャッシュなし**のラッパー。`'use cache'` を二重に置くとキャッシュエントリが2つになるため、キャッシュ境界は `getTodayRecommendedSelection` 側だけに持たせる
  * **運用上の前提**: `cacheLife('max')` は自己失効しないため、日次回転は Cron（`/api/revalidate/today-words`）の発火に完全依存する。Cron が停止・遅延すると同じ6語が無期限に固定されるため、Cron の死活監視／アラートを前提とする。`'days'` 等の時間ベース失効を併用すると Cron と二重に stale 化し書き込みが増えるため、バックストップとしては採用しない

  * `getRelatedWords` は `connection()` を使用して動的レンダリングを行い、`Math.random()` によりリクエスト毎に同レベルのランダムな関連単語を取得する機能を提供

* 単語詳細（AI生成＆多段キャッシュ）`src/data/word-detail.ts`

  * `getWordDetail(slug)`：`"use cache"` + `cacheTag(\`word-detail-\${slug}\`, 'word-detail')` + `cacheLife('max')` を付与したL1キャッシュ関数

  * 内部で L2（Redis） → L3（Gemini生成→正規化→Redis書き込み）の順で取得

  * Gemini応答のJSON抽出・トークン超過時の再試行（`maxOutputTokens` を 1024 → 2048 に段階的拡大）ロジックを持つ

* Upstash接続 `src/lib/upstash.ts`

  * 環境変数からRedisクライアントを初期化し、シングルトンとして利用

* 単語詳細キャッシュ `src/lib/wordCache.ts`

  * `word:<lowercased>` のキーで `WordDetails` をJSONとして保存/取得（`getWordDetails` / `setWordDetails` / `deleteWordDetails`）

* Server Actions `src/actions/word.ts`

  * `fetchWordDetail(slug)`：クライアントから呼び出すための Server Action。内部で `@/data/word-detail` の `getWordDetail` を呼び、失敗時は `null` を返す（学習モードのヒント表示などで利用）

* 型定義 `src/types/word.ts`

  * `WordDetails` 等の主要な型定義を管理する

* TTSフック `src/hooks/useTTS.ts`

  * 音声再生の状態管理、API呼び出し、GAイベント送信をカプセル化
  * 単語再生と例文再生の両方をサポート（`audioLoading`, `sentenceAudioLoading`）
  * `fetchTTS` を export し、聞き流しモードのように Component 側で再生制御したいケースにも対応
  * `fetchTTS` 失敗時は HTTP status code をエラーメッセージに含め、呼び出し側で 429（レート制限）と他の失敗を区別可能

* Favorites Context `src/context/FavoritesContext.tsx`

  * `localStorage`（未ログイン）と Supabase（ログイン中）をバックエンドとしたお気に入り単語の状態管理
  * `localStorage` は `src/lib/favorites-store.ts` の外部ストアとして `useSyncExternalStore` で購読する。マウント時に effect から `setState` する必要がなくなり、`react-hooks/set-state-in-effect` に抵触しない。SSR・ハイドレーション時は `getServerSnapshot()` が空配列を返すため描画の食い違いも起きない
  * `AuthContext` はユーザーIDが切り替わるたびに `authEpoch` を増やす。Supabase由来のremoteには `userId` と `authEpoch` の両方を記録し、現在の認証世代と一致する取得済みremoteだけを正とする。同一アカウントへの再ログインでも古いremoteを使わないため、Supabase再取得が失敗してもログアウト中に追加したlocalStorageのお気に入りを隠したり上書きしたりしない
  * ログアウト時の `localStorage` 書き戻しは layout effect で行う。`useEffect` だと書き戻し前の1フレームが描画され、D-2 で修正した「ログアウトでお気に入りが消えたように見える」症状が再発するため。書き戻し対象は直前の `authEpoch` で取得済みのremoteだけに限定する
  * `addFavorites(slugs)` は未登録の語（`pickUnfavoritedSlugs`）だけを末尾へ足し、追加した語数を返す。ログイン中は語数ぶんではなく1回の upsert（`ignoreDuplicates`）で Supabase へ送る。単体の追加と同じく楽観的更新で、失敗は `console.error` に記録する
  * `favoritesStatus`（`guest` / `loading` / `ready` / `error`）と `retryFavoritesSync()` を公開する。ログイン必須の画面（マイページ・復習キュー）は `ready` のときだけ描画することで、Supabase 取得前の `localStorage` の値を表示しない。復習画面で `error` の場合はローカル値へフォールバックせず再試行させる

* Favorites Store `src/lib/favorites-store.ts`

  * `localStorage` を `useSyncExternalStore` から購読するための外部ストア（`subscribe` / `getSnapshot` / `getServerSnapshot`）
  * `getSnapshot()` は生の文字列が変わったときだけパースし直してキャッシュする（毎回新しい配列を返すと再レンダリングが無限に走るため）
  * 自タブの書き込みは `emit()` で明示通知し、他タブの変更は `storage` イベントで追随する
  * ブラウザ設定などで `localStorage` の読み書きが拒否された場合は、最新スナップショットをメモリに保持するvolatile fallbackへ切り替える。永続化はできなくても現在のタブでは追加・削除・クリアを継続できる
  * 副作用を持つため、純ロジックの `favorites-sync.ts` とは分離している

* 復習スケジュール（純ロジック） `src/lib/review-schedule.ts`

  * Leitner ボックス方式の復習間隔（box 1..5 = 1 / 3 / 7 / 14 / 30日）と、期限判定・優先度付け・集計・連続日数更新・Supabase行との相互変換をまとめた副作用のないモジュール（ユニットテスト対象）
  * 「覚えている」で box +1（上限5）、「覚えていない」で box 1 へリセット＋`forgotCount` 加算、「あとで」は box を動かさず翌日まで見送る
  * 次回予定は「その日の開始時刻＋間隔日数」に丸める。`now + N日` にすると、毎晩ほぼ同じ時間に学習する人が数時間足りず1日ずれ続けるため
  * 「今日」の境界は `word-select.ts` の `getTodayKey()`（JST 7:00 区切り）を再利用し、アプリ内で日付の定義を二重に持たない
  * 出題順は「期限が来た既習語（期限が古い順）→ 未着手（お気に入り登録が古い順）」。未着手を後ろに置くのは、お気に入りが多いユーザーで既習語の復習期限が埋もれ続けるのを防ぐため

* 復習進捗アクセス層 `src/lib/review-progress-repo.ts` / `src/hooks/useReviewProgress.ts`

  * `review-progress-repo.ts` は `word_review_progress` / `learning_streaks` へのクエリだけを持つ薄いラッパー。行と型の変換は `review-schedule.ts` の純関数に委譲する。ネットワークを伴うためユニットテストは書かず、手動スモークテストで担保する
  * `useReviewProgress` はログイン中のみ Supabase から進捗と連続日数を読み、`FavoritesContext` と同じく `userId` ＋ `authEpoch` で取得結果の世代を管理する。ログアウト時に `localStorage` へ書き戻さない点がお気に入りとの違い（ログイン必須機能のため）
  * 採点は楽観的更新し、送信前に `src/lib/review-progress-outbox.ts` のユーザー別localStorageアウトボックスへ最新レコード／ストリークを保存する。flush はユーザー単位で直列化し、連続採点のレスポンスが逆順に完了して古い値で上書きされることを防ぐ。成功した値だけを内容一致確認付きで削除し、失敗分は次回マウントまたは次回採点でSupabaseへ再送する。Supabase側が新しい場合は最終採点日時・学習日・自己ベストを比較して統合する
  * localStorage が拒否された環境は同一タブ内のvolatile Mapへ退避する。アウトボックスは再送専用で、マイページの正本は引き続きSupabase。連続日数の更新はその日の最初の採点1回だけキューへ追加する

* Share Target Context `src/context/ShareTargetContext.tsx`

  * シェア対象となるDOM要素の状態管理を行う（`createPortal` でのSNSボタン埋め込みに利用）

* 共通UI

  * `src/components/common/Footer.tsx`：静的ページへのリンク・著作権表示
  * `src/components/common/CookieConsent.tsx`：初回訪問時のクッキー同意バナー（クライアント。同意/拒否で Cookie を書き込み、ローカル状態で即時非表示）
  * `src/components/common/CookieConsentGate.tsx`：Server Component。`next/headers` の `cookies()` で同意 Cookie を読み、未決定の場合のみバナーを描画する。`app/layout.tsx` で `<Suspense>` に包んで使用し、レイアウト全体の動的化を防ぐ
  * `src/components/common/GoogleAnalyticsGate.tsx`：Server Component。同意Cookieが `true` の場合だけ `<GoogleAnalytics>` を描画し、同意前・拒否時はGA4を読み込まない
  * Google広告スクリプトは撤去。所有確認用 `google-adsense-account` メタタグと `ads.txt` は常設。承認後の広告配置は別途検証する。
  * `src/components/common/TabNavigation.tsx`：単語一覧のレベル切り替えタブ
  * `src/components/common/A8AdBanner.tsx`：A8バナー。`NEXT_PUBLIC_AFFILIATE_ADS_ENABLED=true` でのみ表示。

* SEO

  * トップOGP画像 `src/app/opengraph-image.tsx`（Edge Runtime）
  * 単語別OGP画像 `src/app/words/[word]/opengraph-image.tsx`（各単語のタイトル＋日本語訳を描画）
  * **OGP画像のActive CPU対策**：`cacheComponents: true` の環境では metadata image route（`opengraph-image`）がビルド時にプリレンダリングされず、`generateStaticParams` / `dynamicParams = false` を付けても動的（ƒ）のままになる。そのため単語別OGPルートは両者を**持たない**。付けても出力は1枚も生まれない一方で、ビルドの静的生成対象だけが単語数ぶん増える（1,422 → 2,798ページ）ため、ローカルビルドが実測で静的生成 9.1s → 28.2s、全体 17s → 35s、macOSの圧縮メモリ 4.7GB → 11.4GB、swapin 1.4万 → 20万回まで悪化していた。未知スラッグの排除は Function 内の `getWordBySlug` チェックで代替し、画像を描かず `OG_IMAGE_NOT_FOUND_CACHE_CONTROL`（`s-maxage=3600`）付きの404を返す。データアクセスを一切持たない最小構成でも ƒ になること、`prerender-manifest.json` 上のOGPルートが0件であることを実測で確認済み。`export const revalidate` も同環境では無効。OGP画像1枚の生成は Satori のレイアウト計算と resvg による 1200x630 PNG のラスタライズを伴い Active CPU を大きく消費するため、放置するとリクエスト数に比例してCPUを焼く（Vercel Fluid の Active CPU 逼迫の主因）。対策として `OG_IMAGE_CACHE_CONTROL`（`src/lib/og-utils.ts`）を両OGPルートのレスポンスヘッダに付与し、CDN側で保持してFunction実行を「エッジごとに一度」まで畳む。`s-maxage` は単語詳細キャッシュ（`WORD_CACHE_TTL_DAYS` 既定30日／`cacheLife("max")`）と歩調を合わせた30日、期限切れ後も `stale-while-revalidate` で配信を止めない。あわせて `loadGoogleFont` を `'use cache'`（`cacheTag('og-font')` + `cacheLife('max')`）にし、画像生成ごとに発生していた Google Fonts への往復2回を除去した
  * **OGPフォントキャッシュのOOM対策**：`loadGoogleFont` は Google Fonts の `text=` を付けない安定したフルTTF URLを両OGPで共有する。サーバー向け truetype は `text=` が違っても実体が同じ約7MBのフォントだが、URL／キャッシュキーは文字列ごとに変わる。単語数分を保持した実測キャッシュは約10GBまで膨張しVercelの8GBビルドでOOMになったため、安定URL化してフォントキャッシュを1エントリへ集約する
  * `src/lib/public-page-metadata.ts` はトップ、単語一覧、学習モード、今日の単語、聞き流し、ガイドで使用する。ページ固有のタイトル・説明・正規URLをOpen GraphとTwitterカードにも反映し、共有画像はトップのOGP画像を使う。共有画像のURLには年版の年を `?v=<年>` として付け、年版を切り替えるとSNSのキャッシュも切り替わるようにする。
  * トップ・単語一覧のタイトルや見出し、トップOGP画像に出す「〇年版」の年は `src/lib/site-edition.ts` の定数で一元管理する。サイト開設日・規約の制定日・記事の日付などの過去の日付は対象外。
  * robots は `src/app/robots.ts` で生成する。公開ページのsitemapと更新日の扱いは「4.3.5 サイトマップ生成」に記載する。
  * 学習ガイドは `status: "published"` の記事を一覧・`generateStaticParams`・関連記事・sitemapへ出す。下書きの直接URLは404を返す。
  * manifest `src/app/manifest.ts` (PWA対応)
  * JSON-LD ヘルパ `src/lib/json-ld.ts`（単語詳細用の BreadcrumbList / DefinedTerm 生成と、全ページの JSON-LD を `</script>` で抜け出せない形に文字列化する `serializeJsonLd`）
  * **Googlebot への切断 HTML 問題（2026-10-03 時点で再現せず）**: 2026-07-21 の監査で、キャッシュ未生成（`x-vercel-cache: BYPASS`）の単語ページにて Googlebot だけが `<Suspense>` 未解決の切断 HTML を受信する現象を確認した。`htmlLimitedBots` の上書きは、Next.js ソース精査により本問題に無効と判明してリバート済み（メタデータ限定の設定で、Googlebot の botType は不変）。2026-10-03 の再検証では、Googlebot desktop／mobile にもプリレンダー済みの完全 HTML が返った。原因は未特定。経緯・再発時の切り分け手順・恒久対策候補（単語本体の動的境界撤去）は `docs/plans/seo-content-improvement-plan.md` に集約。

### 4.2 コンポーネント間の連携フロー

#### 単語詳細の取得（AI + 多段キャッシュ）

1. ブラウザが `/words/[word]` を開く
2. Server Component（`src/app/words/[word]/page.tsx`）が `getWordDetail(word)` を呼ぶ
3. `getWordDetail` は次の順に取得する

   * L1: Next.js Data Cache（ヒットすれば即返却）

   * L2: Upstash Redis（ヒットすれば即返却）

   * L3: Geminiで生成 → 正規化 → Redisへ保存 → 返却
4. クライアントはSSRされた `initialData` を描画する（`WordDetailClient`）

#### 今日おすすめ6語の選出

1. Server Component（TOP `/`、`/today-words`）が `getTodayRecommendedSelection()` を、`/today-words/listen` が薄いラッパー `getTodayRecommendedWords()` を呼び出す
2. `getTodayRecommendedSelection` は `'use cache'` Cache Component。UTC日付キー + `slug` の FNV-1a ハッシュで安定ソートし、先頭6語を日付キー・コーパス版と一緒に返却する。キャッシュは `cacheLife('max')` で長期保持し、毎日 JST 7:05 の Cronまたは `word-list` タグで再検証する
3. `TodayRecommendedWordsClient` は表示した順序を `from=today&picks=<JSON slug配列>` に載せる。
4. 単語詳細は日次キャッシュを取得せず、`resolveTodayNavigation()` で表示順を復元する。単語リストの版の違いでは全単語ナビへ切り替えない。復元できない場合は前後リンクを隠しておすすめ一覧への案内を表示する。
5. `TodayWordsListenClient` は選定済みの6語を props で受け取るのみで、選定ロジックを持たない（単一ソース化）
6. 同一日内は同一セットになり、日付が変わるとセットが切り替わる

#### 聞き流しモードの再生フロー

1. ユーザーが「今日おすすめの6単語」エリアの「聞き流し(Beta)」ボタンから `/today-words/listen` に遷移
2. Server Component が `getTodayRecommendedWords()` で6語を取得し、`TodayWordsListenClient` に渡す
3. クライアントは現在語＋次の語の `WordDetails` を `fetchWordDetail`（Server Action）経由で prefetch（例文の即時表示用）
4. 再生ボタンで「単語 → 英語例文 → 日本語例文」の順に `fetchTTS` を呼び、Audio 要素で順次再生
5. 各遷移は `audio.onended` で発火し、ref 経由で「自分が現役か」を検査してから次のステップへ進む
6. 最終単語の最終ステップ完了で完了メッセージを表示し、再生ボタンで先頭から再開可能

#### 発音音声の生成（TTS）

1. クライアント（`useTTS`）が `POST /api/tts` に `{ "text": "word", "language": "en" }` を送信
2. サーバが `TTS_API_KEY` を `x-goog-api-key` リクエストヘッダーで送信して Google Text-to-Speech API を呼び出し、`audioContent`（Base64）を取得。APIキーはURLに含めず、ブラウザにも返却しない
3. ブラウザが `data:audio/mp3;base64,...` として生成し、再生する

### 4.3 API仕様

#### 4.3.1 `POST /api/tts`

* 概要: 指定テキストの英語または日本語音声（MP3）を生成して返す

* ヘッダー:
  * `Content-Type: application/json`
  * `X-App-Source: toeic-client` （必須）

* リクエストボディ（JSON）

  * `text`: string（必須, 最大500文字）
  * `language`: "en" | "ja"（任意, デフォルト "en"）
  * `wordSlug`: string（任意。例文 TTS の場合は必須）

* セキュリティガード（順に評価）

  1. `X-App-Source: toeic-client` ヘッダーが必須
  2. `Origin` または `Referer` が `host` を含むこと
  3. `text.length <= 500`
  4. **Allowlist 検証**:
     * 単一英単語（空白を含まない英文）: `getWordBySlug(text.toLowerCase())` で語彙リストに存在することを確認
     * 例文（複数語、または日本語テキスト）: `wordSlug` を必須とし、Upstash Redis にキャッシュ済みの `WordDetails` を読み出して、`toeicExamples[].english/japanese` あるいは `meanings[].detailedMeanings[].example/exampleJapanese` のいずれかと完全一致（空白正規化後）すること。これにより、Referer 偽装攻撃に対する任意テキスト合成（コスト乗っ取り）を防止
  5. **レート制限**: Upstash Ratelimit による IP 単位 30 req/分（slidingWindow）。Redis にキャッシュ済みの結果を返す経路はカウンタを消費しない（cache miss のみ計上）
  6. **Google APIキー保護**: `TTS_API_KEY` は `x-goog-api-key` ヘッダーでGoogleへ送信し、URLクエリ・HTTPレスポンスには含めない

* キャッシュ階層

  * Redis 上の TTS キャッシュ（30日 TTL）。単一英単語は `tts:en:word:<slug>` キー、それ以外は `tts:<lang>:<wordSlugTag>:<sha256_12>` キー

* レスポンス（200）

  * `{ "audioContent": "<base64>" }`
  * `Cache-Control: public, max-age=86400`

* エラー

  * 400: `{ "error": "Invalid request body" }`
  * 400: `{ "error": "Text too long" }`
  * 400: `{ "error": "Word not allowed" }` — 単一英単語 allowlist に該当なし
  * 400: `{ "error": "wordSlug is required for example text" }` — 複数語または日本語テキストで `wordSlug` 未指定
  * 400: `{ "error": "Example text not allowed" }` — 例文テキストが語彙詳細の例文と一致しない
  * 403: `{ "error": "Unauthorized source" }` / `{ "error": "Unauthorized origin" }`
  * 429: `{ "error": "Too Many Requests" }` — レート制限超過。`Retry-After` / `X-RateLimit-*` ヘッダー付き
  * 500: `{ "error": "TTS_API_KEY is not configured" }` 等

#### 4.3.2 `GET /api/tts`

* 概要: 誤ったメソッド呼び出しに対するガード用エンドポイント

* レスポンス（405）

  * `{ "error": "Method Not Allowed", "message": "This endpoint requires a POST request with a JSON body containing the 'text' to synthesize." }`

#### 4.3.3 キャッシュ再検証 `GET /api/revalidate/words`

* 概要: 単語リストデータのNext.js Data Cache（`word-list`タグ）を無効化し、最新化を要求する

* クエリパラメータ

  * `token`: string（必須） - 環境変数 `REVALIDATION_TOKEN` と一致する値

* 動作

  * `revalidateTag('word-list', 'max')` を実行する

  * これにより、Data CacheはStale状態となり、次回アクセス時にバックグラウンドで最新データ（Blob）が再取得される（Stale-while-revalidate）

  * CDNキャッシュではなく、Next.jsサーバー内のData Cacheが対象

* レスポンス（200）

  * `{ "revalidated": true, "now": 1234567890 }`

* エラー

  * 401: `{ "message": "Invalid token" }`

#### 4.3.4 単語詳細キャッシュクリア `GET /api/revalidate/word`

* 概要: 特定の単語に対する L1 キャッシュ（Next.js Data Cache）をクリアする。オプションで L2 キャッシュ（Upstash Redis）もクリア可能。

* クエリパラメータ

  * `token`: string（必須） - 環境変数 `REVALIDATION_TOKEN` と一致する値
  * `slug`: string（必須） - キャッシュをクリアしたい単語（例: `additional`）
  * `upstash`: string（任意） - `true` を指定すると Upstash Redis のキャッシュも削除する
  * `vector`: string（任意） - `true` を指定すると、キャッシュクリア後に `getWordDetailFresh` で最新の WordDetails を取得し直し、embedding を再生成して Upstash Vector に upsert する（セマンティック検索の内容ズレ防止）。`upstash=true` と併用すると Gemini で完全再生成された内容が embedding に反映される

* 動作

  * `revalidateTag(\`word-detail-\${slug}\`, 'max')` を実行し、該当単語の L1 キャッシュをパージ
  * `upstash=true` の場合、`deleteWordDetails(slug)` により Redis からデータを削除
  * `vector=true` かつ Upstash Vector が設定済みの場合、`upsertWordEmbedding` により該当単語のベクトルを再投入し、成功後に Redis の `semsearch:index-version` を増分する。これにより旧世代の検索結果キャッシュは即時参照されなくなる

* レスポンス（200）

  * `{ "revalidated": true, "slug": "additional", "vectorUpdated": true, "semanticIndexVersion": 4, "message": "Cache for word 'additional' has been cleared." }`
  * Vectorを更新しなかった場合、`vectorUpdated` は `false`、`semanticIndexVersion` は `null`

* エラー

  * 400: `{ "message": "Missing slug parameter" }`
  * 401: `{ "message": "Invalid token" }`
  * 500: `{ "message": "Failed to revalidate word", "error": "..." }`

#### 4.3.4.1 Upstash（L2）単語キー削除 `GET /api/revalidate/upstash-word`

* 概要: Upstash Redis（L2）に保存された単語詳細キャッシュ（`word:<slug>`）を削除する（Next.js Data Cache（L1）は触らない）

* クエリパラメータ

  * `token`: string（必須） - 環境変数 `REVALIDATION_TOKEN` と一致する値
  * `key`: string（必須） - `word:` で始まるRedisキー（例: `word:ability`）

* 動作

  * `key` から `slug` を抽出し、`deleteWordDetails(slug)` を実行して削除する（正規化後のキーは `wordCache.ts:cacheKeyForWord` と同一）

* レスポンス（200）

  * `{ "deleted": true, "key": "word:ability", "normalizedKey": "word:ability" }`

* エラー

  * 400: `{ "message": "Missing key parameter" }` / `{ "message": "Only word:* keys are allowed" }` / `{ "message": "Invalid key format" }`
  * 401: `{ "message": "Invalid token" }`
  * 500: `{ "message": "Failed to delete Upstash word key" }`

#### 4.3.4.2 セマンティック検索 `POST /api/search/semantic`

* 概要: 日本語・英語の意味ベースクエリ（例:「延期する」「感謝を伝えるメールで使う単語」）から、意味の近いTOEIC単語を返す。`/words` の「意味で探す」タブから呼ばれる

* 入口UI

  * `/words`: `WordsExplorerClient` の「意味で探す」タブ → `SemanticSearchPanel`（結果表示を含む唯一のUI）
  * TOP: `SemanticSearchLauncher`（今日のおすすめの下、単語一覧の上。見出しは「意味で探す」）。結果UIは持たず、検索語を同一タブの `sessionStorage` へ保存してから `/words?mode=meaning&launch=<不透明ID>#word-explorer` へ遷移し、意味検索タブが `initialQuery` を自動実行する。検索語本文はURL、Vercelのリクエストログ、GA4の `page_location` に含めない。タブを閉じると一時データは削除され、URLだけを別タブへ共有しても検索語は復元されない
  * 検索語の一時保存・復元は `src/lib/semantic-launch-store.ts`（`sessionStorage`＋SPA遷移用メモリフォールバック）が担当する。URLパラメータ（`mode`/`launch`）の検証と組み立て、検索語の100文字切り詰めは `src/lib/semantic-launch.ts` の純粋関数に集約する
  * `WordsExplorerClient` は Next.js の `useSearchParams` でURLを購読し、ブラウザの戻る・進むや同一ページ内のモード変更へ追従する。静的プリレンダリングを保つため、`src/app/words/page.tsx` 側で同クライアントコンポーネントを `<Suspense>` に包む
  * `SemanticSearchPanel` は同一クエリの実行中Promiseをモジュール内Mapで共有する。React Strict Modeによるマウントeffect再実行でもAPIへの初回POSTは1回に抑え、各effect側のキャンセル判定でアンマウント後の状態更新を防ぐ
  * GA4: TOPカード送信時に `semantic_search_launch`（`query_length`・`source: top`）、検索実行時に `semantic_search`（`query_length`・`result_count`・`source: form|url`）。いずれも検索語本文は送信しない

* リクエスト

  * ヘッダー: `Content-Type: application/json`、`X-App-Source: toeic-client`（`/api/tts` と同じ同一オリジン検証あり）
  * ボディ: `{ "query": "延期する" }`（NFKC正規化・空白圧縮・小文字化後、最大100文字）

* 動作

  1. クエリを正規化し、RedisからVectorコーパス世代 `semsearch:index-version` を読む
  2. Redisのtop-K候補キャッシュ `semsearch:v3:<indexVersion>:<sha256先頭16桁>` を確認（ヒット時はレート制限を消費せず、現在の閾値を再適用して返却。TTL 7日）。世代取得に失敗した場合は、更新前の結果を誤って返さないよう結果キャッシュを読み書きしない
  3. キャッシュミス時は Upstash Ratelimit（sliding window、20回/分/IP、prefix `rl:semsearch`）を消費
  4. クエリを `gemini-embedding-001`（taskType: `RETRIEVAL_QUERY`、768次元、L2正規化）でembedding化
  5. Upstash Vector に `topK=10`・`includeMetadata: true` で近傍検索し、メタデータ（slug/term/level/japaneseTranslation）を検証
  6. 検証済みtop-K候補が1件以上の場合のみキャッシュへ保存し、`SEMANTIC_SEARCH_MIN_SCORE`（既定値 `0.82`）未満を除外して返却。閾値はキャッシュ読み出し時にも毎回適用するため、環境変数で変更しても旧フィルタ結果に固定されない

* レスポンス（200）

  * `{ "results": [{ "slug": "postpone", "term": "postpone", "level": "important", "japaneseTranslation": "延期する", "score": 0.91 }, ...], "cached": false }`（閾値以上、最大10件、関連度順）
  * UIではVectorスコアを確率・割合と誤認させないため「関連度○%」表示を行わない

* エラー

  * 400: `{ "error": "Invalid request body" }` / `{ "error": "Query is empty" }` / `{ "error": "Query too long" }`
  * 403: `{ "error": "Unauthorized source" }` / `{ "error": "Unauthorized origin" }`
  * 429: `{ "error": "Too Many Requests" }`（`Retry-After` ヘッダー付き）
  * 503: `{ "error": "Semantic search is not configured" }`（`UPSTASH_VECTOR_REST_URL/TOKEN` 未設定時）
  * 500: `{ "error": "Semantic search failed" }`

* ベクトルデータの投入・更新

  * 初回バックフィル: `npm run embed:words`（`scripts/embed-words.ts`）。全単語の WordDetails を Redis 優先で収集（未生成分は Gemini で生成して Redis に保存）→ `buildEmbeddingText` で1語=1ドキュメント化 → `gemini-embedding-001`（taskType: `RETRIEVAL_DOCUMENT`）でembedding → Upstash Vector に一括 upsert。単語リストはサイト本体と同じ `src/lib/word-source.ts` から読み込むため、既定はBlob（本番と同一コーパス）。Blobの全件投入が成功した場合だけ Vector インデックスを `range`で全件走査し、IDと `metadata.slug` が一致する単語ベクトルのうち、現行コーパスにないIDを `delete` する。`--limit=N` / `--only-cached` / `--source=local` / 生成失敗時は部分コーパスの誤削除を防ぐため削除同期をスキップする。upsertと必要な削除同期の後に `semsearch:index-version` を増分する。`--dry-run` / `--limit=N` / `--only-cached` / `--source=local|blob` オプションあり
  * 個別更新: `GET /api/revalidate/word?slug=<slug>&vector=true`（4.3.4参照）。upsert成功後に同じ世代キーを増分する
  * 世代更新前の結果キャッシュは削除スキャンせず、7日TTLで自然削除する

* 検索語の取り扱い

  * 検索語本文はクエリembedding生成のため Google Gemini API に送信される
  * TOPからの検索語は同一タブの `sessionStorage` に一時保存し、URLには不透明な起動IDだけを載せる。タブ終了時に削除される
  * Redisの結果キャッシュキーには検索語本文ではなくSHA-256由来の先頭16桁だけを使用する
  * GA4の `semantic_search` イベントには `query_length` と `result_count` だけを送信し、検索語本文は送信しない
  * UIと `/privacy` でGeminiへの送信を明示し、個人情報・機密情報を入力しないよう案内する

#### 4.3.5 サイトマップ生成 `GET /api/sitemap`

* 概要: 主要公開ページ、公開ガイド記事、全単語詳細ページを含む `sitemap.xml` を動的に生成する。
* 動作:
  * `next.config.ts` の `rewrites` 機能により、`/sitemap.xml` へのアクセスがこのAPIルートへルーティングされる。
  * 全単語一覧を `getAllWords()` で取得し、XML文字列を組み立てて返却する。
  * `Cache-Control` ヘッダーを用いてキャッシュされ、再生成の負荷を抑える。
  * 公開の聞き流しモード（`/today-words/listen`）を掲載する。`noindex` のお気に入り聞き流し（`/favorites/listen`）と日替わりクイズ（`/today-words/quiz`）は掲載対象外。ログインなどの `noindex` ページも同様に扱う。
  * `lastmod` は公開ガイド記事の `article.updatedAt` から出力する。ガイド一覧（`/guide`）は各記事の更新日を表示して更新日順に並べるため、公開記事のうち最新の `updatedAt` を出力する。実更新日を管理していないURLでは省略する。

#### 4.3.6 サーバ側データ取得（`src/data/word-detail.ts` / `src/actions/word.ts`）

* 概要: 単語詳細（AI生成）を取得するためのサーバ関数群。ページ描画中（Server Component）に呼ばれる

* 関数

  * `getWordDetail(slug: string): Promise<WordDetails | null>`（`src/data/word-detail.ts`）: L1（Next.js Data Cache）でラップされた取得関数。Server Component から直接呼び出す
  * `fetchWordDetail(slug: string): Promise<WordDetails | null>`（`src/actions/word.ts`）: 上記を Server Action として公開（例外を握りつぶし `null` を返す）。学習モードのヒント取得などクライアントからの呼び出しに利用

* 返却

  * `null`: slugが単語リストに存在しない、または取得に失敗した場合

  * `WordDetails`: キャッシュまたは生成された詳細

* エラー

  * `GEMINI_API_KEY` 未設定時は例外を投げる（生成に失敗）

  * Upstash未設定/障害時も生成は継続するが、Redis読み書きは失敗する（ログに警告が出る）

### 4.4 データモデル定義

#### 4.4.1 単語一覧

```ts
export type Word = {
  slug: string;
  term: string;
  level: 'important' | 'medium' | 'high';
};
```

#### 4.4.2 単語詳細（AI生成）

```ts
export type WordDetails = {
  word: string;
  pronunciation: string;
  meanings: Array<{
    partOfSpeech: string;
    meaning: string;
    detailedMeanings: Array<{
      number: number;
      definition: string;
      example: string;
      exampleJapanese: string;
      context: string;
      frequency: string;
      synonyms: string[];
      grammarPattern?: string;
    }>;
  }>;
  wordForms: Array<{ form: string; type: string }>;
  synonyms: string[];
  nuance: string;
  toeicExamples: Array<{ english: string; japanese: string }>;
  englishDefinition: string;
  japaneseTranslation: string;
  etymology?: string;
  usageNotes?: {
    commonCollocations?: string[];
    register?: string;
    regionalVariations?: string;
  };
};
```

#### 4.4.3 復習進捗（Supabase・ログイン中のみ）

```ts
export type ReviewRecord = {
  slug: string;
  box: number;              // 0 = 未着手, 1..5 = Leitner のボックス
  reviewCount: number;
  forgotCount: number;
  lastReviewedAt: number | null;  // epoch ms
  nextReviewAt: number | null;    // epoch ms（null は「いつでも復習対象」）
};

export type StreakState = {
  lastStudyDateKey: string | null;  // JST 基準の "YYYY-MM-DD"
  currentStreak: number;
  bestStreak: number;
};
```

対応するテーブルは `supabase/migrations/20260827000000_word_review_progress.sql` で管理する。

| テーブル | 主なカラム | 備考 |
| --- | --- | --- |
| `word_review_progress` | `user_id` / `word_slug` / `box` / `review_count` / `forgot_count` / `last_reviewed_at` / `next_review_at` | `unique (user_id, word_slug)`、`(user_id, next_review_at)` にインデックス |
| `learning_streaks` | `user_id`(PK) / `last_study_date` / `current_streak` / `best_streak` | `last_study_date` は **JST の日付**をクライアントで算出して保存する（`now()::date` は UTC のため使わない） |

RLS は `favorites` と同じく「自分の行のみ全操作可」（`auth.uid() = user_id`）。Data API 経由で読み書きするため `authenticated` ロールへの GRANT も含む（新しめの Supabase プロジェクトでは public スキーマの新規テーブルが自動公開されず、RLS があっても GRANT が無いと 42501 になる）。`updated_at` トリガー関数 `public.handle_updated_at()` はマイグレーション内で `create or replace` するため、Phase 1 の適用状況に依存しない。SQL は冪等（`if not exists` / `drop ... if exists`）で、失敗しても原因を直して丸ごと再実行できる。手動セットアップ手順とトラブルシューティングは `docs/operations/mypage-review-flow-setup.md`。

## 5. 開発ガイドライン

### 5.1 コーディング規約

* TypeScriptの `strict`を前提に実装する（`tsconfig.json`）

* Next.js App Routerの構造に従い、UIは `src/app/**` 配下に配置する

* import alias `@/*` を使用する（`@` は `src` を指す）

* Lintは `npm run lint` を必ず通す（`eslint-config-next` の推奨に準拠）

* React 18以降でのレンダリング中のRef更新（Ref mutation during render）によるエラー（`react-hooks/refs`）を防ぐため、レンダリング中に直前の値を保持して条件付き更新を行う場合は、`useState` を用いた派生ステートのアプローチを採用する

### 5.2 テスト方針（ユニット＋E2E＋手動）

純粋ロジックは Vitest、ゲストのお気に入り永続化と今日おすすめの前後移動は Cypress E2E、その他の結合・UI は手動スモークテストで確認する。

#### E2Eテスト（ローカル・CI）

* `cypress/e2e/*.cy.ts` を `npm run test:e2e` で実行する。ブラウザ上の操作と再読み込みで検証し、保存値やナビゲーションをモックしない。
* 今日おすすめの表示順を実際のリンクから取得し、全件の往復・両端のリンク非表示・再読み込み後の `picks` 維持を確認する。日付から選定を再計算しない。
* Cypressの型は `cypress/tsconfig.json` に分離し、`npm run typecheck:e2e` で検証する。アプリのTypeScriptとVitestの収集対象からは除外する。
* `npm run test:e2e:ci` はOS一時ディレクトリにsrc・public・設定だけをコピーし、`.env*`・本物の単語ファイル・`.next` はコピーしない。プロセス環境も許可したOS変数だけを引き継ぐ。
* 固定9語をローカルHTTPから既存の `BLOB_URL_*` ローダーに渡し、Redis SDKのGETには固定解説を返す。9語から選ぶ6語の表示順を検証することで、全単語への誤フォールバックも検知する。データ取得・日次選定・保存・ナビのアプリコードは置き換えない。
* 一時コピーの共有node_modulesシンボリックリンクを扱えるWebpackでproduction buildし、production server起動後にCypressを実行する。終了時はサーバーと一時コピーを削除。失敗時にログ・画像・動画を7日保存する。追加のサービスシークレットは不要。
* 通常の `test:e2e` は実際の開発サーバー向けで、Redis／Geminiとローカル単語ファイルが必要。詳細は [Cypress実行手順](operations/cypress-e2e.md)。

#### ユニットテスト（自動・CI）

* 副作用のない純粋ロジックは `src/lib/*.ts` に切り出し、`src/lib/(tests)/*.test.ts` に配置してテストする（`environment: "node"`、シークレット不要）。
* `server-only` モジュール（`src/data/words.ts`、`src/data/word-detail.ts`、`src/app/api/tts/route.ts`、`src/hooks/useListenPlayer.ts`）からテスト対象を切り出す際は、純粋関数を `src/lib/` に置き（`server-only` を付けず、サーバ専用型は type-only import）、元モジュールはそれを import して利用する（ロジックを二重に持たない）。
* 現行スイート:
  * `word-select.test.ts` — 単語パース／重複排除、FNV-1a ハッシュ、JST 日付キー（7時切替）、「今日の6単語」決定論的選定
  * `today-navigation.test.ts` — 今日の6語から開いた単語詳細の前後ナビ（表示順の `picks` スナップショットをコーパス変更後も往復で維持、旧日付・版より表示スナップショットを優先、不正JSON・重複・未知slug・件数超過・現在語や削除済みの語との不整合では全単語へフォールバックせず拒否、件数未満の選定とslug記号のエンコード、旧 `today`/`v` リンクの照合とスナップショットへの格上げ）
  * `word-search.test.ts` — 見出し語検索のクエリ正規化（NFKC・空白圧縮・小文字化）、お気に入り一覧の前方一致（`filterWordsByTermPrefix`：元の順序を保ち完全一致を先頭へ、途中一致は対象外、入力配列を変更しない）、単語一覧の `*` ワイルドカード検索（`filterWordsByTermQuery`：正規表現メタ文字をリテラル扱い、コーパス側も正規化）
  * `word-detail-parse.test.ts` — Gemini 応答の JSON 抽出（コードフェンス除去・truncation 検知）と正規化（既定値補完・件数上限）
  * `word-detail-disclosure.test.ts` — 単語詳細で長い要素を折りたたむ判定（長い補足文、件数か総文字数の多いタグ一覧、件数が多いか長い例文、詳細が複数あるか定義が長い意味）と、短い内容を開いたままにする境界
  * `tts-utils.test.ts` — テキスト正規化、slug サニタイズ、TTS キャッシュキー生成、例文 allowlist マッチング
  * `listen-utils.test.ts` — 聞き流しモードの `pickExample` フォールバック
  * `favorites-sync.test.ts` — お気に入り同期（保存データのパース、マージ、一括追加対象の抽出、マージ可否判定、upsert 行の構築）
  * `auth-redirect.test.ts` — ログイン後の `?next=` のオープンリダイレクト対策（`sanitizeNextPath`）。サイト内パスはクエリ・フラグメントごと返し、未指定・外部URL・`//`・`///`・`//localhost`、タブ・改行・制御文字・バックスラッシュを含む値はフォールバック先に置き換える。ログイン画面を基準に解決してもサイト内に留まることも検証
  * `review-schedule.test.ts` — Leitner遷移、JST日境界、期限・苦手順、集計、ストリーク、Supabase行変換、未送信進捗との統合
  * `review-progress-outbox.test.ts` — 再送アウトボックスの保存形式検証と壊れた行／JSONの安全な除外
  * `review-session-store.test.ts` — 固定した復習集合／残りslugの保存形式と、集合外slug・不正JSONの拒否
  * `safe-compare.test.ts` — トークンの定数時間比較（`safeEqual`）
  * `public-page-metadata.test.ts` — 公開ページのmetadata生成（パスからの絶対URLの正規URL・`og:url`、タイトルと説明の共有、親レイアウトを置き換えても欠けないサイト名・言語・共有画像）
  * `study-utils.test.ts` — 学習モードの出題選定（連続正解数による難易度プール選択・同一単語の再抽選・順番出題）、`sessionStorage` 保存状態のパース、例文ハイライト分割（乱数は注入式にして全分岐を決定的に検証）
  * `study-saved-words.test.ts` — 保存一覧の形式検証、正常・不正・未対応バージョンの状態判定、異なる将来スキーマの解釈防止、文字列以外の要素の個別除去と採点後の保持、重複・空値の除去、分類移動・削除と順序保持、入力の非変更、現行コーパスへの絞り込み
  * `semantic-search.test.ts` — セマンティック検索のクエリ正規化（NFKC・空白圧縮・小文字化）、Vector世代付きキャッシュキー生成、最低類似度の設定・フィルタ、ベクトルL2正規化、embedding用ドキュメント組み立て（`buildEmbeddingText`：類義語の重複排除・空フィールド省略）、Vector検索結果／キャッシュ値のパース検証
  * `semantic-index-sync.test.ts` — 現行コーパス外の旧単語ベクトルIDの抽出、別用途・不正メタデータの除外、Blob全件成功時だけ削除同期を許可する安全ガードを検証
  * `semantic-launch.test.ts` — TOPから意味検索へ遷移するURLが検索語本文を含まず、不透明な起動IDだけを受け入れること、検索語の文字数上限を検証
  * `http-retry.test.ts` — 外部API呼び出しの再送方針（再送可能ステータス、429を再送しないこと）、SDK形式の `status` / `statusCode` とtimeout/abortの分類、`fetchWithRetry` の挙動（4xx即時失敗、5xx再送、試行ごとの新規 `AbortSignal`、本文読み取り失敗の再送、秘匿URL非露出）、`runWithTimeout` による処理全体の期限（タイマーの後片付け、再送しないこと、期限後に次の取得や保存へ進まないこと。擬似タイマーで検証）。`fetchImpl` を差し替えるため実通信は発生しない
  * `vector-requester.test.ts` — Upstash Vector Custom Requester のpath/body/Auth保持、503再送、400/429即時停止、本文JSON失敗の再送、token非露出
  * `word-detail-gemini.test.ts` — fake client により、429でtransport retryと第2プロンプトを送らないこと、不正JSONの場合だけ第2プロンプトへ進むことを検証（実通信なし）
  * `quiz-question-builder.test.ts` — 既存の訳をクイズの選択肢へ整える処理（語形の判定、訳語の絞り込み、代替の誤答の除外規則、決定論的な並び）
  * `daily-quiz.test.ts` — 今日の6語クイズの純粋ロジック（日付の範囲と表記、誤答生成プロンプトと応答の解析、候補ごとの検証、確認応答の解析、問題の組み立て、Redis保存値の検証、当日の6語との照合、結果の集計）
  * `daily-quiz-session.test.ts` — 端末に保存した回答の検証付き読み取り、表示する日の決定、回答・次へ・やり直しの状態遷移、作り直されたクイズへの古い回答の不適用
  * `daily-quiz-gemini.test.ts` — fake client により、クイズ全体の期限切れがSDKの試行へ伝わり再送しないこと、期限切れ後はリクエストを開始しないことを検証（実通信なし）
  * `json-ld.test.ts` — `serializeJsonLd` が `<` をエスケープして `</script>` を出力しないこと、U+2028/U+2029 のエスケープ、`JSON.parse` で元の値に戻ること、エスケープ不要な値は `JSON.stringify` と同じ文字列になること、単語詳細の JSON-LD（`generateWordDetailJsonLd`）に混入したタグも閉じタグにならないこと
  * `guide-articles.test.ts` — 学習ガイド記事データ（`src/data/guide-articles.ts`）の公開制御と整合性（下書き記事を公開slug一覧・公開記事一覧・最新記事・公開件数から外すこと、slugの一意性と関連記事の参照先の存在、出典URLが `https://` であること）
  * `content-review.test.ts` — 人手レビュー承認の判定（`contentFingerprint` / `hasCurrentHumanReview`：キー順に依存しない指紋、本文や例文の順序が変わると承認が外れること、AI支援のチェックや無記名のレビューを人手承認とみなさないこと）と、下書きのガイド記事を公開用の取得関数（`getGuideArticleBySlug` / `getPublishedGuideArticles`）で返さないこと
  * `audit-report.test.ts` — CIの依存関係監査ゲート（`scripts/audit-report.mjs`）。`npm audit` のJSON検証（エラー応答・`vulnerabilities` 欠落・未対応のレポート形式を拒否）と判定（許可リストのアドバイザリだけに由来するhighは除外し、許可外のhighは失敗。許可済みhighに合流した未許可アドバイザリはmoderate以下なら通し、high・critical・重大度不明なら失敗。根本アドバイザリを辿れないhighはfail-closed）
* Gemini/Redis/Blob/TTS を必要とするもの、React コンポーネントの描画は **ユニットテストの対象外**（下記の手動テストで担保）。

#### 手動テスト

結合・UI・外部依存は引き続き手動で確認する。

* トップページ

  * 一覧表示、タブ切り替え（最重要単語/中級単語/上級単語）、検索（前方一致＋ワイルドカード `*`）、ページングが期待通りに動作する
  * 「今日おすすめの6単語」プレビューが表示され、同一日内で同一単語が選ばれる
  * ヒーローに収録語数バッジと学習モード・お気に入りボタンが表示される。375px幅で横スクロールが発生しない

* セマンティック検索（`/words` の「意味で探す」タブ）

  * 「英単語で探す／意味で探す」のタブ切替が動作し、意味検索タブで日本語クエリ（例:「延期する」）から関連単語カードが関連度順に表示される
  * 結果カードから `/words/[slug]` へ遷移できる
  * 同一クエリの2回目はキャッシュから高速に返る（レスポンスの `cached: true`）
  * 関連の弱い候補（既定スコア0.82未満）が除外され、空結果時は該当なし表示になる
  * Vector更新後は同一クエリでも旧世代のキャッシュを使用せず再検索される
  * TOPのAI検索カードから送信すると `/words` の意味検索タブに遷移し、同じクエリが自動実行される（例クエリチップのタップでも同様）
  * 遷移先URLに検索語本文が含まれず、不透明な `launch` IDだけが含まれる。同一タブの再読み込み・戻る・進むでは検索語を復元し、URLだけを別タブへコピーした場合は自動検索しない
  * TOPへ戻った後も検索ボタンと例クエリチップが再操作でき、開発時のStrict Modeでも初回POSTは1回だけ送信される
  * GA4の `semantic_search` に検索語本文が含まれず、`query_length` と `result_count` のみ送信される
  * Upstash Vector 未設定時は「準備中」エラーメッセージが表示される（503）

* 詳細ページ

  * 既知の単語は表示され、未知の単語はページ内エラー表示になる（現状）

  * 2回目以降のアクセスで表示が高速化する（L1/L2キャッシュの効果）

  * 発音ボタンで音声が再生される

  * 主要訳と短いセクションは常に表示され、開閉対象の長いセクションも初回表示ではすべて展開される。「見る／閉じる」をマウス・タッチ・キーボードで切り替え、閉じた場合は件数・1行プレビューを確認でき、展開中は英語／日本語音声ボタンと類義語／関連単語リンクを操作できる

* 学習モード

  * ランダム表示され、「答えを見る」で訳・例文が出てから3択の採点ボタンが現れる。どの採点でも同じ画面で次のカードへ進み、「詳しい解説を見る」→「学習モード」で戻ると同じカードの答え面から再開できる

  * 戻る/進むで学習状態が継続しやすい（`sessionStorage`）

  * 「覚えていない」と「あとで」が別一覧に蓄積し、再読み込み・再訪後も保持される。一覧の語を選び、「覚えている」で削除できる。PCの左右配置と375px幅の折りたたみ表示を確認し、「学習を終えて確認」で過去分を含む一覧を見返せる。保存拒否時は保持範囲の案内が出る。「覚えていない」一覧の「一括お気に入り」で未登録の語だけが追加され、一覧には残る。ログイン中は別端末のお気に入りにも反映される（Cypressの自動検証範囲は [実行手順](operations/cypress-e2e.md) を参照）

* お気に入り機能

  * 単語詳細でお気に入りボタン（☆）を押すと登録/解除ができる

  * お気に入り一覧ページで登録した単語が表示される

  * ブラウザを閉じても保持される（localStorage）

* 復習モード

  * お気に入り単語のみを対象とした学習ができる

* SNSシェア

  * 詳細ページからTwitter/Facebook/LINEのシェア画面が開くこと

* エラー系

  * `GEMINI_API_KEY` 未設定で詳細生成が失敗し、詳細ページがエラー表示になる
  * `TTS_API_KEY` 未設定で `POST /api/tts` が500になる

* 静的ページ・SEO
  * `/about`, `/privacy`, `/terms`, `/contact` が正しく表示されること
  * `/sitemap.xml` にアクセスして全URLを含むXMLが返却されること

* データ更新

  * 単語データ更新後、Revalidation APIを叩いて最新データが反映されることを確認する

### 5.3 バージョン管理ルール

* `main` は保護ブランチ扱いを想定し、変更はPR経由で取り込む

* CI（lint/typecheck/test/E2E）が通過することをマージ条件とする方針。GitHubのrequired checksは別途設定が必要で、workflowファイルだけでは強制されない（実Blobコーパスのbuildはローカルで確認）

* Previewデプロイは `main` 以外のブランチpushで実行される

  * ただし、変更ファイルがすべて `*.sql` の push は CI と Previewデプロイの両方を起動しない。SQL とソースコードが混在する場合は通常どおり実行する。この除外はGitHub Actionsのみに適用され、Vercel Git連携には適用されない

* ProductionはVercel Git連携で自動デプロイする。追加の手動経路として `workflow_dispatch` も残っている

### 5.4 ドキュメント更新手順

* 更新ルールの正本は [`AGENTS.md`](../AGENTS.md#document-update-rule)。文書の役割と索引は [`docs/README.md`](README.md#管理ルール) を参照する。
* 本ドキュメントは設計概要を扱う。設計・データフロー・API・データモデル・キャッシュ・サーバー/クライアント境界の変更時に該当箇所と「最終更新日」を更新する。機能の詳細仕様や運用手順は該当文書へ集約し、ここからリンクする。
* 日付だけの更新や軽微な変更の履歴追記は不要。日常の変更履歴はGit・PRで確認し、以下の既存履歴は過去の記録として保持する。

## 更新履歴

| 日付         | 版   | 変更者 | 変更内容                                                           |
| ---------- | --- | --- | -------------------------------------------------------------- |
| 2025-12-19 | 1.0 | -   | 初版作成                                                           |
| 2026-01-06 | 1.1 | -   | 学習モード/多段キャッシュ/構成差分を反映                                          |
| 2026-01-15 | 1.2 | -   | 単語データのBlob化、Next.js/CI設定、/api/tts仕様、学習モードUIを最新コードに合わせて更新       |
| 2026-01-17 | 1.3 | -   | コンポーネントフォルダ構成変更（features分割）、お気に入り・復習モード追加を反映                   |
| 2026-02-01 | 1.4 | -   | キャッシュ再検証API（/api/revalidate/words）追加、環境変数REVALIDATION_TOKEN追加 |
| 2026-02-18 | 1.5 | -   | ファイル構造のリファクタリング（common, actions, typesフォルダの整理）を反映              |
| 2026-03-03 | 1.6 | -   | 単語データのBlob直接取得対応（環境変数追加）とドキュメント更新                              |
| 2026-03-07 | 1.7 | -   | SEO対策（GA4, 関連単語, FAQ構造化データ）およびSSG設定（ビルドタイムアウト対策でmaxDuration設定）を反映 |
| 2026-03-08 | 1.8 | -   | Tailwind CSSの採用を明記、関連単語取得（getRelatedWords）の動的レンダリング化（connection()利用）を反映 |
| 2026-03-15 | 1.9 | -   | SNSシェア機能追加、TTS多言語/例文再生対応、Geminiモデル更新(2.5-flash-lite)、React Compiler導入 |
| 2026-03-25 | 2.0 | -   | 個別単語詳細キャッシュクリアAPI（/api/revalidate/word）の追加を反映 |
| 2026-03-30 | 2.1 | -   | 「今日おすすめの5単語」ページ（/today-words）追加、TOPへのコンパクト表示導線追加、日付固定選出ロジックを反映 |
| 2026-04-11 | 2.2 | -   | Next.js 16.2.0への更新、/api/revalidate/word の upstash パラメータ追加、ナビゲーション(from=study/review/top)の仕様、週替わりランダム順一覧、派生ステート使用方針を反映 |
| 2026-04-11 | 2.3 | -   | 「TOEIC重要単語」SEO対策として、全単語一覧ページ（/words）の追加およびトップページのFAQ拡充を反映 |
| 2026-04-16 | 2.4 | -   | 静的ページ群（/about, /privacy, /terms, /contact）の追加、PWA対応（manifest.ts）、sitemap.xmlのAPIルート化、React Compilerとコンポーネントキャッシュ設定の明記を反映 |
| 2026-04-16 | 2.5 | -   | コード実装との整合性修正（`getWordDetail`の配置を`src/data/word-detail.ts`に訂正、Blobキャッシュタグを`word-list`に修正、高難易度単語ファイル`word_high.txt`追加、`Word`型の`level`フィールド追加、ローカル単語データパスを`__doc__/`に修正、ワイルドカード検索・単語別OGP・SSG設定・FavoritesContext/CookieConsent/Footer等の追補） |
| 2026-04-25 | 2.6 | -   | 「今日おすすめ5単語 聞き流しモード」（`/today-words/listen`）追加に伴う一連のハードニングを反映：(1) 5単語選定ロジックをサーバー側 `getTodayRecommendedWords` に単一化（Cache Component 化）、Client Component は dumb 化。(2) `/api/tts` の allowlist を強化し、例文 TTS は語彙詳細との完全一致を要求。レート制限を 30 req/分に調整、429 をユーザー UI で表示。(3) `useTTS.fetchTTS` を export、HTTP status をエラーに含める。(4) 聞き流し UI は ref ベースの状態機械で `audio.onended` の race を排除し、現在語＋次の語を prefetch。 |
| 2026-04-26 | 2.7 | -   | Google AdSense 審査要件に対応するため、プライバシーポリシー（`/privacy`）に「広告配信について（Google AdSense / 第三者配信事業者の Cookie 利用 / パーソナライズ広告のオプトアウト URL）」「アクセス解析ツールについて（Google Analytics / Cookie 利用 / GA オプトアウトアドオン）」セクションを追加。最終更新日表示も追加。 |
| 2026-04-26 | 2.8 | -   | AdSense「有用性の低いコンテンツ」対策として、(1) 学習ガイドセクション `/guide`、`/guide/[slug]` を新設（記事データは `src/data/guide-articles.ts`、初期 5 本：スコア別必要語彙／Part 5 頻出語／忘却曲線／ビジネス語彙／単語選定基準）。各詳細ページは `Article` + `BreadcrumbList` JSON-LD 付き、`generateStaticParams` で全記事を SSG。(2) About ページを E-E-A-T 強化（運営者情報・サイト開設動機・単語選定根拠・AI 解説の品質管理フロー・更新方針）。(3) Footer に「学習ガイド」導線追加。(4) `/api/sitemap` に `/guide` および全記事 URL を追加（記事は `priority=0.75 / changefreq=monthly`）。 |
| 2026-04-26 | 2.9 | -   | AdSense Phase 1 追加対応：(1) 学習ガイド記事を 5 本追加（試験当日の持ち物／Part 7 速読とディスコースマーカー／Part 3・4 リスニング先読み／類義語使い分け 15 ペア／直前 1 週間プラン）し、計 10 本に。(2) `/study`、`/today-words` に SSR の解説セクションを追加（インターリーブ学習の根拠・5 単語選出ロジック・推奨学習サイクルなど。`/study` の解説はコンテンツの妨げにならないよう本体下部に配置）。(3) TOP ページに「学習ガイド｜最新記事」カードグリッドを追加し、TOP→`/guide/[slug]` の内部リンクを強化。(4) 記事内 `wordLinks` で参照する単語は word.txt / word_mid.txt / word_high.txt に存在するもののみに限定。 |
| 2026-05-05 | 3.0 | -   | 単語一覧（`/words`）から詳細（`/words/[word]`）への遷移UX改善：`prefetch={false}`（Vercel Edge Request 削減）と SSG（`generateStaticParams` で全語ビルド時生成）の組み合わせにより、クリック時にRSCペイロード取得待ちで画面が固まり、かつSuspense境界がビルド時に解決済みのため `loading.tsx` のスケルトンが視覚的に出ない問題に対応。`useLinkStatus`（Next.js 15.1+）を使った `WordLinkPending` クライアントコンポーネントを追加し、クリック直後に対象タイル上で pulse オーバーレイを表示することで体感的な遅延を解消（`src/app/words/page.tsx` と `src/components/features/words/WordsListClient.tsx` の `<Link>` に組込み）。SSG / prefetch 設定はコスト最適化として維持。 |
| 2026-05-09 | 3.1 | -   | Vercel ISR Writes 急増（毎日数万件）対策：(1) `getTodayRecommendedWords` の `cacheLife` を `hours` → `days` に変更。選定ロジックは JST 日付キー依存で1日1回しか結果が変わらないにも関わらず、毎時失効でTOP/`/today-words`/`/today-words/listen` の3ページ × `cacheComponents` サブツリーが乗算的に書き込みを発生させていた。(2) `/words/[word]/opengraph-image.tsx` に `export const revalidate = 2592000`（30日）を追加し、Bot 再クロール時の不要な OG 再生成を抑制。 ※`/words/[word]/page.tsx` への `export const revalidate` / `dynamicParams` 追加は `cacheComponents: true` 環境では非互換でビルドエラーになるため見送り。 |
| 2026-05-10 | 3.2 | -   | 「今日おすすめの5単語」が JST 7時に更新されない問題（`cacheLife('days')` の境界が JST 7時に揃わない）対策：(1) `getTodayRecommendedWords` の `cacheLife` を `'weeks'` に延長し、自動失効を実質止める。(2) `/api/revalidate/today-words` エンドポイントを新設し、`revalidateTag('today-recommended-words', 'max')` を呼ぶ。Vercel Cron からの `Authorization: Bearer ${CRON_SECRET}` と手動実行の `?token=${REVALIDATION_TOKEN}` の両方を受け付ける。(3) `vercel.json` に Cron を追加し、毎日 UTC 22:05（= JST 7:05、`getTodayKey()` の日付境界 JST 7:00 を 5 分越えた直後）に同エンドポイントを叩く設定を投入。境界より前に発火させると逆に前日選定が再キャッシュされて 1 日ずれるため、必ず境界後に発火させる。これにより ISR Writes は 1 日 1 回に最小化され、かつ JST 7時きっかりに今日の5単語が更新される。 |
| 2026-05-17 | 3.3 | -   | Upstash Redis（L2）の単語詳細キャッシュをキー指定（`word:<slug>`）で削除する管理用API（`/api/revalidate/upstash-word`）を追加。 |
| 2026-05-31 | 3.4 | -   | 「お気に入り単語 聞き流しモード」（`/favorites/listen`）を追加。 |
| 2026-06-04 | 3.5 | -   | 自動テスト（Vitest ユニットテスト）を整備し CI に組み込み。`server-only` 付きモジュール内の純粋ロジックを `src/lib/` 配下に切り出して単体テスト可能化：(1) `word-select.ts`（`words.ts` から単語パース／重複排除・FNV-1a ハッシュ・JST 日付キー・「今日の5単語」選定を抽出）、(2) `word-detail-parse.ts`（`word-detail.ts` から Gemini 応答の JSON 抽出・正規化を抽出）、(3) `tts-utils.ts`（`api/tts/route.ts` からテキスト正規化・slug サニタイズ・キャッシュキー生成・例文 allowlist マッチングを抽出）、(4) `listen-utils.ts`（`useListenPlayer.ts` から `pickExample` を抽出、フックは後方互換で re-export）。各 `src/lib/(tests)/*.test.ts` に計39テストを追加（外部シークレット不要）。`.github/workflows/ci.yml` に `npm run test` ステップを追加し、lint と併せてマージ条件とした。 |
| 2026-06-07 | 3.6 | -   | 寄付募集ページ（`/donate`）を追加。Amazon ギフト券（E メールタイプ）による任意の寄付を募集し、寄付方法・使い道・留意事項を掲載。Footer に「寄付のお願い」導線を追加。 |
| 2026-06-08 | 3.7 | -   | セキュリティ／CI ハードニング：(1) CI（`.github/workflows/ci.yml`）に `npm run typecheck`（`tsc --noEmit`）ステップを追加し、型エラー・本番ビルド破壊が lint/test をすり抜けないようにした（`package.json` に `typecheck` スクリプト追加）。(2) 各 `/api/revalidate/*` のトークン比較を `src/lib/safe-compare.ts:safeEqual`（SHA-256 ハッシュ後に `crypto.timingSafeEqual`）に置換し、タイミング攻撃と長さリークを排除。(3) `/api/tts` の Origin/Referer 検証を部分一致（`includes`）から `src/lib/tts-utils.ts:isSameHost`（`new URL().host` の厳密一致）に変更し、`example.com.attacker.com` 型のバイパスを防止。(4) README／本ドキュメントの AI SDK 表記を実態（`@google/genai` の `GoogleGenAI`）に修正。 |
| 2026-06-10 | 3.8 | -   | Vercel ISR Writes 超過（Hobby 上限 20万ユニット/月）対策：`getWordDetail`（`src/data/word-detail.ts`）と単語リスト取得 `getWordsData`（`src/data/words.ts`）の `cacheLife` を `'weeks'`（revalidate 7日）→ `'max'`（revalidate 30日）に延長。約1,300語 × ページ本体／単語詳細データ／OG画像の各キャッシュエントリが Bot クロール等の定常アクセスで週次再書き込みされていたものを月次に削減（約1/4）。単語解説・単語リストはほぼ不変のコンテンツであり、更新時は既存の `/api/revalidate/word` / `/api/revalidate/words` でオンデマンドにパージできるため、長期キャッシュ化による運用上の影響はない。 |
| 2026-06-10 | 3.9 | -   | PR #39 レビュー指摘対応：`getWordsBlob()`（`src/data/words.ts`）が Blob 取得失敗（非 200 応答・fetch 例外・Blob 欠損）時に空配列を返していたのを、例外を投げるよう変更。`cacheLife('max')` 化に伴い「一時的な取得失敗で空/欠けた単語リストが最大30日キャッシュされる」リスクがあったが、例外時はキャッシュ未書き込み＆再検証失敗時は直前の正常キャッシュ継続となるため解消。副作用として、ビルド時に Blob 取得が失敗した場合は `__build_placeholder__` フォールバックではなくビルド失敗となる（単語ゼロのデプロイより安全側）。 |
| 2026-06-21 | 4.0 | -   | Vercel ISR Writesの日次多発対策：(1) 単語詳細レイアウトの `WordNavigation` から `getTodayRecommendedWords()` 呼び出しを除去し、今日の5語は遷移URLの `today` クエリでClient Componentへ引き渡す方式へ変更。日次タグが全 `/words/[word]` ページへ伝播し、約1,350ページが日次再検証対象になる問題を解消。(2) `getTodayRecommendedWords` を `cacheLife('days')` から `'max'` へ変更し、更新契機を JST 7:05 の Vercel Cron に一本化。 |
| 2026-06-22 | 4.1 | -   | 4.0 のレビュー指摘対応：(1) `cacheLife('max')` は自己失効しないため日次回転が Cron 単一障害点になる点を、運用前提（Cron 死活監視）としてドキュメントに明記（`'max'` は維持）。(2) `?from=today` で `today` クエリが欠落／全て無効な場合（旧リンク等）に前後ナビが消えていたのを、全単語ナビへフォールバックするよう修正（`WordNavigationClient`）。(3) `today` 文脈以外で `allWords` の Map 構築・クエリ解析が走っていたのを `isFromToday` ガードで回避。(4) 「今日おすすめ」語数の重複ハードコード（`getTodayRecommendedWords` の `5` と Client の `slice(0, 5)`）を `src/lib/word-select.ts` の共有定数 `TODAY_WORDS_COUNT` に集約。 |
| 2026-06-28 | 4.2 | -   | 学習モード（`/study`）に「あとで」判定を追加。選択した単語はセッション内の「あとで確認」一覧に保持され、右側リストからクリックしてメインカードで再確認できるようにした。 |
| 2026-06-28 | 4.3 | -   | モバイルの LCP 最適化：Cookie 同意バナーが `localStorage`＋クライアント `useSyncExternalStore` 依存でハイドレーション後（≈2.4秒）にしか描画されず、その遅延描画要素が LCP として採用されていた（PageSpeed Insights モバイルの「LCP の内訳」が render delay 2,410ms を示し、LCP 要素が同バナーの `<p>` だった）。判定を Cookie に移行し、Server Component `CookieConsentGate.tsx`（`next/headers` の `cookies()` で同意 Cookie を読む）を新設、`app/layout.tsx` で `<Suspense>` に包んで使用。未決定の訪問者にはサーバー HTML にバナーを含めて即時描画し、同意/拒否済みではサーバー側で一切描画しない（ちらつきも解消）。`CookieConsent.tsx` はクライアントのまま `document.cookie` 書き込み＋ローカル状態で即時非表示に簡素化。`cacheComponents` 下でも `<Suspense>` 境界により Cookie 読み取りのみ動的化され、レイアウト本体は静的プリレンダリングを維持（ビルド出力は各ページ ◐ Partial Prerender）。Cookie 名・有効期限の定数は `src/lib/cookieConsent.ts`（`"use client"` を**付けない**中立モジュール）に集約し、サーバー（ゲート）・クライアント双方から import する。※当初 `CONSENT_COOKIE_NAME` を `"use client"` 付き `CookieConsent.tsx` から export し Server Component 側で import していたため、サーバー側で定数が `undefined` になり（`"use client"` モジュールのエクスポートはサーバー側でクライアント参照に置換される）、`cookies().get(undefined)` が常にミスして毎回バナーが表示される不具合があった。定数を中立モジュールへ移して解消。 |
| 2026-07-08 | 4.4 | -   | TOPページのSuspenseストリーミング境界を調整。`Home` 本体から単語リスト取得の直接 `await` を除去し、「今日おすすめの5単語」・単語一覧＋統計・FAQ/FAQPage JSON-LD を async Server Component と個別 `<Suspense>` 境界へ分離。ページシェルを単語データ取得待ちから切り離し、各ブロックに安定したスケルトン fallback を追加してレイアウトシフトを抑制。 |
| 2026-07-12 | 4.5 | -   | Supabase による任意ログイン + お気に入り同期（Phase 1、`docs/operations/phase1-login-favorites-sync-setup.md` 準拠）を追加。(1) `@supabase/supabase-js` + `@supabase/ssr` を導入し、`src/lib/supabase/client.ts`（ブラウザ）/ `server.ts`（サーバー、`server-only`）を新設。(2) `src/proxy.ts` を有効化（旧 `proxy.ts.disabled` を置換）。Supabase セッションリフレッシュ専用とし、Vercel Proxy 実行量を抑えるため matcher は `/login` と `/auth/*` に最小化。認証状態の表示はクライアント側 `onAuthStateChange`（`src/context/AuthContext.tsx`）で解決し、既存ページの静的キャッシュ（PPR/SSG）を維持。(3) `/login`（Google ログインのみ・noindex）と `/auth/callback`（認可コード交換）を追加。ログイン状態はTOP右上の `AuthStatus` と Footer に表示。(4) `FavoritesContext` を拡張：未ログイン時は従来どおり localStorage（キー `toeic_favorites`）、ログイン時は Supabase `favorites` テーブル（RLS で本人のみアクセス可）を楽観的更新で読み書き。初回ログイン時に localStorage のお気に入りを upsert（`ignoreDuplicates`）でマージし、成功時のみ localStorage を削除 + `toeic_favorites_merged_at` を記録（失敗時は残置し次回再マージ）。ログアウト時はアカウントのお気に入りを localStorage へ書き戻し、ログアウト後も同じお気に入りが見え続けるようにする（当初は書き戻さない方針だったが、スモークテストで「消えたように見える」と判明し改定）。書き戻し時には持ち主のユーザー ID を `toeic_favorites_owner` に記録し、ログイン時に照合（`shouldMergeLocalFavorites`）して「印なし（ゲスト）or 本人」のみマージ。別人の印が付いたデータはマージも表示合流もせず、共用ブラウザでのアカウント切替時に他人のお気に入りが自アカウントへ混入するのを防ぐ。純ロジックは `src/lib/favorites-sync.ts` に切り出し、`src/lib/(tests)/favorites-sync.test.ts` でユニットテスト。(5) プライバシーポリシー・About・TOP・寄付ページの「会員登録なし」文言を「ログイン任意（ログイン時はアカウント情報とお気に入りを Supabase に保存）」の記述へ更新。DB スキーマ（`profiles` / `favorites` + RLS + トリガー）は Supabase SQL Editor で適用済み（定義は上記 setup ドキュメント §3-2）。 |
| 2026-07-12 | 4.6 | -   | `/login` の未ログイン表示に、ログイン済み表示と同じスタイルの「トップへ戻る」ボタンを追加。 |
| 2026-07-14 | 4.7 | -   | Google検索結果のサイト名候補だけを「TOEIC語彙ラボ」に変更。対象を初期HTMLへ直接出力する `WebSite.name`、`og:site_name`、Next.js `applicationName` に限定し、SEOタイトル・description・H1・canonical・子ページタイトル末尾・publisher/author・PWA/OGP表記は従来の「TOEIC重要単語」を維持。「TOEIC 最新単語」「TOEIC重要単語」の既存順位への影響を抑えるため、TOPの小ラベルとFooterのみ両名称を併記。 |
| 2026-07-19 | 4.8 | -   | 学習モード `StudyClient.tsx`（728行、SonarCloud 認知的複雑度41、ESLint `react-hooks/exhaustive-deps` 警告5件）を挙動変更なしでリファクタリング。(1) 出題選定（連続正解数による難易度プール選択 `selectWordPool`・同一単語の再抽選 `pickRandomStudyWord`・順番出題 `pickSequentialStudyWord`）、`sessionStorage` 保存状態のパース `parsePersistedStudyState`、例文ハイライト分割 `splitSentenceByTerm` などの純粋ロジックを `src/lib/study-utils.ts` へ抽出し、`src/lib/(tests)/study-utils.test.ts` に40件のユニットテストを追加（乱数を注入式にして難易度分岐を決定的に検証）。(2) UI を `StudyCard` / `StudyActions` / `LaterWordsSidebar` / `HintExample` / `AutoResizingText`（`src/components/features/study/`）に分割し、カウントダウン＋BFCache 復元判定を `useStudyCountdown`、学習進捗＋永続化を `useStudyProgress` フックへ分離。関数を effect 内またはモジュールスコープへ移す構造で ESLint 警告5件を解消（React Compiler 方針に従い手動 `useCallback` は不使用）。`StudyClient.tsx` は 262 行のオーケストレーターになった。 |
| 2026-07-19 | 4.9 | -   | 「今日おすすめ」の選定数を5語から6語へ変更。`TODAY_WORDS_COUNT` を単一ソースとし、TOP／`/today-words`／`/today-words/listen`／単語詳細の `today` クエリナビゲーション／聞き流し完了表示を6語で統一。カードはモバイル2列・タブレット3列・PC6列に調整し、表示文言・メタデータ・聞き流し仕様・ユニットテスト・READMEを同期。 |
| 2026-07-19 | 5.0 | -   | ローカル開発用の単語データフォルダーを `__doc__/` から `__words__/` へ変更。`src/data/words.ts`、Git ignore、開発手順、関連するリポジトリ内スキル／ルールの参照先を同期。 |
| 2026-07-20 | 5.1 | -   | Claude Code向けプロジェクトスコープMCP設定を整備。Next.js DevTools／Playwright／GitHub／Upstashの用途、MCP認証用環境変数、最小権限・秘密情報管理の注意点をREADMEと本ドキュメントへ追加し、Upstash MCPを現行CLI形式へ更新。 |
| 2026-07-21 | 5.2 | -   | 「TOEIC重要単語」検索上位化に向けた SEO 監査（記録: 旧 `docs/plans/seo-audit-action-plan.md`。2026-10-03 に `seo-content-improvement-plan.md` へ統合）と、確定した P1 修正の反映。**P0（Googlebot 切断 HTML）は調査中で未修正**：本番 UA 別テストでキャッシュ未生成の単語ページにて Googlebot だけが `<Suspense>` 未解決の切断 HTML を受信する現象を確認したが、当初対策の `htmlLimitedBots` 上書きは Next.js ソース精査により**本問題に無効**と判明（`htmlLimitedBots` はメタデータ限定・`Googlebot` の botType は設定で不変・`shouldWaitOnAllReady` は両 bot で既に true）したためリバート。原因は Vercel/ビルド層と推定し、ローカル再現による切り分けを次の一手とする。**P1（確定・反映済み）**: (1) sitemap から `noindex` ページ（`/favorites`・`/review`）を除外。(2) 実更新日を管理しない URL（全単語詳細・日次ローテーションの `/today-words`）の固定 `lastmod` を削除。(3) 旧 `public/robots.txt`（`robots.ts` に置換済みの残骸）を削除。※監査当初案の「JSON-LD publisher/author のサイト名統一」は変更履歴 4.7 の既存順位保護方針（意図的な分離）と競合するため**実施しない**判断で確定。 |
| 2026-07-22 | 5.3 | -   | TOP、全単語一覧、ログイン、お気に入り、今日のおすすめ、聞き流し、学習、復習の青系背景と、単語詳細のティール系背景を、色相はそのままに一段濃く調整。白に抜けていた中間・下端にも薄い色を残し、ログイン画面にも共通背景を適用。 |
| 2026-07-22 | 5.4 | -   | 検索流入が多い全単語一覧 `/words` の直帰・迷子対策として、SEO索引を学習ハブUIへ刷新。(1) ファーストビューに今日おすすめ6語・暗記テスト・お気に入り・学習ガイド導線を集約。(2) `WordsExplorerClient` を新設し、前方一致／ワイルドカード検索、目標スコア、A〜Z頭文字の複合フィルター、36語ずつの段階表示、検索0件状態を実装。GA4に `words_search` / `words_filter` / `word_detail_open` を追加。(3) 全1,300語超の完全索引はServer Componentの通常リンクを維持しつつ、ネイティブ `<details>` でレベル→頭文字の二段階に折りたたみ。表示中の検索カードだけに `WordLinkPending` を限定して1,300件超のClient Component境界を削減。(4) 目標スコア別学習ポイントを独立アコーディオン化し、スコア別／忘却曲線ガイドへの文脈リンクを追加。(5) metadata description に残っていた旧固定件数を「1,300語以上」へ改め、単語リスト更新時の件数乖離を防止。 |
| 2026-07-22 | 5.5 | -   | `/words` 検索UIのレビュー指摘を反映。(1) 目標スコアフィルターを名前付き `group` として支援技術へ公開し、検索欄のWebKitネイティブクリアを非表示化。(2) レベル件数を検索語・頭文字に連動するファセット件数へ変更し、A〜Z選択時は検索語を解除して意図しない0件を防止。(3) 頭文字ボタンを40pxへ拡大し、未参照の結果IDを削除。(4) 検索計測をsubmit依存の `words_search` から、700msデバウンス・2文字以上・重複抑止付きのGA4推奨 `search` へ変更。(5) レベル名・スコア・索引説明を中立モジュール `src/lib/word-level.ts` に集約。 |
| 2026-07-26 | 5.6 | -   | 依存脆弱性の解消とお気に入り状態管理のリファクタ。(1) `npm audit` の high 11件のうち、本番依存の `next`（SSRF／Middlewareバイパス等9件、`>=16.2.11` で修正）と `postcss`（Path Traversal、`>=8.5.18` で修正）を更新し本番依存を0件化。いずれも宣言済みsemver範囲内でロックファイルが古いだけだった。(2) `overrides` の `brace-expansion@^5.0.2` が脆弱な最終版 `5.0.7` を固定ピンしていたため `^5.0.8` へ修正（`npm audit fix` は `overrides` を書き換えないため自動修正できなかった）。無効だった `brace-expansion@^1.1.7` のピン（`^1.1.7` を満たす最高版が 1.1.16 のため元から no-op）は削除。(3) 残る dev 依存の `brace-expansion` 1.x 系（`eslint-plugin-import`／`jsx-a11y`／`react` が最新版でも `minimatch@^3.1.2` に依存）は 1.x に修正版が存在せず、パッチ版 5.0.8 は CJS export がオブジェクトのため `minimatch@3` の `expand(pattern)` 呼び出しを壊す。よってCIの `nodejs-audit` を「本番依存はブロック（`npm audit --omit=dev`）／全体は許可リスト方式（`npm run audit:ci`）」の2ステップに分割。後者は `scripts/check-audit.mjs` が受容済みアドバイザリ（GHSA-mh99-v99m-4gvg、見直し期限 2026-10-31）のみを除外し、それ以外の high 以上が出れば失敗するため、今後増える dev 依存の脆弱性は見逃さない。(4) `eslint-config-next` を 16.2.12 へ更新し、`eslint-plugin-react-hooks` 7.1.1 が検出する `react-hooks/set-state-in-effect` を解消。`FavoritesContext` の `localStorage` 読み取りを `useSyncExternalStore`（新設 `src/lib/favorites-store.ts`）へ移行し、取得元の判定を `remote.userId === userId` による導出に変更。ログアウト時の書き戻しは1フレームの空表示を防ぐため layout effect で実行する。(5) ESLintの無視対象に `coverage/**` を追加。 |
| 2026-07-26 | 5.7 | -   | 5.6のコードレビュー指摘を修正。(1) `npm audit --json` がレジストリ障害のエラーJSONを返した場合に `vulnerabilities ?? {}` で正常扱いしていたfail-openを解消。`scripts/audit-report.mjs` でレポート形式・`error`・`vulnerabilities` を検証し、根本アドバイザリを解決できないhigh/criticalも含めてfail-closed化。正常・エラー・未知形式・未解決経路をユニットテストで固定。(2) `AuthContext` にユーザー切替ごとの `authEpoch` を追加し、`FavoritesContext` のremoteをユーザーID＋認証世代で識別。同一アカウントへ再ログインしてSupabase取得に失敗した場合も古いremoteを再利用せず、ログアウト中に追加したローカルお気に入りを保持する。ログアウト書き戻しも直前世代のremoteだけに限定。(3) `favorites-store` にvolatileなインメモリフォールバックを追加し、localStorage書き込みが拒否されても現在のタブではお気に入り操作が反映されるようにした。 |
| 2026-07-30 | 5.8 | -   | セマンティック検索「意味で探す」を追加（RAG導入・提案①）。(1) `/words` の検索UIに「英単語で探す／意味で探す」タブを新設し、日本語の意味・場面クエリ（例:「延期する」「感謝を伝えるメールで使う単語」）から関連単語を関連度順に表示する `SemanticSearchPanel` を実装。カード配色は新設の中立モジュール `wordLevelStyles.ts` へ集約。(2) `POST /api/search/semantic` を新設：クエリをNFKC正規化→Redis結果キャッシュ（`semsearch:v1:<sha256_16>`、TTL 7日、空結果は非キャッシュ）→Upstash Ratelimit（20回/分/IP、キャッシュヒットは非消費）→`gemini-embedding-001`（768次元・L2正規化、`RETRIEVAL_QUERY`）でembedding→Upstash Vector `topK=10` 検索。`X-App-Source`＋同一オリジン検証はTTSと同方式。(3) 初回バックフィル用 `npm run embed:words`（`scripts/embed-words.ts`、tsx実行）を追加：WordDetailsをRedis優先で収集し未生成分はGeminiで生成、`buildEmbeddingText` で1語=1ドキュメント化してバッチembedding→一括upsert（メタデータ: slug/term/level/japaneseTranslation）。`--dry-run`／`--limit`／`--only-cached` 対応。(4) `GET /api/revalidate/word` に `vector=true` を追加し、キャッシュパージ後に `getWordDetailFresh`（L1バイパスの新設export）で最新詳細を取得してembeddingを再upsert。(5) ロジック共有のため Gemini生成を `word-detail-gemini.ts`、Redis保存値パースを `parseStoredWordDetails` として切り出し。純粋ロジックは `semantic-search.ts` に集約して `semantic-search.test.ts` で検証。環境変数 `UPSTASH_VECTOR_REST_URL/TOKEN` を追加（インデックスは768次元・cosineで作成）。 |
| 2026-07-30 | 5.9 | -   | セマンティック検索のP1レビュー指摘を修正。(1) Vectorインデックスの更新世代をRedisキー `semsearch:index-version` で管理し、検索候補キャッシュを `semsearch:v3:<indexVersion>:<sha256_16>` へ変更。`npm run embed:words` の全upsert完了後と `/api/revalidate/word?...&vector=true` の個別upsert成功後に世代を増分し、旧結果をTTL満了前でも参照不能にした。世代取得失敗時は安全側で結果キャッシュをバイパス。(2) `SEMANTIC_SEARCH_MIN_SCORE`（既定0.82）を追加し、topK候補から閾値未満を除外。キャッシュにはtop-K候補を保存して読み出しごとに現在の閾値を再適用し、設定変更も即反映。Vectorスコアを確率と誤認させる「関連度○%」表示を廃止。(3) GA4 `semantic_search` から検索語本文を削除し、`query_length` と `result_count` のみに限定。UIとプライバシーポリシーに検索語のGemini API送信を明記し、個人・機密情報を入力しないよう案内。(4) 世代パース、世代別キー、閾値設定、結果フィルタのユニットテストとREADME／運用TODOを同期。 |
| 2026-07-31 | 5.10 | -   | セマンティック検索の場面クエリ例を、ポジティブな「感謝を伝えるメールで使う単語」へ統一。検索候補ボタン、入力プレースホルダー、README、運用TODO、テスト用クエリを同期。検索ロジック・Embedding・Vectorデータは変更なし。 |
| 2026-07-31 | 5.11 | -   | TOPページにAI意味検索の入口カードを追加（リダイレクト型）。(1) ヘッダー直下・今日のおすすめの上に `SemanticSearchLauncher` を新設。結果UIは持たず、送信・例クエリチップで `/words?mode=meaning&q=<クエリ>#word-explorer` へ遷移する設計とし、結果表示を `SemanticSearchPanel` の1箇所に維持しつつ検索URLをシェア可能にした。(2) URLパラメータ純粋ロジック（`buildSemanticSearchUrl`／`parseSemanticLaunchParams`、100文字切り詰め）を `crypto` 非依存のクライアント安全モジュール `src/lib/semantic-launch.ts` へ分離し、`SEMANTIC_QUERY_MAX_LENGTH` の定義元もここへ移動（`semantic-search.ts` は再export）。`semantic-launch.test.ts` で検証。(3) `WordsExplorerClient` は `useSyncExternalStore` で `location.search` を読み、URL指定を初期タブ・初期クエリに反映（SSRは英単語タブで静的描画、`setState`-in-effect なし）。`SemanticSearchPanel` に `initialQuery` を追加しマウント時1回の自動検索（StrictMode二重実行はcancelledフラグで吸収、fetch部を `fetchSemanticResults` として抽出）。(4) GA4に `semantic_search_launch`（`query_length`・`source: top`）を追加、`semantic_search` に `source: form|url` を付与。検索語本文は引き続き送信しない。 |
| 2026-07-31 | 5.12 | -   | TOPページAI意味検索のレビュー指摘5件を修正。(1) 検索語をURLの `q` から同一タブの `sessionStorage` 受け渡しへ変更し、URLにはランダムな `launch` IDだけを載せることでVercelログとGA4 `page_location` への本文露出を防止。別タブへURLだけを共有した場合は自動検索しない。(2) TOPカードにGemini API送信と個人・機密情報を入力しない旨を送信前から表示。(3) 永続化していた `isNavigating` stateをReact transitionへ変更し、遷移後に戻っても操作不能にならないよう修正。(4) `WordsExplorerClient` を `useSearchParams`＋Suspenseへ移行し、ブラウザ履歴へ正しく追従。(5) `SemanticSearchPanel` の同一クエリ実行中Promiseを共有し、Strict Modeのeffect再実行による二重POSTを防止。ユニットテスト、README、プライバシーポリシー、運用TODOを同期。 |
| 2026-07-31 | 5.13 | -   | PR #46 のP2レビュー指摘2件を修正。(1) `scripts/embed-words.ts` がローカルの `__words__/*.txt` を直接読んでいたため、Blob 側のリストと差分があると本番限定の単語が検索不能になり、削除済みの単語が404リンクとして残る問題を修正。ローカル／Blob の分岐と取得処理を `src/lib/word-source.ts`（`server-only` なし・Next.js キャッシュ非依存）へ切り出し、`src/data/words.ts` はキャッシュ層としてこれを呼ぶ形に変更。CLI も同じローダーを使うため既定でBlob（本番と同一コーパス）を投入する。取得元を明示する `--source=local|blob` を追加し、Blob 取得時は `BLOB_READ_WRITE_TOKEN`（直接URL未設定時）を事前検証する。(2) `WordsExplorerClient` がレンダー中に `getSemanticLaunchQuery`（`sessionStorage`）を読んでおり、サーバー描画では空・ブラウザ初回描画では検索語が返るため、TOPからの起動フローでハイドレーション不一致が起きていた。`useSyncExternalStore`（サーバースナップショットは常に空文字）へ変更し、ハイドレーション完了後に `SemanticSearchPanel` の `key` を切り替えて一度だけ再マウントすることで、初期クエリとローディング状態を不一致なく確定させる。 |
| 2026-08-02 | 5.14 | -   | PR #46 の残りのP2レビュー指摘を修正。Blobの全コーパスを欠落なくupsertできた場合だけ Upstash Vector をページング走査し、現行slug集合にない旧単語IDを削除する。IDと `metadata.slug` が一致するレコードのみを対象にし、`--limit` / `--only-cached` / `--source=local` / 生成失敗時は削除をスキップする安全ガードを追加。判定ロジックは `semantic-index-sync.ts` に切り出してVitestで固定した。また、`scripts/embed-words.ts` はNext.js管理外のNode/`tsx` CLIであり、`server-only` をimportすると通常のNode条件で即時例外になるため、import不要（禁止）とする境界を開発規約に明記。 |
| 2026-08-02 | 5.15 | -   | TTS APIキーのURL露出リスクを修正。Google Text-to-Speech REST APIの認証を `?key=<TTS_API_KEY>` クエリから `x-goog-api-key` リクエストヘッダーへ移し、URLスキャン・アウトバウンドトレース等にキーが記録される経路を除去。クライアント向け `/api/tts` のリクエスト／レスポンス仕様は変更なし。 |
| 2026-08-02 | 5.16 | -   | AdSense再申請対策（Phase 1）として審査モード `NEXT_PUBLIC_ADSENSE_REVIEW` を追加。有効化（`1`／`true`）すると、(1) 単語詳細ページ `/words/[word]` の `generateMetadata` に `robots: { index: false, follow: true }` を付与（AI生成テンプレページ約1,368件を検索インデックスから除外し、審査対象を手書きのガイド記事＋主要ページ中心にする）、(2) `/api/sitemap` から単語詳細URLを除外、(3) `A8AdBanner468x60` / `A8AdBanner728x90` を非表示化（審査中のアフィリエイトシグナル低減）。判定は新設の `src/lib/adsense-review.ts:isAdsenseReviewMode()` に集約し、`NEXT_PUBLIC_` プレフィックスにより Server/Client/Route Handler すべてで同一値を参照。承認後は環境変数を削除して再デプロイするだけで noindex・sitemap・バナーが一括で元に戻る。`robots.txt` は変更しない（`Disallow` すると Googlebot が noindex を読めなくなるため）。 |
| 2026-08-02 | 5.17 | -   | AdSense再申請対策（Phase 2）として学習ガイド記事を 5 本追加し、記事レコード計 16 本に（`src/data/guide-articles.ts`）。追加記事：(1)「意味で探す」AI 検索の使い方、(2) 聞き流しモード活用ガイド、(3) 紛らわしい英単語 12 グループ、(4) 接頭辞・接尾辞による推測、(5) ビジネス英語のコロケーション。サイト固有機能の一次情報 2 本＋収録語ベースの語彙記事 3 本という構成で、受験体験記の創作は行っていない。全 `wordLinks` は収録 3 リストとの照合スクリプトで存在確認済み。公開テスト振り返り 1 本は出典再確認のため `indexable: false` とし、公開一覧・sitemap・関連記事から除外しているため、現在の公開記事は 15 本。 |
| 2026-08-02 | 5.18 | -   | `/guide` 記事一覧の並び順を配列定義順（実質古い順）から更新日の新しい順に変更。TOP ページの最新記事グリッドで使用している `getLatestGuideArticles()`（updatedAt desc → publishedAt desc → 定義の逆順）を一覧ページでも使用し、表示リストと `ItemList` JSON-LD の position を同一順序に統一。 |
| 2026-08-02 | 5.19 | -   | AdSense再申請前の信頼性・広告境界を整備。(1) グローバルAdSenseスクリプトを撤去し、所有確認用 `google-adsense-account` メタタグを常設、広告スクリプトは審査モード無効時のTOP／学習ガイドだけに限定。(2) GA4を明示同意後だけ読み込む `GoogleAnalyticsGate` を追加。(3) ガイドに可視の編集・公開責任者Rain、参考資料リンク、Article JSON-LDの `citation` を追加。(4) 根拠のない得点保証・固定忘却率・出題頻度・単語選定データを削除または独自目安と明記し、試験当日情報をIIBC公式の現行時刻・持ち物へ更新。(5) 「今日の5語」を共有定数の6語へ、「リッスン」を実UI名の「聞き流し」へ統一。(6) AboutにAI生成・未完了の人手確認・独自ランクを正直に明記し、TOPの不適切な `EducationalOrganization` と実装に合わない `SearchAction` JSON-LDを撤去。 |
| 2026-08-06 | 5.20 | -   | 「今日おすすめ」から単語詳細への `today` クエリを、6語のslugカンマ列（約80文字）から**選定に使われた日付キー1個**（`?from=today&today=2026-08-06`）へ短縮。URLの可読性改善が目的で、ISR Writes の前提（日次キャッシュタグを SSG 済みの `/words/[word]` へ伝播させない）は 4.0 のまま維持している。(1) `getTodayRecommendedSelection()` を新設し、選定6語 `words` と日付キー `dateKey` を同一 `'use cache'` エントリで返す。既存の `getTodayRecommendedWords()` はこれを包む**キャッシュなし**の薄いラッパーへ変更（`'use cache'` の二重定義でキャッシュエントリが2つになるのを避けるため）。(2) `WordNavigationClient` はクエリのslug照合をやめ、props で既に受け取っている `getAllWords()` の結果に対しサーバーと同じ純粋関数 `selectTodayWords()` で6語を再計算する。`src/lib/word-select.ts` は `TODAY_WORDS_COUNT` の import で既にクライアントバンドルに含まれており、追加コストはほぼない。(3) クライアントが自前で `getTodayKey()` を呼ばずサーバーの日付キーを持ち回るのは、端末時計のずれに加え、日付境界 JST 7:00 と Cron 実行 7:05 の5分間でクリック元の一覧と前後ナビの集合が食い違うため。(4) 日付キー検証 `parseTodayDateKey()` を `word-select.ts` へ追加（`YYYY-MM-DD` 形式＋実在日チェック）。旧形式のslug列を持つ既存ブックマークはこれに弾かれ、既存の全単語ナビへのフォールバックで安全に動作する。ユニットテスト8件を追加（計171件）。 |
| 2026-08-07 | 5.21 | -   | 5.20 のコードレビュー指摘を修正。日付キーだけでは単語コーパス更新後に同じ6語を復元できず、表示した集合と詳細ナビがずれる可能性があった。(1) slug集合を語順非依存でFNV-1a化した8桁 `wordListVersion` を追加し、URLを `?from=today&today=<日付>&v=<版>` とする。(2) 純粋関数 `resolveTodayNavigationSelection()` が日付・版・現在語の選定集合所属を一括検証し、コーパス差分、旧URL、不正URLでは全単語ナビへフォールバック。(3) 日次選定キャッシュへ `word-list` タグも付け、単語リスト更新時に派生キャッシュも stale 化。(4) コーパス追加後の不一致と集合外slugを含むユニットテストを追加。日次キャッシュは引き続き `/words/[word]` から参照せず、ISR Writes対策を維持。 |
| 2026-08-08 | 5.22 | -   | 外部API timeout / retry 実装のレビュー指摘5件を修正。(1) Gemini SDK内蔵retryを無効化し、`retryWithTimeout` で429を再送せず status を保持。単語詳細の第2プロンプトも不正JSON時だけに限定。(2) `classifyUpstreamFailure` がSDK固有の `status` / `statusCode` / `cause` とtimeout/abortを分類。(3) Redis・Vector・CLI・Blob `list()` を含む全経路に上限時間を追加。(4) `fetchWithRetry.consume` でJSON/text/ArrayBuffer本文までretry境界へ移動。(5) Upstash Vector公開Custom Requesterで対象HTTP 5xxを選択的に再送し、非冪等なRedis HTTP失敗は再送しない。fake client / stub fetch による回帰テストを追加。 |
| 2026-08-14 | 5.23 | -   | TOPのログイン導線に待機フィードバックを追加。`AuthStatus` の `prefetch={false}` リンク内で `useLinkStatus()` を使い、クリック直後はスピナーと「移動中…」を表示する。`/login/loading.tsx` とページ内の可視 `<Suspense fallback>`、Supabase初期認証判定は共通の `LoginCardFallback` を使い、ルート遷移からログインフォーム表示まで同寸のスケルトンを維持する。 |
| 2026-08-23 | 5.24 | -   | 単語詳細ページの長尺化を抑える内容量連動の開閉UIを追加。主要訳は常時表示し、品詞別詳説・長い補足文・3件以上の例文・件数や文字量が多いタグ一覧だけを初期折りたたみとする。共通 `WordDetailSection` はネイティブ `<details>`、件数／1行プレビュー／「見る・閉じる」表示、キーボードフォーカスを備える。判定を `word-detail-disclosure.ts` の純粋関数へ分離し、境界条件のVitestを追加。 |
| 2026-08-23 | 5.25 | -   | 単語詳細の開閉対象セクションを、ページ初回表示ではすべて展開する仕様へ変更。`WordDetailDisclosure` が初期open状態を管理し、ユーザーが閉じた後はその状態を保持する。展開中は重複する1行プレビューを隠し、閉じたときだけ件数・プレビュー・「見る」を表示する。 |
| 2026-08-27 | 5.26 | -   | マイページ（`/mypage`）と、お気に入り単語の復習導線を追加。**ログイン必須**の機能とし、扱うお気に入りは Supabase `favorites` 由来のものだけに限定する。(1) Leitner ボックス方式（1/3/7/14/30日）の復習スケジュールを新設。期限判定・優先度付け・集計・連続日数・DB行変換はすべて純関数 `src/lib/review-schedule.ts` に集約し、Vitest 46件を追加（`sanitizeNextPath` の4件と合わせて計272件）。「今日」の境界は既存 `getTodayKey()`（JST 7:00区切り）を再利用。(2) Supabase に `word_review_progress` / `learning_streaks` を追加（RLS は `favorites` と同形 + `authenticated` への GRANT）。マイグレーションは単体で完結する冪等な SQL とし、`handle_updated_at()` も内部で `create or replace` する。マイグレーションを `supabase/migrations/` でバージョン管理下に置き、手順を `docs/operations/mypage-review-flow-setup.md` に記録。連続日数の日付は UTC の `now()::date` ではなく JST 基準でクライアント算出する。(3) `FavoritesContext` に `favoritesStatus` と `retryFavoritesSync()` を追加。ログイン直後に `localStorage` の値が一瞬混ざるのを避けるため、ログイン必須画面は `ready` のときだけ描画する。既存の返り値・マージ／書き戻しロジックは変更なし。(4) `/review` に `?queue=due|weak|all` を追加。`due`/`weak` はログイン中のみ有効で、ゲスト・取得失敗・0件時は全件へフォールバックし案内バーを出す。キューごとに `sessionStorage` キーを分離。(5) `StudyClient` に任意 props `onGrade` / `wordDetailFrom` を追加（学習モードは渡さないため挙動不変）。「覚えていない」は遷移でアンマウントされるため同期的に通知する。(6) 認証ガードはクライアント側のままとし、`src/proxy.ts` の matcher は広げない（Vercel Proxy 実行量とページの静的キャッシュを維持）。現在時刻に依存する集計は `MyPageDashboard` に閉じ込め、Cache Components のプリレンダリングで `new Date()` を評価しない。(7) ログイン後の戻り先 `?next=` を `sanitizeNextPath()`（新規 `src/lib/auth-redirect.ts`、`/auth/callback` と共用・テスト付き）で検証。 |
| 2026-08-27 | 5.27 | -   | SQLマイグレーションだけを更新する push で CI／Vercel Preview を消費しないようにした。`.github/workflows/ci.yml` の push／PR と `.github/workflows/vercel-preview.yml` の push に `**.sql` の `paths-ignore` を追加し、SQL とソースコードが混在する変更は従来どおり実行する。デプロイ経路を GitHub Actions に一本化するため、`vercel.json` の `git.deploymentEnabled` を `false` に変更し、Vercel Git Integration の自動デプロイは停止。Production は従来どおり手動 `workflow_dispatch` とする。 |
| 2026-08-29 | 5.28 | -   | マイページ復習導線のコードレビュー指摘を修正。(1) ログイン向け復習は Supabase のお気に入りと進捗が揃うまで開始せず、別アカウント由来の一時的なlocalStorage値がキューや進捗へ混入する経路を遮断。お気に入り取得失敗時は再試行画面にする。(2) `due` / `weak` の最大10語を開始時に固定し、採点のたびに11語目以降が補充される問題を解消。固定集合と未採点slugもユーザー／認証世代別 `sessionStorage` に保存し、単語詳細から戻っても再補充しない。固定集合の消化後は完了画面を表示。(3) `queue` を単語詳細の戻る・前後リンクへ引き継ぎ、`from=mypage` も正式対応。(4) 採点をユーザー別localStorageアウトボックスへ先に保存し、Supabase送信をユーザー単位で直列化してから成功分だけ削除。失敗時は次回マウント／採点で再送する。競合時の統合純関数と保存形式テストを追加し、全279件に更新。(5) ログイン画面、About、プライバシーポリシーを、実際に保存する復習回数・回答結果・日時・連続日数・一時アウトボックスの説明へ更新。 |
| 2026-08-31 | 5.29 | -   | TOP上部の認証導線を統合。未ログイン時は従来どおり「ログイン」を表示し、認証完了後は同じ `AuthStatus` の位置を既存 `MyPageLinkButton` の「マイページ」へ自動で置き換える。独立していたログイン中バッジと重複マイページボタンを削除し、ログアウト操作は隣に維持。認証は引き続きクライアント側で解決し、静的プリレンダー方針と `/favorites` の solid CTA は変更しない。 |
| 2026-08-31 | 5.30 | -   | 復習モードの二重採点を防止。「覚えていない」は詳細遷移前に `forgot` を1回だけ保存し、同時に次の出題slugを画面stateと `sessionStorage` の両方へ保存する。単語詳細の戻る導線を「次の単語へ」とし、Next Router が戻り先を保持しても同じ単語で「覚えている」を再度押す必要をなくした。学習モードの復帰動作は変更しない。 |
| 2026-09-01 | 5.31 | -   | ローカル `npm run build` のメモリ逼迫を解消。`src/app/words/[word]/opengraph-image.tsx` の `generateStaticParams` と `dynamicParams = false` を撤去した。`cacheComponents: true` では metadata image route が プリレンダリングされないため両者は成果物を1枚も生まないが、ビルドの静的生成対象だけを 1,422 → 2,798 ページへ倍増させ、1,376件の「捨てられるプリレンダー試行」が Satori のレイアウト計算・resvg のラスタライズ・フォントバッファを 9ワーカー並列で抱えていた。実測（16GB / 10コア）で静的生成 28.2s → 9.1s、ビルド全体 35.0s → 17.0s、macOSの圧縮メモリ最大 11.4GB → 4.7GB、swapin 201,377回 → 14,448回、空きメモリ最小 14MB → 49MB に改善。`dynamicParams = false` が担っていた未知スラッグの遮断は、Function 内の `getWordBySlug` チェックで代替し、従来の「Not Found」画像生成をやめて `OG_IMAGE_NOT_FOUND_CACHE_CONTROL`（`s-maxage=3600`）付きの 404 を返す（Satori / resvg のコストは発生しない）。 |
| 2026-09-01 | 5.32 | -   | 復習モードの「覚えていない」→単語詳細→「次の単語へ」で戻った際、次の単語のカードに前の単語のヒント例文（Sample）が表示されたままになる不具合を修正。Next Router が戻り先の画面 state を保持するため、次の出題位置を `setCurrentWord` するだけではヒント表示状態（`hintExample` / `isFlipped` / カウントダウン）が前の単語のまま残っていた。`StudyClient` の `handleForgot` で復習モードのみ `startCardCountdown()` を併せて呼び、カードを次の単語の初期状態（例文非表示）へ戻す。学習モードは同じ単語へ戻る従来動作のままで変更なし。 |
| 2026-09-02 | 5.33 | -   | お気に入りを使った復習モード（`/review`）と聞き流し（`/favorites/listen`）を**ログイン必須**に変更。お気に入りの登録・一覧・学習モード・今日の6単語・その聞き流しは従来どおりログイン不要のまま残し、「制限」ではなく「同期と復習管理のため」の導線として提示する。(1) 共通の `FavoritePracticeLoginGate`（`src/components/features/auth/`）を新設し、`/review` と `/favorites/listen` の両方で再利用。ブックマーク等からの直接アクセスでも機能を開始せず、`?queue=` を保持したまま `/login?next=<元のパス>` へ送り、ログイン後は元のページへ戻す。(2) `/favorites` は未ログイン時のみ復習・聞き流しボタンを `FavoritePracticeLoginCard` に差し替え、`/login?next=/mypage` へ直接遷移させる（`/mypage` を挟まずタップ数を増やさない）。お気に入り0件のときは非表示。ログイン済みの3ボタン表示は維持し、`ReviewModeButton` / `ListenModeButton` は `favoritesStatus === "ready"` を条件に追加。(3) `FavoritesListenClient` をラッパー（状態分岐）と `FavoritesListenPlayer`（再生本体）に分割。従来は認証状態を見ずローカルのお気に入りを再生していたため、未ログインで従量課金の `/api/tts` を呼ばない構造にした。(4) `ReviewWrapper` のゲスト向け「お気に入り全件フォールバック」を廃止（進捗取得失敗時のフォールバックは維持）。ゲスト用 `sessionStorage` 共有キーも廃止し、キーは常にユーザーID＋`authEpoch` で分離。(5) GA4 に `favorite_practice_gate_view` / `favorite_practice_gate_cta`（`feature`＝`review`/`listen`/`card`）を追加。(6) 「ログインなしで復習・聞き流しが使える」と読める文言を更新：`MyPageLoginGate` / `LoginClient` / ログインページ metadata / About / プライバシーポリシー / TOP / 学習モードページ / ガイド記事（忘却曲線・レベル別・3日間プラン・聞き流し活用）/ `/review` metadata / `/favorites/listen` の解説。あわせて `/favorites/listen` 下部で「お気に入り一覧」と表示しつつ `/review` を指していたリンクを `/favorites` に修正。認証判定はクライアント側のままで `src/proxy.ts` の matcher は広げない。 |
| 2026-09-02 | 5.34 | -   | ログイン必須化の導線を修正。`/review` または `/favorites/listen` のログイン案内から認証した場合も、`?queue=` を含むアクセス元には戻さず、`/login?next=/mypage` 経由で必ずマイページへ誘導する。`FavoritePracticeLoginGate` から可変 `nextPath` を廃止し、案内文言と実際の着地を統一した。 |
| 2026-09-03 | 5.35 | -   | `.trae/` を廃止し、プロジェクト文書を標準的な `docs/` に集約。現行仕様の正本を `docs/architecture.md`、運用手順を `docs/operations/`、仕様書を `docs/specs/`、進行中の計画を `docs/plans/`、完了済み資料を `docs/archive/` に分類した。リポジトリ固有スキルはベンダー非依存の `.agents/skills/` へ移し、`.claude/skills/` と `~/.codex/skills/` のシンボリックリンク、`AGENTS.md`、README、ソースコメント、運用資料の参照先を更新。旧 `.trae/rules/` は `AGENTS.md` を単一の正本として廃止した。 |
| 2026-09-08 | 5.36 | - | 今日おすすめの前後ナビを表示slugのsnapshot方式へ修正。キャッシュ版不一致による全単語への逸脱を防止し、復元不能時は一覧への案内を表示。日次キャッシュのSSG依存は追加しない。 |
| 2026-09-15 | 5.37 | - | 技術スタックのバージョン表記を `package-lock.json` の実インストール版に合わせて更新。Next.js 16.2.0 → 16.3.5（`package.json` の `^16.2.11` の範囲内でロックファイルが先行していた）、eslint-config-next 16.2.0 → 16.2.12。README・`AGENTS.md`・`toeic-app-expert` スキルの「Next.js 16.2」表記も 16.3 に統一。依存関係自体の変更はなし。 |
| 2026-09-15 | 5.38 | - | 復習モード（`/review` の `queue=due` / `weak` / `all` と指定なし）から開いた単語詳細で、前単語/次単語ナビを非表示化。従来はキューに関係なくお気に入り全件をたどるため、固定セッション外の単語へ逸れたり、同じセッションで未採点のカードの解説を採点前に見られたりした。戻り先はヘッダの「次の単語へ」だけにする。`from=favorites` / `mypage` / `today` / `study` の前後ナビは変更なし。Cypress E2E `word-detail-navigation.cy.ts` を追加。 |
| 2026-10-03 | 5.39 | - | SEO計画を `docs/plans/seo-content-improvement-plan.md` に一本化し、旧 `seo-audit-action-plan.md` を削除。旧監査P0（Googlebot切断HTML）は Googlebot UA による本番再検証で再現しなかったため「調査中」から「再現せず」へ更新。サイト名の使い分けなど維持すべき判断、再発時の手順、残作業は統合先に移管。 |
| 2026-10-04 | 5.40 | - | TOPページの情報設計を整理。ヒーローのボタンを学習モード・お気に入りの2つに整理し、聞き流しを控えめな見た目へ変更。統計カードをヒーローの収録語数バッジへ移し、SNSシェアをページ末尾へ移動。「はじめての方へ」を単語一覧の後ろへ移し、意味検索を「意味で探す」、一覧検索を「英単語のつづりで検索」と明示。下部は学習ガイド → このサイトについて（3つの機能・使い方ガイド・運営者メッセージを統合）→ FAQ → 解説記事の順に再編し、ログイン必須の注記の重複を削減。本文・FAQ・JSON-LDの内容は維持。 |
| 2026-10-04 | 5.41 | - | 依存監査の許可リスト（`scripts/check-audit.mjs`）を更新。(1) braces の深いネストによるスタック枯渇 DoS（GHSA-vfj7-8cjw-p6xm、範囲 `<=3.0.3`）が公開され、`npm run audit:ci` が全ブランチで失敗していた。最新版 3.0.3 も範囲内で修正版が無く、経路は dev 依存の `tailwindcss@3` と `eslint-config-next` のみ（`npm audit --omit=dev` は0件）。`npm audit fix --force` が提示する `tailwindcss@4` は破壊的変更で、`eslint-config-next` 側の経路も残るため、見直し期限 2026-11-30 で受容。(2) brace-expansion 1.x 系（GHSA-mh99-v99m-4gvg）は 1.1.21 で修正済みとなり監査に出なくなったため、許可リストから削除。 |


### マイページの達成表示・定着度別一覧（2026-09-06）

- 今日の目安は `REVIEW_SESSION_LIMIT`（現在10語、対象が少なければ対象数）とし、到達後は達成メッセージと「もう N 語復習する」を表示する。期限到来の残件数は別に表示する。
- due / weak の固定セッションでは、完了語数・初期語数・残り語数を復習画面に表示する。全件モードと学習モードには表示しない。
- 苦手単語の × は「覚えていない」の累計回数と明記し、開始時の上限を適用した対象語数をボタンに表示する（途中再開時は保存済みセッションが優先）。
- 定着度は成果を中心に表示する。区分ボタンを押すとマイページ内で該当単語一覧を展開し、0件時は空状態を表示する。分類は `getRetentionLevel` を集計と共用し、詳細へのリンクは `from=mypage` を付ける。一覧は `sortByRecentReview` で最終採点日時が新しい順（定着済みなら最近覚えた順）に並べ、未採点の単語はお気に入り登録順で末尾に置く。定着日時そのものは保存していないため、定着後に再採点するとその日時で並び替わる。
- 確認項目：10語達成表示、due/weak の進捗と詳細からの復帰、4区分の件数と一覧、空区分、スマートフォン幅とキーボード操作。

### 初期表示のフォントと広告画像（2026-09-07）

本文は `globals.css` のシステムフォントを使用し、未使用の Geist / Geist Mono の初期化と preload を行わない。A8 の両サイズのバナー画像と計測ピクセルは `loading="lazy"` でブラウザーの表示領域への近接判定に応じて読み込む。幅・高さ・aspect-ratio は維持して表示領域を確保する。計測ピクセルも遅延するため、ページアクセス直後にはリクエストされない場合がある。審査モード中の非表示条件は従来どおり。

## 編集コンテンツの公開・修正（2026-09-18）

- ガイドは `status: published | draft` で公開を判定。公開検索・関連記事・static params・sitemapが同じ公開フィルタを使う。下書きは直接URLでもnotFound。`guide-lessons.ts` の自作演習を本文に合成し、ネイティブdetailsで解答を表示する。
- 単語取得は既存 `getWordDetail` のL1を維持し、内部取得で収録語確認→`word-editorial.json`→Redis→Geminiの順。編集データは型検証された版管理JSONで、Redisの期限や再生成に左右されない。埋め込みCLIも同じ編集データを優先する。
- 編集後は対象slugのL1とVectorを既存revalidation APIで更新する。全件再生成・削除は不要。
- `npm run audit:content` はBlobとRedisを読み取り、3レベル各10語をローカル `.artifacts` に保存。`npm run review:content` はガイド15本と標本30語のハッシュ・確認状態を出力する。AI照合を人の承認に変換しない。手順は `docs/reviews/README.md`。
- 全語の人手確認は未完了。語義内の根拠のない頻度表示は撤去。修正語には修正点・参考資料を表示する。

過去の更新履歴に記載された審査モードの「審査対象を絞る」という説明は当時の設計意図であり、現在の運用根拠ではない。noindexはAdSenseの審査除外を保証しない。

### TOPページのセクション配置

ヘッダー直下の先頭セクションは今日のおすすめ単語とし、初回学習案内、意味検索、単語一覧を続ける。初回学習案内は見出し14px・本文とリンク12px、余白はモバイル12px／sm以上16px。リンクは折り返し表示とし、モバイルは高さ44px以上、sm以上は36px以上を確保する。

### 音声エラーの表示と再試行

`useTTS` は取得失敗・`Audio.play()` の拒否・再生中の media error を区別し、`AudioErrorNotice` を該当単語/例文の近くに表示する。alert は使わず、再試行はユーザー操作でのみ行う。再生に失敗したブラウザー内キャッシュを破棄し、再試行時に取得し直す。リクエストの世代管理で後から届く古い応答を無視し、単語切り替え・アンマウント時は再生を停止する。学習・復習カードも同じ処理を使う。聞き流し向け `fetchTTS` の例外契約と関数参照は維持する。

学習カードの単語再生は表示用の `term` と照合用の `slug` を分けて渡す（例: CEO / ceo）。scope の後片付けではリクエスト無効化に加えて読み込み・エラー・再試行対象を解除し、取得中に A→B→A と戻ってもボタンが無効のまま残らないようにする。

### お気に入り全削除の確認

`FavoritesListClient` の全削除確認はネイティブ `<dialog>` を `showModal()` で開く。タイトル・説明をARIAで関連付け、初期フォーカスは「キャンセル」。背景の操作制限とEscapeによる終了、キャンセル後の起点へのフォーカス復帰はブラウザーに任せる。削除確定時はダイアログを閉じてから既存の `clearFavorites` を呼び、空状態のメッセージへフォーカスを移す。検索・ページ番号もリセットする。

### 難易度の名称・配色

名称・見出し・目標スコアは `src/lib/word-level.ts` の `WORD_LEVEL_INFO` に集約する。表記は「最重要／中級／上級」、見出しは「最重要単語／中級単語／上級単語」。`wordLevelStyles.ts` の青／violet／roseを、TOPタブ・統計・検索結果・全単語一覧・意味検索・今日のおすすめ・単語詳細で共有する。学習画面の「あとで確認」と詳細メタ情報も共通名称を使う。ブランド名の「TOEIC重要単語」は変更しない。

## 今日の6語クイズ（2026-11-11）

`/today-words/quiz` は、その日の「今日おすすめの6単語」を4択で確認する登録不要の機能で、今日を含む直近7日分を解ける。詳細な仕様と手動実行の手順は `docs/specs/daily-quiz/spec.md` に集約する。

* **生成**: 日次 Cron（`/api/revalidate/today-words`）が `ensureDailyQuiz()` を呼び、再検証の前に当日分を用意する。ページの描画や利用者のリクエストでは Gemini を呼ばない。正解と例文は既存の WordDetails を使い、誤答だけを `gemini-2.5-flash` に生成させる。候補は機械的な検証（`filterAiDistractors`）と別依頼の確認（`verifyQuizDistractors`）を通し、3つ残らない語は他の収録語の訳で代替する。
* **保存**: Upstash Redis のキー `quiz:v1:<dateKey>`（TTL 8日）。保存済みで当日の6語と一致していれば再生成しない。
* **読み取り**: `getRecentQuizzes()`（`'use cache'`、タグは `today-recommended-words` と `word-list`）が7日分を MGET で読む。当日分があれば `cacheLife('max')`、無ければ `cacheLife('hours')` とし、欠けている間だけ1時間ごとに読み直す。`/words/[word]` から到達できる箇所では呼ばない。
* **API**: `GET /api/revalidate/today-words` の応答に `quiz`（`status`: `generated` / `exists` / `failed`）が加わった。`quizDate=YYYY-MM-DD` で直近7日以内の日を生成し、`quiz=regenerate` で作り直す。クイズ全体には `runWithTimeout`（`src/lib/http-retry.ts`）で50秒の期限を設け、60秒の実行上限までに再検証と応答へ進む。期限切れは `failed` / `reason=timeout` とし、Gemini のキャンセルと取得前後の期限確認で後続処理を止める。クイズの生成に失敗しても再検証は行う。
* **クライアント**: 回答の進み具合は `localStorage` の `toeic-daily-quiz:v1` に保存し、`useSyncExternalStore` で読む。単語詳細の `from=quiz` は「クイズに戻る」だけを表示し、前後リンクを出さない。
