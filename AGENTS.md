# AGENTS.md

This file is the single source of truth for coding-agent guidance in this repository. Codex reads it directly; Claude Code reads it through the `@AGENTS.md` import in `CLAUDE.md`. Add project guidance here — never to `CLAUDE.md`.

## Commands

```bash
npm ci                  # Install dependencies (prefer over npm install)
npm run dev             # Start development server at http://localhost:3000
npm run build           # Production build (also validates TypeScript)
npm run lint            # Run ESLint (must pass before merging)
npm run start           # Start production server after build
npm run test            # Run Vitest unit tests (pure-logic only — see Testing below)
npm run test:e2e        # Run Cypress E2E tests against a running local server
npm run test:e2e:ci     # Build/run isolated production E2E with local HTTP fixtures (no secrets)
npm run test:e2e:open   # Open the interactive Cypress runner
npm run typecheck:e2e   # Type-check the isolated Cypress project
```

**CI runs lint, typecheck, Vitest/coverage, dependency audit, and Cypress E2E.** The E2E job builds an isolated production app with fixed local HTTP fixtures. Run the normal `npm run build` locally before pushing to also validate the real Blob corpus.

### Build Troubleshooting (Repository-Specific)

Production builds switch the word-list loader to Vercel Blob, so a complete build requires outbound network access to the configured `BLOB_URL_*` / Vercel Blob host.

- Start with one normal `npm run build` attempt. Do not run build, lint, and tests concurrently when diagnosing a build problem.
- If Turbopack remains at `Creating an optimized production build ...` with no new output for 60 seconds, treat it as stalled. Stop it once and switch to `npm run build -- --webpack`; do not repeatedly retry Turbopack.
- Continue subsequent retries with the same Webpack command so each retry changes only one variable.
- If TypeScript reports a nonexistent implicit type library such as `chai 2`, inspect `node_modules/@types` for empty duplicate directories ending in ` 2`. This is a corrupted local dependency tree, not a `tsconfig` issue. Run `npm ci` once, then retry the Webpack build; do not edit TypeScript configuration to mask it.
- If page-data collection fails with `ENOTFOUND` for `*.public.blob.vercel-storage.com`, rerun the same Webpack build with network/escalated sandbox permission immediately. Do not retry inside the restricted sandbox.
- A known-good Turbopack build (2026-09-01) compiled in about 3 seconds, type-checked in about 2 seconds, and generated about 1,420 static pages in about 9 seconds. The count is roughly the word list plus the non-word routes; it used to be about double that because `opengraph-image.tsx` carried a `generateStaticParams` whose prerender attempts produced nothing. If a build ever reports twice the expected page count again, look for a metadata image route that grew static params rather than assuming the corpus doubled. The page count alone is not a reason to wait through a silent multi-minute compile.
- Retry budget: one normal build, at most one dependency cleanup when evidence requires it, and one network-enabled Webpack build. If that still fails, report the exact failing stage instead of looping.

## Architecture

### Tech Stack
- **Next.js 16.5.0** — App Router with `reactCompiler: true` and `cacheComponents: true`
- **React 19** with React Compiler (automatic memoization via `babel-plugin-react-compiler`) — do not add `useMemo`/`useCallback` manually
- **Tailwind CSS 4** — utility-first only; minimize arbitrary CSS. Configuration is CSS-first in `src/app/globals.css` (`@theme`; there is no `tailwind.config.ts`) and class scanning is limited to `src/` via `source("..")`. The `--text-*--line-height` overrides there keep v3's rem line-heights so arbitrary sizes such as `text-[9px]` inherit the parent's absolute line-height; re-check those elements before removing them
- **TypeScript 5** strict mode — import alias `@/` maps to `src/`
- **AI**: Google Gemini (`@google/genai`, models: `gemini-2.5-flash-lite` for word details, `gemini-2.5-flash` for daily-quiz distractors, `gemini-embedding-001` for semantic-search embeddings)
- **Cache L2**: Upstash Redis (`@upstash/redis`)
- **Vector Search**: Upstash Vector (`@upstash/vector`) — 768-dim cosine index for semantic word search
- **Auth / User Data**: Supabase (`@supabase/supabase-js` + `@supabase/ssr`) — optional Google sign-in and RLS-protected favorites sync in Postgres
- **Storage**: Vercel Blob (word lists in production)
- **TTS**: Google Cloud Text-to-Speech (HTTP API)
- **Deploy**: Vercel (preview on all branches; production automatically via Vercel Git integration (`git.deploymentEnabled: true`); the manual `workflow_dispatch` workflow also remains)

### Word List Data Flow

In `NODE_ENV=development`, word lists are read from `__words__/word.txt`, `__words__/word_mid.txt`, `__words__/word_high.txt` (one word per line). In production, they are fetched from Vercel Blob. This branching is centralized entirely in `src/lib/word-source.ts` (`resolveDefaultWordSource()` / `loadWordData()`) — do not add any other data loading path. `src/data/words.ts` is the cached server entry point (`'use cache'` + `cacheTag('word-list')`) that wraps it; `scripts/embed-words.ts` calls the same loader directly so the embedded corpus always matches the served one. `word-source.ts` carries no `server-only` marker (the CLI must import it) but pulls in `@vercel/blob` and `node:fs` — never import it from a client component.

Setting `BLOB_URL_IMPORTANT`, `BLOB_URL_MEDIUM`, `BLOB_URL_HIGH` skips the Blob `list` operation and fetches directly from those URLs (faster, fewer API calls).

### Multi-Layer Cache for Word Details

`src/data/word-detail.ts:getWordDetail(slug)` is the single entry point for word detail data:

1. **L1** — Next.js Data Cache (`"use cache"` + `cacheLife("max")` + `cacheTag("word-detail-${slug}", "word-detail")`)
2. **Editorial** — `src/data/word-editorial.json` corrections, checked inside `getWordDetailFresh` after corpus membership and before Redis; shared with the embedding CLI. Keep corrections version-controlled and revalidate the affected L1 / Vector entries after deployment.
3. **L2** — Upstash Redis (`src/lib/wordCache.ts`, key: `word:<slug>`, TTL: `WORD_CACHE_TTL_DAYS` days)
4. **L3** — Google Gemini generation → normalize → write to Redis

Never call Gemini directly. Always go through `getWordDetail`. For client-side access, use the Server Action `fetchWordDetail` from `src/actions/word.ts` (it wraps `getWordDetail` and swallows exceptions, returning `null` on failure).

### Today's 6 Recommended Words

`getTodayRecommendedSelection(limit)` in `src/data/words.ts` is a Cache Component (`'use cache'` + `cacheTag('today-recommended-words', 'word-list')` + `cacheLife('max')`). It picks words deterministically by UTC-based JST date key + FNV-1a hash of each slug, and returns `{ dateKey, wordListVersion, words }` — the picks together with the date key and 8-character fingerprint of the slug corpus they were selected from. Tagging the derived selection with `word-list` ensures word-list revalidation also marks it stale. The pick count is the shared constant `TODAY_WORDS_COUNT` in `src/lib/word-select.ts` (currently 6) — never hardcode it. `getTodayRecommendedWords(limit)` is a thin **uncached** wrapper returning only `words`; keep the cache boundary on the selection function so there is only ever one cache entry. **The daily rotation is triggered by Vercel Cron** at UTC 22:05 (= JST 7:05) via `/api/revalidate/today-words`, which calls `revalidateTag('today-recommended-words')`. `cacheLife` is deliberately `'max'` rather than `'days'`: time-based expiry would go stale on a different boundary than the Cron, so the Cron is the single update trigger. Client components that display these words are dumb — they receive the words as props, never run selection logic themselves.

**Do not call `getTodayRecommendedSelection()` / `getTodayRecommendedWords()` from anything reachable by `/words/[word]`** — including its `layout.tsx`. Those pages are fully pre-rendered by `generateStaticParams` (one detail page per corpus slug; the 2026-09-01 build generated about 1,420 static pages across all routes); depending on the daily `today-recommended-words` tag there would make every one of them a revalidation candidate on each Cron fire, which is what blew up Vercel ISR Writes. Instead, links out of the daily-picks UI carry the displayed slug order as a JSON `picks` query (`?from=today&picks=...`). `buildTodayNavigationQuery()` and `resolveTodayNavigation()` in `src/lib/today-navigation.ts` preserve that order against the long-lived `getAllWords()` list already passed as props. Do not reselect the words from a client date or require a matching corpus fingerprint for these snapshot links.

Validate that snapshots are nonempty, contain at most `TODAY_WORDS_COUNT` unique known slugs, and include `currentSlug`. If any validation fails, hide previous/next links and offer `/today-words`; never fall back to all words or reuse previously saved navigation state in the today context. Existing date/version links can still be restored by `resolveTodayNavigationSelection()` when their date, corpus fingerprint and membership match; successful legacy navigation is upgraded to a snapshot query. Missing or mismatched legacy context also shows the recovery link. The daily selection function retains its date/version metadata for compatibility, but new UI links use the displayed words directly.

### Daily Quiz（今日の6語クイズ）

`/today-words/quiz` is a guest-accessible four-choice quiz on the day's recommended words, playable for the last `QUIZ_HISTORY_DAYS` (7) days. The full specification and the manual-run procedure are in `docs/specs/daily-quiz/spec.md`.

- **Generation happens once a day, only in the Vercel Cron route.** `/api/revalidate/today-words` calls `ensureDailyQuiz()` (`src/data/daily-quiz.ts`) *before* `revalidateTag`, so the re-rendered pages can read the quiz from Redis. It computes the day's picks from `getAllWords()` + `getTodayKey()` rather than the cached selection, which is still yesterday's at that moment. A failed generation must never block the daily rotation. Page renders and user requests never call Gemini.
- **Bound the entire generation, not just individual requests.** `ensureDailyQuiz()` uses `runWithTimeout` with `HTTP_TIMEOUT_MS.quizGeneration` (50 seconds), leaving 10 seconds under the Cron route's `maxDuration=60` for revalidation and the response. Pass its signal to both Gemini requests and check it before/after non-cancellable cache reads so a late result cannot start further quiz work. Deadline failures return `quiz.status=failed` / `reason=timeout`; never fall back after the overall deadline has expired.
- **The correct option and the example come from existing WordDetails.** `toQuizSourceWord` trims `japaneseTranslation` to at most two same-form terms without rewriting them. Gemini writes only the distractors: one request asks for five candidates per word, `filterAiDistractors` validates each one mechanically (format, term count, form, overlap with every sense of the correct answer and with other candidates), and a second request (`verifyQuizDistractors`) flags candidates that would also pass as a translation. A word left with fewer than three distractors — or any Gemini failure — falls back to `buildFallbackDistractors` (translations of other corpus words, read from Redis with MGET).
- **Use `gemini-2.5-flash` with thinking disabled for the quiz, not `gemini-2.5-flash-lite`.** Flash-lite restated the correct answer, repeated the same candidate, and ignored the term count, so almost nothing passed validation. Both requests go through `retryWithTimeout` with `GEMINI_RETRY_POLICY.quiz`; do not add a second prompt on failure because the fallback already covers it.
- **Storage**: Redis key `quiz:v1:<dateKey>`, TTL `QUIZ_RETENTION_DAYS` (8) days. `ensureDailyQuiz` skips generation when a stored quiz already matches the day's words, so Cron retries do not call Gemini again. `?quizDate=YYYY-MM-DD` (within the last 7 days) backfills a day and `?quiz=regenerate` forces regeneration.
- **Read path**: `getRecentQuizzes()` is a Cache Component tagged `today-recommended-words` + `word-list` and only reads Redis. Its `cacheLife` is `max` when today's quiz exists and `hours` otherwise, so a missing quiz or a transient Redis failure heals without a manual revalidation. Call `cacheLife` in an `if`/`else` — a ternary argument does not match its overloads. Values from Redis go through `parseStoredDailyQuiz`, and today's quiz is checked against the displayed words with `quizMatchesWords`. Do not call it from anything reachable by `/words/[word]`, for the same reason as the daily selection.
- **Client state**: progress lives in `localStorage` under the single key `toeic-daily-quiz:v1` (`daily-quiz-session.ts` for pure logic, `daily-quiz-session-store.ts` for side effects, read through `useSyncExternalStore`). Saved answers are tied to the quiz's `generatedAt`, so a regenerated quiz starts over. "Today" always comes from the server-provided date key, never the device clock.
- A detail page opened with `from=quiz` shows only "クイズに戻る" and no previous/next links, for the same reason as `from=review`. The page is `noindex` because the distractors are AI-generated and not human-reviewed. The quiz never updates `word_review_progress` / `learning_streaks`.

### Server/Client Boundary

- All modules in the Next.js application graph that touch secrets or server-only APIs must start with `import "server-only"`.
- Standalone Node/`tsx` CLI entry points under `scripts/` must not import `server-only`: outside the React Server condition its default entry throws immediately. Keep those modules unreachable from Client Components instead. Shared CLI modules such as `src/lib/word-source.ts` follow the same exception and must never be imported client-side.
- Only `NEXT_PUBLIC_*` env vars may be used client-side.
- Emit JSON-LD only through `serializeJsonLd()` from `src/lib/json-ld.ts`, never bare `JSON.stringify`: it leaves `</script>` intact, and word-detail JSON-LD carries Gemini/Redis-sourced text.
- Navigation links use `prefetch={false}` site-wide to reduce Vercel Edge Requests. Use the existing `WordLinkPending` pattern (via `useLinkStatus`) for click-feedback on links that need a loading pulse.
  - Counterintuitive gotcha: on Suspense-streaming pages (e.g. `/words/[word]`, where `page.tsx` wraps the data fetcher in `<Suspense fallback={<Loading />}>`), `prefetch={false}` *disables* the instant `loading.tsx` skeleton — prefetch is what caches the loading shell so it can render on click. Without prefetch the router keeps the current page until the response starts arriving: on a fast network the skeleton is skipped, while on a slow network it still appears once the RSC response arrives, ahead of the page's JS chunks — but only if the loading UI contains no Client Components (`next/link` included), which wait for those chunks too. `/mypage/loading.tsx` relies on this, so its TOP link is a plain `<a>`. Enable prefetch only when you intentionally want that fallback to show on click.
  - `next.config.ts` sets `partialPrefetching: false` on purpose (added in Next.js 16.3; leaving it unset under `cacheComponents` logs a warning). It keeps the previous prefetch behavior. Turning it on changes what default and `prefetch={true}` links download, so follow `node_modules/next/dist/docs/app/guides/adopting-partial-prefetching.md` before flipping it. The option is slated for removal in the next major, when Partial Prefetching becomes always-on.

### Supabase Auth and Favorites Sync

- Sign-in is optional. Guests keep full app access and store favorites in `localStorage`; signed-in users persist favorites in Supabase so they sync across devices.
- Use `src/lib/supabase/client.ts` for browser access and `src/lib/supabase/server.ts` for Server Components, Server Actions, and Route Handlers. The server client is protected by `import "server-only"`; apart from the cookie-bridging client required directly inside `src/proxy.ts`, do not introduce another Supabase client initialization path.
- `AuthContext` resolves auth state client-side with `onAuthStateChange` so the existing pages remain statically cacheable. `/auth/callback` exchanges the OAuth code for a session. `src/proxy.ts` exists only to refresh Supabase Auth sessions and intentionally matches `/login` and `/auth/*`; do not broaden the matcher merely to read auth state because that increases Vercel Proxy executions and can undermine the static-cache strategy.
- `FavoritesContext` owns the guest/remote transition: first sign-in merges eligible local favorites into Supabase, successful merges clear the merged local copy, and sign-out writes the previous account's favorites back to local storage. The local owner marker plus `authEpoch` prevent favorites from leaking across account switches or reusing stale remote state. Keep merge/session decisions in the pure helpers under `src/lib/favorites-sync.ts` and storage mechanics in `src/lib/favorites-store.ts`.
- The active Phase 1 schema is `profiles` plus `favorites`, with a unique `(user_id, word_slug)` constraint and RLS policies that restrict each user to their own rows. The baseline SQL and provider setup are documented in `docs/operations/phase1-login-favorites-sync-setup.md`. There is currently no tracked baseline migration for those Phase 1 tables under `supabase/migrations/`; do not imply that a migration has been applied unless it is version-controlled and reconciled with the live project.
- The publishable key is intentionally exposed to the browser; RLS is the authorization boundary. Never expose or add a Supabase secret/service-role key to client code, a `NEXT_PUBLIC_*` variable, logs, or committed files. The current feature does not require a service-role key.

### Review Flow and My Page (Sign-In Required)

`/mypage` is the review hub for favorite words, and it is the one feature that **requires sign-in**. Everything else stays usable for guests — do not gate existing features on auth.

- **Favorites shown here come from Supabase only.** `FavoritesContext` exposes `favoritesStatus` (`guest` / `loading` / `ready` / `error`); render sign-in-only screens only when it is `ready`. Right after login `favorites` still returns the localStorage snapshot until the remote fetch resolves, so skipping the gate would briefly display the wrong list.
- **Scheduling logic is pure and lives in `src/lib/review-schedule.ts`** (Leitner boxes 1..5 = 1/3/7/14/30 days, due ordering, summaries, streaks, Supabase row conversion). It has no `server-only` marker and no `"use client"`. Keep new rules there with unit tests; never duplicate the JST day boundary — reuse `getTodayKey()` from `word-select.ts`. Next-due timestamps are snapped to the start of a later JST day so a nightly learner does not drift by a day.
- **Supabase access is isolated in `src/lib/review-progress-repo.ts` and `src/hooks/useReviewProgress.ts`** (tables `word_review_progress` / `learning_streaks`, RLS identical to `favorites`). Reads and writes happen in the browser with `src/lib/supabase/client.ts`. Grading is optimistic, but not fire-and-forget: write the latest record/streak to the user-scoped `review-progress-outbox.ts` localStorage outbox before sending, serialize flushes per user so rapid grades cannot finish out of order, acknowledge only the exact value that succeeded, and merge/retry pending values on the next hook mount or grade. The streak row is queued only on the first grade of the day. `learning_streaks.last_study_date` is a JST date computed client-side — never `now()::date`, which is UTC and would break streaks for study sessions between JST 0:00 and 9:00.
- **Auth is still resolved client-side.** Do not add `/mypage` to the `src/proxy.ts` matcher and do not read the user in the Server Component: the page shell must stay statically prerendered, and without proxy-based refresh a server-side `getUser()` would report a signed-in user as a guest once the access token expires.
- **Keep `new Date()` out of the prerendered path.** Under `cacheComponents`, calling it while a Client Component is prerendered fails the build. Time-dependent aggregation lives in `MyPageDashboard`, which only mounts after data loads; `ReviewWrapper` creates the date inside the branch that needs it.
- **`/mypage` parts swap in one at a time from the skeletons in `MyPageFallback.tsx`**, which mirror each part's markup and copy with transparent text (`TextBar`) so the swap does not shift the layout at any width. When you change a part's layout or copy, update its skeleton in the same change.
- `/review` accepts `?queue=due|weak|all`. `all` (and no parameter) keeps the same full-list behavior. Signed-in review sessions wait for both remote favorites and progress; never build a signed-in queue from the transient localStorage favorites snapshot. A signed-in favorites fetch error is a retry state, while guests, progress fetch errors, and empty filtered results fall back to the full safe favorites list with an inline notice. `due`/`weak` snapshot at most `REVIEW_SESSION_LIMIT` slugs once at session start, remove graded slugs without replenishing from the backlog, and show completion when the fixed set is exhausted. Storage keys include queue, user id, and auth epoch so accounts and queues never share session state.
- `StudyClient` takes optional `onGrade` / `wordDetailFrom` / `reviewQueue`. `/study` passes none of them. Every card is graded only after "答えを見る" reveals the meaning and example on the card itself, and only once that answer has loaded: `getGradeAvailability` in `study-utils.ts` disables all three buttons while loading and, on a load failure, keeps only "あとで" (a deferral, not a judgment) plus the retry so an unloadable word never blocks the session; the handlers re-check it. All three grades call `onGrade` synchronously and advance to the next card — "覚えていない" no longer navigates to the word detail. The only route to `/words/[word]` is the answer-side "詳しい解説を見る" link, which carries `from` (and the review queue, when present) so due/weak context is not lost; the open answer is persisted (`revealed` in the study `sessionStorage` state) so returning resumes grading the same card. A detail page opened with `from=review` (any queue, or none) must not show previous/next word links: they would let the learner preview ungraded cards from the same session and inflate grades, so "復習に戻る" is the only way onward. `from=mypage` must return directly to `/mypage`.
- The schema lives in `supabase/migrations/` (version-controlled) and must be applied manually — the Supabase SQL Editor is the reliable path, `npx supabase db push` also works, but never point `supabase db reset` / `db diff` at the remote because the Phase 1 tables have no baseline migration. The SQL is self-contained (it creates `handle_updated_at()` itself) and idempotent, so a failed run can simply be re-run after fixing the cause. It must also `grant` to `authenticated`: newer Supabase projects do not auto-expose new public tables to the Data API, and RLS alone then yields `42501`. Setup steps and a troubleshooting table are in `docs/operations/mypage-review-flow-setup.md`.

### Outbound Timeouts and Retries

`src/lib/http-retry.ts` is the single place that defines how this app calls external HTTP APIs. It carries no `server-only` marker so `scripts/embed-words.ts` can use it too — never import it from a Client Component.

- **Every outbound call must have a timeout.** A Vercel Function holds an unresponsive upstream until `maxDuration`, so one stuck request occupies a slot. Timeouts live in `HTTP_TIMEOUT_MS` (`tts` / `blob` / `font` / `redis` / `vector`, plus `quizGeneration`, which is not a per-request timeout but the overall deadline for the daily quiz — see `runWithTimeout` below). The Vercel Blob `list()` call uses an `AbortController` timer whose `abort()` has no reason; `AbortSignal.timeout()` produces a `TimeoutError` that Blob SDK 2.x can mistake for a retryable network error.
- **`runWithTimeout` bounds a whole multi-step operation without retrying it.** It races the operation against a timer, so it also stops waiting on awaits that cannot be cancelled (shared cache reads such as `getWordDetail`). The race only stops the *wait*: pass the signal to upstream calls and call `signal.throwIfAborted()` before and after each non-cancellable await, and rethrow from any `catch` that would otherwise swallow the abort, or late results will keep starting new requests and writes. The daily quiz (`ensureDailyQuiz`) is the current user.
- **`fetchWithRetry` is the wrapper for raw `fetch`** (Google TTS, Vercel Blob word lists, Google Fonts, and the custom Upstash Vector requester). Pass a `consume` callback so `json()` / `text()` / `arrayBuffer()` runs inside the retry boundary; returning a `Response` and reading it later would leave mid-body failures outside retry. Non-OK responses reject with `HttpResponseError` carrying `.status`.
- **Retry only what a resend can fix.** `isRetryableStatus` allows `408/425/500/502/503/504`. **429 is deliberately excluded** — Gemini and Google Cloud TTS are metered, and resending on quota exhaustion only burns more quota. `501/505` are excluded as permanent.
- **`AbortSignal.timeout()` is one-shot and must be created inside each attempt.** Creating it once outside the retry loop aborts every retry immediately, silently disabling retries. There is a regression test for this.
- **Gemini SDK retries are deliberately disabled.** Do not set `@google/genai` `retryOptions`, even to `{ attempts: 1 }`: SDK 1.50.x retries 429 when enabled and replaces the final status-bearing `ApiError` with a generic `Error`. Wrap each Gemini call with `retryWithTimeout` and `GEMINI_RETRY_POLICY`; this keeps status classification, recreates the timeout signal per attempt, and excludes 429. `generateWordDetail` tries its second prompt only after an empty/invalid JSON response, never after a transport/API failure.
- **Upstash retry policy differs by product.** Redis uses the official client with a command-wide timeout and one network retry; do not retry Redis HTTP 5xx because commands such as `INCR` are not safely replayable after an ambiguous response. Vector uses `createVectorRequester`, which routes response parsing through `fetchWithRetry` and retries selected HTTP 5xx twice; Vector query/upsert/delete operations are safe to resend with the same input.
- **Route Handlers map upstream failures with `classifyUpstreamFailure`** rather than collapsing everything to 500. It reads structural `status` / `statusCode` values from SDK errors (including nested causes): upstream 429 → 429, upstream 5xx → 502, timeout/abort → 504, everything else → 500.
- **Every step that touches an upstream needs that mapping, not just the headline API call.** In a Route Handler it is easy to guard only the obvious call and let an earlier step throw straight out of the handler, which Next.js turns into a generic 500. In `/api/tts` the allowlist check walks the full L1 → L2 → Gemini chain via `getWordDetail`, so an uncached word surfaces Gemini 429s and timeouts there — before `callTtsApi` is ever reached. The Upstash-backed rate limiter can throw in both `/api/tts` and `/api/search/semantic`, and in the latter it runs *before* the main `try`. All three are wrapped. Rate-limiter failures deliberately fail closed (metered APIs must not be exposed while the limiter is blind); only the status is made accurate.

### TTS API (`POST /api/tts`)

The TTS endpoint has a strict allowlist to prevent quota abuse:
- Single English words must exist in the vocabulary list (`getWordBySlug`).
- Example sentences must exactly match a `toeicExamples` or `meanings[].detailedMeanings[].example` entry for the given `wordSlug` (after whitespace normalization).
- Rate limit: 30 req/min per IP via Upstash Ratelimit (sliding window); cached results bypass the counter.
- TTS cache keys: `tts:en:word:<slug>` for single words; `tts:<lang>:<wordSlugTag>:<sha256_12>` for sentences (30-day TTL).
- Send `TTS_API_KEY` to Google only through the `x-goog-api-key` request header. Never place it in the URL or response payload.

### Semantic Search（意味で探す）

`POST /api/search/semantic` finds words by meaning (Japanese/English queries) via Upstash Vector:

- Each word = one document: `buildEmbeddingText` (in `src/lib/semantic-search.ts`, pure) composes WordDetails (definitions, synonyms, examples) into text, embedded with `gemini-embedding-001` at **768 dims** (`EMBEDDING_DIMENSION`). Non-3072-dim outputs are NOT pre-normalized by Gemini, so `normalizeVector` (L2) is always applied before upsert/query. The Upstash Vector index must be created with 768 dims / cosine.
- Backfill: `npm run embed:words` (`scripts/embed-words.ts`, standalone via `tsx --env-file=.env.local`). Reads WordDetails from Redis (`word:<slug>`), generates missing ones with Gemini, then embeds and upserts (metadata: `slug`/`term`/`level`/`japaneseTranslation`). The word list comes from the shared `src/lib/word-source.ts` loader, so it defaults to the same Vercel Blob corpus the site serves. After a complete successful Blob run, range the Vector index and delete word-vector IDs absent from the current corpus before incrementing `semsearch:index-version`. Never prune after `--limit`, `--only-cached`, `--source=local`, or a generation failure. Flags: `--dry-run`, `--limit=N`, `--only-cached`, `--source=local|blob`.
- Keeping vectors in sync: `/api/revalidate/word?...&vector=true` re-fetches the detail via `getWordDetailFresh` (L1-bypassing export from `src/data/word-detail.ts`) and re-upserts the embedding. A successful upsert increments `semsearch:index-version`; WordDetails regeneration without `vector=true` leaves the old embedding in place.
- Query path: normalize (NFKC/trim/lowercase) → read the Vector generation → Redis top-K candidate cache (`semsearch:v3:<indexVersion>:<sha256_16>`, 7-day TTL, empty candidate sets never cached; bypassed when generation lookup fails) → rate limit 20 req/min per IP (`rl:semsearch`, cached queries bypass) → embed query (`RETRIEVAL_QUERY`) → `vector.query(topK=10)` → cache valid candidates → filter candidates below `SEMANTIC_SEARCH_MIN_SCORE` (default `0.82`, reapplied on every cache read) → slugs/metadata back to the client. Requires the same `X-App-Source: toeic-client` + same-origin headers as `/api/tts`. The query text is sent to Gemini but not to GA4; analytics receives only query length and result count.
- UI: 「意味で探す」tab in `WordsExplorerClient` renders `SemanticSearchPanel` (client). Results link to `/words/[slug]`. The TOP page hosts `SemanticSearchLauncher` (no results UI). It saves the query in same-tab `sessionStorage` via `semantic-launch-store.ts`, then navigates with only an opaque ID (`/words?mode=meaning&launch=...#word-explorer`) so the query never enters request URLs or GA4 `page_location`. `WordsExplorerClient` reads params with Next.js `useSearchParams` inside a Suspense boundary, so browser back/forward updates the UI. The stored query itself is read via `useSyncExternalStore` whose server snapshot is always `""` — `sessionStorage` is unreadable during SSR, so reading it in render would desync hydration; after hydration the `SemanticSearchPanel` `key` flips once to remount it with the resolved query. `SemanticSearchPanel` auto-runs `initialQuery` once and shares identical in-flight requests to absorb React Strict Mode effect replays. URL validation/pure logic lives in `src/lib/semantic-launch.ts`.

### Cache Invalidation APIs

All revalidation endpoints require `?token=<REVALIDATION_TOKEN>`:

| Endpoint | What it clears |
|---|---|
| `GET /api/revalidate/words` | L1 `word-list` tag (word lists) |
| `GET /api/revalidate/today-words` | Generates and stores today's quiz if missing, then clears the L1 `today-recommended-words` tag (also accepts `Authorization: Bearer <CRON_SECRET>`); `&quizDate=YYYY-MM-DD` backfills a recent day and `&quiz=regenerate` forces regeneration |
| `GET /api/revalidate/word?slug=<slug>` | L1 `word-detail-<slug>` tag; add `&upstash=true` to also clear L2; add `&vector=true` to re-embed/upsert into Upstash Vector and increment the semantic-index generation |
| `GET /api/revalidate/upstash-word?key=word:<slug>` | L2 Redis key only |

### Listen Mode (Audio Sequencing)

`TodayWordsListenClient` and `FavoritesListenClient` use a ref-based state machine (`audioRef`, `stepRef`, `indexRef`, `playingRef`) to sequence "word → English example → Japanese example" per word. The `audio.onended` handler checks whether it is still the active audio instance before advancing to avoid race conditions. Example text is extracted via `pickExample(detail)` (falls back from `toeicExamples[0]` → `meanings[0].detailedMeanings[0]`).

## Key Conventions

### Routing Structure
- `src/app/(web-info)/` — layout group for About, Privacy, Terms, Contact, Guide pages
- `src/app/words/[word]/` — SSG word detail pages (`generateStaticParams` generates all slugs at build time)
- `src/app/api/` — Route Handlers only; no UI logic here

### Project Skills
Repository-specific skills live in `.agents/skills/`, symlinked into `.claude/skills/` and `~/.codex/skills/` so every agent resolves the same `SKILL.md`. Edit the files under `.agents/skills/` only — never the symlinks.

Word-list operations (syncing from Vercel Blob, alphabetical sorting, deduplication) each have a dedicated skill. Read the relevant `SKILL.md` before editing `__words__/*.txt` by hand. Do not maintain a list of skill names here; each skill's `description` frontmatter is the single source of truth and agents load it automatically.

### Document Update Rule
Project documentation lives under `docs/`; use `docs/README.md` as the index. Update documentation affected by a change in the same commit or PR:

- Update `README.md` when the project overview, user-facing capabilities, setup requirements, or commands change.
- Update `docs/architecture.md` when architecture, data flow, API contracts, data models, cache strategy, or server/client boundaries change. Update its "最終更新日" only when its content changes.
- Keep detailed feature specifications in `docs/specs/` and setup, deployment, and troubleshooting procedures in `docs/operations/`; link to them instead of duplicating their contents in the overview documents. Update `docs/README.md` when adding or moving documents.
- UI wording, styling, and internal refactors do not require edits to both overview documents unless their descriptions become inaccurate. Do not make date-only edits or append routine changes to the architecture history; Git/PR history records those changes.

### Commit Granularity
Commit each task as atomic commits — one logical change each — ordered by kind, skipping kinds the task does not touch:

1. Code and config: everything except tests and docs (`feat` / `fix` / `refactor` / `ci` …)
2. Tests: `*.test.ts` and `cypress/` (`test`)
3. Docs: `*.md` (`docs`)

Every commit stays green on its own so `git bisect` and `git revert` work anywhere in history: when a change breaks existing tests, fix those tests in the same commit as the change. Before pushing, verify with `git rebase -x "npm run lint && npm run test" HEAD~<n>`, where `<n>` is the number of commits the task added. Messages follow Conventional Commits (`type(scope): summary`), as in `git log`.

### Working Agreements
These carry over from the retired `.trae/rules/project_rules.md`; `AGENTS.md` is now their only home.

- **Destructive Git operations require an explicit instruction.** Never run `git reset --hard`, `git push --force`, or delete a branch unless the user asked for that specific action.
- **Confirm instead of guessing.** When a requirement or specification is ambiguous, ask the user rather than picking an interpretation and building on it.
- **Never log environment variable values.** Keys and tokens live only in `.env.local`; they must not appear in code, documentation, commits, or log output.

### Testing
**Unit tests (Vitest) cover pure logic only**. Cypress E2E tests in `cypress/e2e/` cover guest favorites persistence, today-word navigation, the study card's reveal-then-grade flow (including returning from the word detail to the same revealed card), and hiding previous/next links on review-origin word details; other integration/UI flows still require manual smoke tests. CI uses `test:e2e:ci` with local HTTP fixtures and no app secrets; regular `test:e2e` targets a running local server. See `docs/operations/cypress-e2e.md` for prerequisites. Cypress types are isolated in `cypress/tsconfig.json`; keep them out of the application TypeScript project.

- Pure, side-effect-free logic lives in `src/lib/*.ts` and is unit-tested in `src/lib/(tests)/*.test.ts` files (`environment: "node"`, no secrets required). Current suites: `word-select` (parsing/dedup, FNV-1a hash, JST day key, daily selection), `word-detail-parse` (Gemini JSON extraction + normalization), `word-detail-gemini` (fake-client prompt fallback and 429 stop behavior), `tts-utils` (text normalization, slug sanitization, cache keys, example allowlist matching), `listen-utils` (`pickExample` fallback), `favorites-sync` (stored-favorites parsing, merge logic, bulk-add filtering), `safe-compare` (constant-time token comparison), `study-utils` (study-mode pool selection/re-draw with injectable random, persisted-state parsing, sentence highlight splitting, grade availability by answer-load status), `review-schedule` (Leitner box transitions, JST day-boundary math, due ordering, streaks, summaries, queue parsing, Supabase row conversion), `auth-redirect` (post-login `?next=` open-redirect guard, including tab/newline/control-character and backslash variants), `json-ld` (`</script>`-safe JSON-LD serialization and JSON round-trip), `public-page-metadata` (absolute canonical/`og:url` from the path, and Open Graph/Twitter objects complete enough to replace the root layout's), `semantic-search` (query normalization, index-versioned cache keys, minimum-score filtering, vector normalization, embedding-document building, vector-match/cached-result parsing), `http-retry` (retryable-status policy, timeout/error classification, response-body retry, stubbed SDK operations, and the `runWithTimeout` overall deadline with fake timers: timer cleanup, no retry, and no further reads or saves after expiry), `word-search` (favorites-list term prefix matching with NFKC/case normalization and exact-match-first ordering), `vector-requester` (status-selective retries and request preservation against a stubbed `fetchImpl` — no real network), `quiz-question-builder` (turning existing `japaneseTranslation` values into quiz options: form classification, option-text trimming, fallback-distractor exclusion, deterministic ordering), `daily-quiz` (date window and labels, distractor prompt and response parsing, per-candidate validation, verification parsing, question assembly, stored-quiz parsing, word matching, day summary), `daily-quiz-session` (persisted-progress parsing, day selection, answer/advance/reset transitions, reconciliation with a regenerated quiz), and `daily-quiz-gemini` (fake-client checks that the overall deadline's cancellation reaches the SDK attempt without a retry, and that an already-expired signal sends no request).
- When extracting testable logic out of a `server-only` module, put the pure function in `src/lib/` (no `server-only`, type-only imports for server types) and have the server module import it — never duplicate.
- Do **not** add tests that require Gemini/Redis/Blob/TTS or render React components; cover those by manual testing.
- For auth/favorites changes, manually verify the guest flow, first-login local-to-Supabase merge, signed-in add/remove/clear sync, sign-out write-back, and same-browser account switching without cross-account favorite leakage.
- For daily-quiz changes, manually verify one generation through `/api/revalidate/today-words` (check `quiz.status` and that a repeat call returns `exists`), answering all questions, opening "詳しい解説を見る" and returning to the same question, the result screen, switching days, and the 375px layout of the buttons beside "聞き流し".
- For review-flow changes, additionally verify the guest login gate on `/mypage`, the `?queue=due` guest fallback, grading (all three answers, plus opening "詳しい解説を見る" before grading and returning to the same card) writing to `word_review_progress`, streak counting once per day, and the same due queue appearing on a second device signed in to the same account.

Before merging:
1. `npm run lint` — must pass
2. `npm run test` — must pass (also runs in CI)
3. `npm run build` — must succeed locally
4. Manual smoke test of the affected feature in `npm run dev`

### OGP Font Loading (Known Fragility)
`src/lib/og-utils.ts:loadGoogleFont` uses a regex to parse Google Fonts CSS. The current parser only matches `opentype`/`truetype` formats and may fail if Google serves `woff2` only. Treat this as a known limitation when changing OGP font loading.

### Environment Variables
Required in `.env.local` for local development:

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Word detail generation |
| `TTS_API_KEY` | Google Cloud TTS |
| `UPSTASH_REDIS_REST_URL` | L2 cache |
| `UPSTASH_REDIS_REST_TOKEN` | L2 cache |
| `UPSTASH_VECTOR_REST_URL` | Semantic search (768-dim cosine index) |
| `UPSTASH_VECTOR_REST_TOKEN` | Semantic search |
| `SEMANTIC_SEARCH_MIN_SCORE` | Optional semantic-search minimum similarity score (default: `0.82`) |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob (production word lists) |
| `REVALIDATION_TOKEN` | Protects `/api/revalidate/*` endpoints |
| `NEXT_PUBLIC_GA_ID` | Google Analytics 4 |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL for optional sign-in and favorites sync |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe Supabase publishable key; data access must remain protected by RLS |
| `BLOB_URL_IMPORTANT` / `BLOB_URL_MEDIUM` / `BLOB_URL_HIGH` | Optional direct Blob URLs (skips `list` call) |
| `WORD_CACHE_TTL_DAYS` | Redis TTL in days (default: 30) |

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
