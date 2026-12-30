# AGENTS.md

This file provides shared guidance for AI coding agents working in this repository. It is the only instructions file: there is deliberately no `CLAUDE.md`, because Claude Code (v2.1.277+) reads `AGENTS.md` when none exists.

## Commands

Prerequisites: Node.js v22.13 or later, npm v10, Angular CLI v21. A CouchDB instance must be running (the README describes a Docker Compose setup that exposes CouchDB on port 2200 and `chatapi`/`gateway` on port 5000).

### Angular app (root)

- `npm install` — install dependencies.
- `npm run install-hooks` — points `core.hooksPath` at `git-hooks/`, so hook changes apply on checkout without reinstalling. The `pre-push` hook runs `npm run lint` in both the root and `gateway/`.
- `npm start` / `ng serve` — dev server on port 3000 (host `0.0.0.0`). If 3000 is taken, use `ng serve --port 3001`.
- `npm run dev` — runs `scripts/dev-env.sh` (which templates `src/environments/environment.dev.ts` from `environment.template` using `CHAT_PORT`, `COUCH_PORT`, `PARENT_PROTOCOL` from an optional `.env`) then `ng serve --configuration dev`. Use this when chatapi or CouchDB are on non-default ports.
- `npm run build` — production build via `ng-high-memory` (`--max_old_space_size=4096`); large builds OOM without it.
- `npm run test` — unit tests with Vitest through Angular's `@angular/build:unit-test` builder; the spec list lives in `angular.json` and runner options in `vitest.config.mts`.
- Single spec: `ng test --include src/app/path/to/file.spec.ts` (or temporarily use `describe.only` / `it.only`).
- `npm run e2e` — Playwright smoke tests in `e2e/*.e2e.ts` (login, course with a test, resource upload, team message) against a throwaway stack: CouchDB in Docker (2250), gateway (5100) and `ng serve --configuration e2e` (3100). Needs Docker, `gateway/node_modules` and `npx playwright install chromium`. `e2e/stack.ts` seeds an offline community through the real `couchdb-setup.sh`; its ports are repeated in `environment.e2e.ts`. Tests share one database, so name what they create with the `unique` fixture. One file: `npm run e2e -- login`.
- `npm run lint` — ESLint over `src/**/*.{ts,html}` and `e2e/**/*.ts` via `@angular-eslint/builder`. `ng lint --fix` auto-fixes.
- `npm run lint-all` — sass-lint (`lint:styles`) + ESLint + htmlhint (`lint:html`). Not yet gating: the style/html baselines have pre-existing failures, so CI runs only `npm run lint` and the pre-push hook only ESLint until that debt is cleared.
- Locales (en, so, fr, ne, ar, es): `ng serve --configuration <spa|fra|nep|ara|som>` or `LNG=es npm start`. Locale configs, base hrefs, and xlf sources are defined in `angular.json` under `projects.planet-app.i18n`.

### gateway (`gateway/`)

Independent Node service; requires its own `.env` (see `gateway/README.md`) with `SERVE_PORT`, `COUCHDB_HOST`, `COUCHDB_USER`, `COUCHDB_PASS`, plus `CORS_ORIGINS=http://localhost:3000` so `ng serve` can reach it. macOS/Windows users typically use `SERVE_PORT=5400` and mirror it in the root `.env` as `CHAT_PORT`. Every route lives under `/api/`, and every one except `GET /api/`, `GET /api/chat/providers` and `/api/public/...` needs a CouchDB session; from curl, use Basic auth with a local account (`curl -u admin:admin localhost:5000/api/currency`).

- `cd gateway && npm install && npm run dev` — nodemon + ts-node.
- `npm run build` — `tsc`.
- `npm test` — type-check, then Vitest. Install root dependencies first; Vitest resolves from the root.
- `npm run lint` / `npm run lint-fix` — ESLint flat config in `gateway/eslint.config.mjs`, separate from the root's `eslint.config.mjs` (which ignores `gateway/`): the gateway has its own rules and dependencies, so don't merge the two casually.
- Only one `gateway` instance can bind the port at a time; stop the Docker gateway container before `npm run dev`.

### CouchDB bootstrap

`npm run couchdb-setup -- -p <port>` runs `scripts/couchdb-setup.sh`, which creates databases and uploads design docs from `scripts/design/`. Re-run with `-u <admin> -w <password>` if auth breaks; keep the `--`, or npm takes `-w` as its own `--workspace` flag. The `scripts/design/` tree holds CouchDB map/reduce views per database; `create-design-docs.js` there walks its subdirectories to assemble design documents that the setup script uploads.

## Architecture

Planet Learning is an Angular 21 + CouchDB learning platform. There are two tiers of deployment — a **Nation** (cloud aggregator) server and a **Community** (local LAN) server — and most "sync" / "parent" / "manager" concepts in the code exist to bridge the two. `environment.ts` captures this: `couchAddress` is the local DB, `parentProtocol` + `centerAddress` point at the upstream Nation, and `gatewayAddress` points at the local gateway's `/api`.

### Repository layout

- `src/app/` — feature-per-directory Angular app. Each feature owns its own `*-router.module.ts` and is lazy-loaded from `src/app/app-router.module.ts`, which mounts `HomeModule` at `''` (guarded by `UserGuard` + `UnsavedChangesGuard`) and `LoginModule` at `/login` (guarded by `AuthGuard`). Unknown routes fall through to `PageNotFoundComponent`.
- `src/app/shared/` — cross-feature code, grouped by the capability each file serves rather than by file kind. Put a new shared file in the bucket matching what it *achieves*; there is deliberately no `services/`, `directives/`, or `constants/` bucket. Import shared files through the `@shared/*` alias (`@shared/ui/planet-message.service`); files in the same bucket import each other relatively (`./sibling`).
  - `ai/` — gateway chat transport and prompt constants.
  - `auth/` — route guards, `auth.service.ts` (login, signup and logout through CouchDB's `/_session` and `_users`), `user.service.ts`, role/beta directives, password change.
  - `android/`, `calendar/`, `certifications/`, `challenges/`, `charts/`, `demographics/`, `ratings/`, `search/`, `uploads/` — one capability each, dialogs included.
  - `database/` — `couchdb.service.ts` (HTTP wrapper; every request goes through `setOpts` / `couchDBReq`, which injects `withCredentials` and surfaces 403s via `PlanetMessageService` — prefer it over raw `HttpClient`), `mango-queries.ts` and `sync.service.ts`.
  - `dialogs/` — the generic dialog framework (form, prompt, view, list, loading); only these take the `Dialogs` prefix. Put a dialog tied to a capability in that capability's folder, even when other features open it, and name it after that capability (`challenges/challenges-announcement-dialog.component.ts`, `chat/chat-share-dialog.component.ts`).
  - `export/` — CSV and PDF generation. `forms/` — inputs and validation directives, with `tags/` for the tag inputs.
  - `language/`, `markdown/`, `tables/`, `text/` (formatting pipes), `ui/` (display primitives, `device-info.service.ts` breakpoints and `planet-message.service.ts`), `unsaved-changes/`.
  - Only `utils.ts`, `state.service.ts`, `material.module.ts` and `shared-components.module.ts` stay at the root.
  - Code that belongs to one feature lives in that feature even when others use it, as `news/` holds the voice labels that `community/` and `teams/` open.
  - Per `docs/STYLE_GUIDE.md`, keep each bucket under ~9 distinct concerns; split it rather than letting it sprawl.
- `src/app/manager-dashboard/` — admin surfaces (sync, fetch, AI configuration, reports, requests, certifications). AI models are read from the CouchDB `configurations` database and provider keys from the admin-only `keys` database, which only the gateway reads; do not hardcode them.
- `gateway/` — standalone Express + WebSocket gateway with internal `chatapi` and `public` modules. Every route lives under `/api/`, which nginx passes through unchanged: chat and its WebSocket on `/api/chat`, each member's own chat history on `/api/chat/conversations` (the client never reads `chat_history` directly), file saves sent in resumable chunks on `/api/uploads` (`putDocumentWithFiles`), and scoped public operations on `/api/public/`. Models come from the CouchDB `configurations` doc and provider keys from the `keys` database (one document per service, written through the manager-only `/api/keys` routes, never read back), not env vars.
- `docker/` — Dockerfiles for `planet` (nginx + built Angular bundle), `gateway`, and `db-init`. `docker/planet/default.conf.template` and `docker/planet/scripts/` drive the production entrypoint.
- `scripts/` — project maintenance helpers: local dev environment templating (`dev-env.sh`), i18n catalog normalization (`i18n-normalize.mjs`), and CouchDB bootstrap (`couchdb-setup.sh`, plus the `design/` documents it uploads: edit the per-db `.js` map/reduce views and re-run it).
- `docs/` — developer documentation (`STYLE_GUIDE.md`, `AGENT_SPELLBOOK.md`); `CONTRIBUTING.md` lives in `.github/`.
- `src/environments/` — `environment.ts` (local dev), `environment.dev.ts` (generated by `scripts/dev-env.sh`, git-ignored), `environment.test.ts`, `environment.e2e.ts` (Playwright), `environment.prod.ts`, plus the `environment.template` consumed by `scripts/dev-env.sh`.
- `src/i18n/messages.*.xlf` — translation catalogs; do not edit by hand outside a normal i18n workflow. Use `npm run i18n:extract` to update the source catalog and normalize location metadata. Use `npm run i18n:normalize` to remove source file and line number metadata from existing catalogs. Use `npm run i18n:check` to validate extraction without changing committed files. Catalogs use Angular's current decimal message IDs.

### Conventions worth internalizing before editing

From `docs/STYLE_GUIDE.md` (read it before making UI changes):

- Keep component `template` + `style` inline when total HTML + CSS is <12 lines; otherwise split into `.component.html` / `.component.scss`. File naming is `<feature><-sub-feature?>.<type>.ts`; class names are CamelCase of the same.
- **Do not** name variables `planet-db-host` or `planet-db-port` — the production Docker entrypoint reserves those.
- Use `i18n` on elements with real text; never on elements whose only content is interpolation. Attribute strings use `i18n-<attr>` (e.g. `i18n-title`).
- Test-only CSS hooks use the `km-` prefix and must never appear in stylesheets. Unit tests query elements via these classes.
- All colors/breakpoints go through `src/app/_variables.scss` and the Material theme (`mat-color()`, `$primary`/`$accent`/`$warn`).
- Required errors wait for typing or a submit (`ShowOnDirtyErrorStateMatcher` in `MaterialModule`): save through `(ngSubmit)` and show messages with `planet-form-error-messages`; never mark fields touched to reveal errors.
- Validators live in `src/app/validators/` (`custom-validators.ts` for sync, `validator.service.ts` for async); prefer those over inlining new validation logic.
- Loading UX: page-level uses `<planet-loading-spinner text="Loading [resource]..." i18n-text>` under `@if (isLoading)`; action-level uses `DialogsLoadingService.start()` / `.stop()` inside an RxJS `finalize`.

### Git workflow

Develop on feature branches off `master`; the project asks for two positive reviews before merging. Install hooks (`npm run install-hooks`) so `pre-push` enforces lint in both `./` and `gateway/`.

PR titles follow the house style `scope: smoother thing doing (fixes #N)` (see the log; the `merge-prepping` skill below automates this). `(fixes #N)` goes in the **title** — the squash commit message is the PR title, so that's what auto-closes the issue on merge.

## The Agent Spellbook

`docs/AGENT_SPELLBOOK.md` is the reference for working with the other AI agents on PRs (coderabbitai, codex, copilot, devin, openhands, the `jules` label, dependabot): the Grid of who answers how, the **Laws of Summoning** — read them before mentioning any agent handle — and "The Skill Sync", which covers how the shared agent skills under `.agents/skills/` are wired up and maintained. Skill repos are git submodules, **not** initialized on a default clone or `actions/checkout` — run `git submodule update --init --recursive` before reading anything under `.agents/skills/`. Current skills: **merge-prepping** (PR titles into the house style above; source: https://github.com/dogi/merge-prepping), a submodule under `.agents/skills/`; and **branch-overtaking** (taking over an existing branch and its PR; source: https://github.com/dogi/branch-overtaking), registered for Claude Code only in `.claude/settings.json` with no submodule, so nothing under `.agents/skills/` carries it.
