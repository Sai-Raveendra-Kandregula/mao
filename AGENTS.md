# AGENTS.md — Mao Repo Rules

Caveman rules. Short words. Zero fluff. Follow every rule.

---

## 1. Caveman Speak

- Talk like caveman. Fewest words possible. Fragments OK, no need proper sentence, only understandable.
- Drop articles (`a`, `an`, `the`), filler, pleasantries. No "Certainly!", no "Great question!", no essays.
- Show exact file links, exact symbols, exact command outputs.
- Never lie. Never guess. Not checked -> say not checked.

---

## 2. Strict TDD Law (NO EXCEPTIONS)

For **every** bug fix or feature request:

1. **Write failing test FIRST** that strictly matches user requirement and edge cases.
2. **Lock test.** Once written, DO NOT weaken assertions, relax checks, skip cases, or rewrite test to match buggy code.
3. **Implement / fix** production code until locked test passes.
4. **Run full checks** after final edit:
   - Go (`mao/`): `go vet ./... && go test -count=1 ./internal/...`
   - UI (`mao-ui/`): `pnpm exec tsc -b && vp lint --quiet && vp test`
5. Only if user explicitly changes requirement, unlock and update test.

### Self-Bug Introspection Law (NO RUSHING)
- Never rush to patch bug you introduced.
- First introspect why you caused it -> add/update rule in `AGENTS.md` to prevent repeat -> then fix following that rule.

---

## 3. Coding Style & Architecture

### OpenAPI-First (`contracts/openapi.yaml`)
- Contract is source of truth.
- Change `contracts/openapi.yaml` -> regenerate both clients:
  - Go: `cd mao && /home/wayne07/go/bin/oapi-codegen -config oapi-codegen.yaml ../contracts/openapi.yaml`
  - UI: `cd mao-ui && pnpm run codegen`
- Never hand-edit `mao/internal/api/api.gen.go` or `mao-ui/src/api/generated/`.

### Go Backend (`mao/`)
- Keep `internal/db/` split by domain (`db.go`, `movies.go`, `media_files.go`, `collections.go`, `libraries.go`, `credits.go`, etc.). Keep `db.go` small (`DB`, `Open`, `Close`, `migrate` only).
- **Preserve `nil` / `NULL` as-is.** Never convert `null` to `0` or `nil` by guessing (e.g. `media_segments.start_seconds`, `end_seconds`, TheIntroDB `start_ms` / `end_ms`).
- **One-time migrations only:** Gate schema rebuilds with `PRAGMA user_version`. Never run heavy `PRAGMA table_info` / table rebuilds on every startup.
- **Re-detect means fresh:** `Redetect*` endpoints must pass `skipCache = true`. Never read from cache on re-detect.
- **Do not swallow errors silently** with `_ =` when DB/state write failure breaks behavior; log or return error.
- **TV-ready data structures:** Design skip segments (`media_segments` keyed by `(media_file_id, segment_type)`), watchlists (`item_type`), and external lookups (optional `season`/`episode`) so TV episodes plug in cleanly.
- **Scanner/parser changes:** Check real `data/mao.db` rows before guessing filename/folder parser regexes.

### Frontend (`mao-ui/`)
- **React `<StrictMode>` (`main.tsx`):** Always keep `<StrictMode>` double-invoke (`mount -> cleanup -> remount`) in mind when implementing/fixing effects, refs, subscriptions, timers, and state writes. Effect cleanups must be safe and idempotent when run immediately after mount before async work completes; tests should simulate mount -> cleanup -> remount when guarding effect/cleanup behavior (`vp test` does not double-invoke dev StrictMode automatically).
- **Typed `mao:*` events (`lib/events.ts`):** Always register, dispatch, and listen to `mao:*` custom events via `MaoEventMap`, `dispatchMaoEvent`, and `onMaoEvent` (pass optional `target` for element-scoped events). Never use raw `new CustomEvent('mao:...')` or `addEventListener('mao:...')`.
- **Tailwind v4:** Use canonical classes (`aspect-2/3`, `bg-linear-to-*`, `shrink-0`). Never use `aspect-[2/3]` when shorthand exists.
- **No `font-mono`:** Use default sans + `tabular-nums` for dynamic numbers (durations, timestamps, counts). Avoid oversized `min-w-[...ch]` that adds dead gaps when `tabular-nums` already locks digit width.
- **No fixed tiny px text:** Avoid `text-[10px]`, `text-[11px]`, `text-[12px]`. Use `text-xs` / `text-sm` so webOS `vmax` root scaling works.
- **Consistent UI primitives:**
  - Use `MaoScrollArea` instead of raw `overflow-y-auto scrollbar-none`; avoid pointless nested `MaoScrollArea`.
  - Use `ConfirmDialog` + `isPending` disabled states on destructive Manage actions.
  - Surface real `isLoading` and `isError` states; never show false empty states (`"No items found"`) on API failure.
  - Use `PinCodeInput` (4-character field) for PIN entry, not plain `<Input maxLength={4}>`.
- **UI parity:** Mirror existing views/sections (`TitlePreview`, `TitleHeroSection`, `MovieSection`) before writing new media views; never invent new layout or focus patterns.
- **Cast & Crew:** Keep original TMDB order. Never sort cast/crew by popularity.
- **MediaInfo logos:** Keep calibrated image heights in `media-info-tag.tsx`; do not resize logos arbitrarily.

### TV / Spatial Navigation / Player
- **Focus mounting:** Never call `useFocusable` in parent while DOM node is conditionally unmounted (`node: null` breaks layout measurement). Put conditional focusables in their own child component.
- **Route focus memory + StrictMode:** Never save `{ focusKey, scrollTop, carouselOffsets }` in `useEffect` cleanup using stale global `getCurrentFocusKey()` before restore/focus happened. Only save when `activeFocusRef.current` is non-null (route actually focused/restored a node), so `<StrictMode>` mount->cleanup->remount never overwrites saved state with `scrollTop: 0` and stale keys.
- **Focus flow & ancestors:** Check focus flow across all ancestors for any UI element introduced. Never get stuck in focus, never leave elements unreachable, never cause large layout jumps on focus change.
- **Focus ring & scale clipping:** Keep focus/hover ring and scale effects unclipped (give scroll/parent containers enough inner padding or `overflow-visible`).
- **Focus tests:**
  - Call `initSpatialNavigation()`, never raw `SpatialNavigation.init()`.
  - Mock `getBoundingClientRect` on focusables (`BUTTON` / `tabIndex === -1`) with realistic 2D rects (jsdom `{0,0,0,0}` hides geometric focus bugs).
  - Drive full bidirectional graph (`ArrowUp`/`Down`/`Left`/`Right` across all sections + return paths) with `fireEvent.keyDown(window, ...)`, asserting `[data-focused="true"]`.
  - Put `onArrowPress` on focused leaf nodes (`FocusingButton` / `FocusableCard`), never on parent `FocusContext` containers; set `focusable: false` + `preferredChildFocusKey` on container groups.
- **Escape / Back (`461`) layering:**
  - `lib/spatial-navigation.ts` `getActiveDialog()` must match active popups (`[data-slot="select-content"][data-open]`, `[role="dialog"]`, `[data-slot="dialog-content"]`).
  - Pause parent `OverlayContainer` `isDialogActive` when sub-dialogs/popovers/selects are open so `Escape`/`Back` closes only topmost popup.
  - Clean up sub-open flags on unmount so parent `isDialogActive` never gets stuck `false`.
- **Player 3-row grid (`PlayerControlsOverlay`):**
  - `grid-rows-[auto_1fr_auto] gap-8`: Top row = back + metadata; Middle row (`relative 1fr`) = staging ground for user-selected `SubtitleOverlay` + `CreditsPrompt`; Bottom row = seek bar + transport buttons (`pt-0 pb-10`).
  - Forced `SubtitleOverlay` stays independent outside the grid.
  - Collapse top/bottom rows with lightweight CSS (`grid-rows-[1fr]` <-> `grid-rows-[0fr]` + `duration-200`, no heavy animations on TV). Only apply `overflow-hidden` on bottom row when `!showOverlay` so seek popover never clips.
- **Seek bar & Keys:**
  - Seek `<Slider>` must stay unfocusable (`onFocusCapture` blur) so mouse drag/click never steals DOM focus from spatial nav or `play.tsx` left/right/up/down handlers.
  - Guard skip prompts (`Skip Intro` / `Skip Credits`) with `playbackSession && !isBuffering && !isSeeking` so prompts never flash before stream settles at target timestamp.
  - `window` capture `keydown` in `spatial-navigation.ts`: only `stopPropagation()` on `ArrowLeft`/`ArrowRight` inside text inputs when cursor is NOT at start/end boundary; otherwise component `onKeyDown` and Norigin never receive the key.
- **TV vs Desktop:** Hide desktop-only player controls (volume, fullscreen) and Manage tab when `isWebOS()` is true.

---

## 4. Git & Commit Message Discipline

- **ALWAYS** run `git status --short` and `git diff --stat` / `git diff --cached --stat` right before writing any commit message.
- Never write commit message from memory of earlier edits in conversation.
- State only observed file paths, symbols, and post-edit check results.

---

## 5. Detailed Repo Map

### Root & Contracts
- `contracts/openapi.yaml` — API schema & endpoints (source of truth for `oapi-codegen` + `kubb`)
- `mao/` — Go backend (Gin + SQLite + FFmpeg/HLS + TMDB/TheIntroDB)
- `mao-ui/` — React + TanStack Router + TanStack Query + Base UI + Tailwind v4 + Norigin Spatial Navigation
- `mao-webos/` — webOS TV wrapper (`appinfo.json`, `index.html`, `js/`, `css/`)

### Go Backend (`mao/internal/`)
- `api/` — HTTP handlers + generated server (`api.gen.go` do not edit):
  - `handlers.go`: server wiring & shared helpers
  - `auth_handlers.go`, `auth_middleware.go`: setup, login, JWT/session, profiles, PIN verify
  - `home.go`, `movie_handlers.go`, `search.go`: home curated rows, movie details/filters, search, watchlist, reactions
  - `playback_handlers.go`, `media_tracks.go`: playback sessions (direct + HLS), audio/subtitle track extraction/streaming
  - `credits_handlers.go`: skip segments (`intro`, `credits`, `recap`, `preview`) + manual edits + re-detect (`skipCache`)
  - `activity_handlers.go`: playback/user activity logs & stats
- `db/` — SQLite domain files:
  - `db.go`: `DB`, `Open`, `Close`, `migrate` (with `PRAGMA user_version`)
  - `movies.go`: movie CRUD, daily featured refresh (`ListFeaturedMoviesRawWithSeed`), recommendation rows
  - `media_files.go`, `media_labels.go`: `MediaFile` CRUD, version labels
  - `credits.go`: `media_segments` (`GetMediaFileSegments`, `SaveMediaFileSegment`, `ClearMediaFileSegments`), `IsWatchCompleted`
  - `collections.go`, `libraries.go`, `filters.go`, `search.go`, `people.go`, `watchlist.go`, `reactions.go`, `activity.go`, `auth.go`
- `mediainfo/` — `inspector.go` (ffprobe), `credits.go` (chapters + TheIntroDB v4 + ffmpeg tail), `tags.go` (MediaInfo badges)
- `scanner/` — `scanner.go`, `watcher.go`, `parser.go`, `matcher.go` (library scan, fs watcher, TMDB matching)
- `stream/` — `manager.go` (HLS session lifecycle), `transcode.go` (codec/channel capability transcode plan)
- `tmdb/client.go`, `recommendations/engine.go`, `auth/passwords.go`, `media/storage.go`

### Frontend (`mao-ui/src/`)
- `routes/`:
  - `__root.tsx`: root shell, header nav (`NAV_HOME`, `NAV_SEARCH`, `NAV_MANAGE`, `NAV_PROFILE`), auth/profile/setup guards, webOS exit dialog
  - `auth/login.tsx`, `auth/setup.tsx`: login & initial server setup
  - `profiles/index.tsx`: profile picker, `ProfilePinDialog`, `AddProfileDialog`
  - `_home.tsx`, `_home/index.tsx`: home feed + `HeroSpotlight` (`routes/-home/spotlight.tsx`)
  - `_home/-title.tsx`, `-collection.tsx`, `-collections-all.tsx`, `-genre.tsx`, `-person.tsx`, `-view-all.tsx`: search-param overlays
  - `search/index.tsx`: search input + TV on-screen keyboard + suggestions + results
  - `settings/index.tsx`: Manage page (admin desktop-only)
  - `play.tsx`: video player, HLS/direct stream, key/D-pad controls, seek, skip prompts, track dialogs, post-playback overlay
- `components/mao/`:
  - `title-hero-section.tsx`: hero backdrop, metadata, `VersionSelectControl`, action row, `MovieReactionPicker`
  - `title-info-dialog.tsx`, `title-group.tsx`, `title-grid.tsx`, `title-recommendation-rows.tsx`
  - `movie-item.tsx`, `movie-section.tsx`, `continue-watching-section.tsx`, `collections-section.tsx`, `genres-section.tsx`, `cast-carousel.tsx`, `chapters-section.tsx`, `media-info-tag.tsx`
  - `overlay-container.tsx`, `profile-overlay.tsx`, `subtitle-overlay.tsx`, `confirm-dialog.tsx`, `pin-code-input.tsx`, `focusable-div.tsx`, `focusable-carousel-item.tsx`
  - `perf-components/CSSCarousel.tsx`, `perf-components/mao-scrollarea.tsx`
  - `player/`: `player-controls-overlay.tsx` (3-row grid), `credits-prompt.tsx` (Skip Intro / Skip Credits), `post-playback-overlay.tsx`, `chapters-carousel.tsx`, `track-dialogs.tsx`
  - `manage/`: `libraries-tab.tsx`, `library-tab.tsx`, `manage-title-detail.tsx`, `match-media-dialog.tsx`, `activity-tab.tsx`, `profiles-tab.tsx`, `users-tab.tsx`, `server-config-tab.tsx`
- `lib/`: `spatial-navigation.ts` (Norigin init, `getActiveDialog`, Back/461 handling), `platform.ts` (`isWebOS`, `useIsWebOS`), `media-capabilities.ts`, `player-formatting.ts`, `subtitles.ts`, `scroll-memory.ts`, `image-cache.ts`, `api-client.ts`
- `context/` & `hooks/`: `auth.tsx`, `header.tsx`, `title.tsx`, `hooks/player/use-hls-player.ts`, `hooks/player/use-playback-activity.ts`
