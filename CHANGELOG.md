# Changelog

All notable changes to BranchLab are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/).
Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased]

### Added
- **Dependabot auto-merge** (`.github/workflows/dependabot-auto-merge.yml`): a Dependabot PR in
  which every package is a patch update, or a minor update of a dev-only package, is merged
  automatically once the required checks pass, and then deploys as usual. Majors, runtime minors
  and the infra images (Caddy, Arcane, tinyauth) still need a human. Needs "Allow auto-merge" and
  a `DEPENDABOT_AUTOMERGE_TOKEN` Dependabot secret (a merge made with the built-in token would
  not start the deploy).

### Fixed
- **Quick successive merges could leave an older commit live.** GitHub keeps only one waiting
  deploy per concurrency group and a newer arrival replaces it, so when five Dependabot PRs were
  merged within a minute, the deploy of the newest commit was replaced by an older one. Every
  deploy now ships the newest `main` commit whose images are already built (never going back
  behind it), checks out exactly that commit on the server, and the smoke test checks for it.

### Changed
- **`API Lint, Test & Audit` is now a required check** of the `protect-main` ruleset. Before, a
  failing API job only skipped Docker Image, and GitHub counts a skipped required check as passed.

## [1.7.0] - 2026-12-01

BranchLab gets a backend: a REST API that saves labs on the server, with share links.

### Added
- **Saved labs:** save the current lab under a name, list your saved labs, open, rename and
  delete them (new folder button in the navbar). Each lab has a **share link**
  (`branchlab.tech/?lab=<id>`) that opens the same Git graph in any browser. No account: the
  browser keeps a random anonymous token and only the owner can rename or delete.
- **Backend API** in `server/`: Node.js 26 + Express 5, TypeScript run directly by Node,
  SQLite (`node:sqlite`) on the `branchlab_data` volume. Strict validation of every saved lab,
  per-browser limit of 50 labs, 100 kB body limit, rate limit on writes, JSON errors without stack
  traces.
- **Second container:** nginx forwards `/api/*` to the API over a new internal Docker network
  (`branchlab_backend`); the API has no published port and no internet access. If the API is
  down, the site still loads and only Saved labs reports it.
- **CI/CD:** a parallel *API Lint, Test & Audit* job (oxlint, tsc, Vitest + supertest with
  coverage thresholds, npm audit); both images are Trivy-scanned and pushed to GHCR
  (`branchlab-api`); Playwright runs against both containers; the deploy waits for both to be
  healthy and the smoke test also checks `/api/health`. Dependabot watches `server/` too.
- **Tests:** 46 API tests, 10 frontend Saved labs tests and a full-stack E2E test (share link
  opened by a second browser) in all four browser projects.

### Changed
- Rolling back to a tag older than 1.7.0 swaps only the frontend and keeps the running API.
- The API image ships without npm: the npm bundled with the Node base image contains packages
  that Trivy flags (undici, brace-expansion), and the API never runs it.

## [1.6.2] - 2026-11-21

Cross-browser testing and server fixes: four browsers in CI, plus three real problems they and a
server check found.

### Changed
- **E2E in all three browser engines:** besides Chromium (desktop + Android), Playwright now also
  runs on an iPhone (WebKit; every iPhone browser uses it) and desktop Firefox.
- **`timeout-minutes` on every CI job** (15 / 30 / 10, rollback 10): a stuck job now fails quickly
  instead of hanging for GitHub's default 6 hours.
- Dependency updates via Dependabot, incl. **Arcane v2 → v3.0.1** and Node 26.13.1.

### Fixed
- **Firefox: the homepage animation was blocked by the CSP** (~300 console errors, frozen dashes and
  beacon). Firefox applies SVG `<animate>` (SMIL) animations of CSS properties as inline styles,
  which `style-src 'self'` forbids. They are now CSS keyframe animations from the stylesheet
  (speed via CSS variables) and respect `prefers-reduced-motion`. Found by the new Firefox E2E run.
- **Arcane did not start after the update to v3.0.1** (major version). Arcane v3 only reads
  `ARCANE_`-prefixed settings and exits while the old `APP_URL` / `ENCRYPTION_KEY` are set. The
  compose file now maps the existing `.env` values to `ARCANE_APP_URL` / `ARCANE_ENCRYPTION_KEY`.
- **Host: a leftover `arcane.service` systemd unit restarted every 2 seconds** (about 248,000
  restarts in 6 days) because its `~/arcane` folder no longer exists. `setup-host.sh` removes it.
- **Host: kernel updates never triggered the automatic reboot.** dnf-automatic's `when-needed`
  check does not know `kernel-uek`, the Oracle Linux kernel. A daily `reboot-if-needed.timer`
  (07:30) now reboots whenever `needs-restarting -r` says so.
- Re-running `setup-host.sh` no longer recreates every container (only when the Docker log
  settings change, or with `--recreate`), so it causes no downtime.
- The CSP E2E test ignores one documented WebKit false positive: Safari reports `style-src-attr`
  for every native `<select>` under a strict CSP (reproduced on a blank page). All other
  violations still fail the test.

## [1.6.1] - 2026-11-11

Meaningful tests: every test now has a reason to exist, and mutation testing proves it.

### Changed
- **Test suite reviewed for meaning.** Each test must fail when something a user cares about
  breaks and stay green on refactoring. About 60 tests that only checked static text, callback
  wiring, fixture data or implementation details (or duplicated a stronger test) were removed.
  The rest were reorganised by the risk they protect, each file with a `WHY:` comment:
  162 → 102 Vitest tests, 15 → 10 Playwright tests. Line coverage only went from ~93% to ~91%.
- New Playwright journey: a red pipeline blocks the pull request, a green one lets it merge.
- Added boundary-value tests for levels and a corrupted-localStorage test.

### Added
- `TESTING.md`: testing strategy, the tests worth showing, and what was removed and why.
- `scripts/mutation-check.py` (`npm run test:mutation`): injects 10 realistic bugs one by one;
  the suite catches 10/10.

## [1.6.0] - 2026-11-11

Full site review: layout, logic and content consistency.

### Fixed
- **Desktop navbar:** at common laptop widths (e.g. 1280px) the PR, Conflict and Run CI/CD buttons
  were pushed off-screen. The navbar now wraps the quick actions onto a second row.
- **Phone action dock** did not stick to the bottom of the screen (`overflow-x: hidden` on body broke
  `position: sticky`); it now uses `overflow-x: clip`.
- **Onboarding tour:** "Don't show this guide" was ignored when the tour was closed with ✕, Esc or a
  click outside, so it opened on every visit. The choice is now saved as soon as it is ticked.
- **Terminal:** every typed git command was printed twice; `git status` showed an internal id (`c1`)
  instead of the commit hash.
- **Pipeline:** feature-branch runs "deployed" to a made-up preview URL and showed "Deployment Live on
  branchlab.tech". Like the real workflow, the deploy stage is now skipped for anything but `main`.
- **Challenges:** "Defend the Quality Gate" said a test was broken but injected no failure; it now
  starts with "Tests Fail". The first challenge, terminal text and pipeline now match the default
  branching model from Settings (they always assumed GitFlow).
- **Quality Gatekeeper** trophy unlocked on any green run; it now needs a red pipeline turned green.
- **Trophy Room:** "XP to next level" showed the level's size instead of the XP still missing, and the
  top level promised an unreachable next level.
- **Branch names** with spaces, `..`, a trailing `/` etc. were accepted; they are now validated like
  Git does, with an explanation in the Branch dialog.
- The `v0.1.0` tag badge covered the `main` lane label; the homepage animation box showed a needless
  scrollbar.

### Changed
- Pipeline stages and logs mirror the real workflow (oxlint + tsc, Vitest with coverage, npm audit +
  Trivy, Docker image + Playwright E2E, GHCR + SSH deploy + smoke test) instead of the old Vercel-era
  "edge CDN" texts.
- Up-to-date texts: homepage test badge, footer, tutorial button names, Settings descriptions, Trophy
  descriptions, valid hexadecimal commit hashes in the homepage animation. The terminal header shows
  the real app version.
- `favicon.png` was a 1024×1024 JPEG (462 KB) with a `.png` name; replaced by real PNGs
  (`apple-touch-icon.png` 180×180, `favicon-32.png`). Unused `avatar.png` removed.
- Link previews: absolute `og:image` URL, `og:site_name`, Twitter card, canonical URL; added
  `robots.txt`, `sitemap.xml` and a `<noscript>` message.

### Added
- Terminal commands `git log`, `git branch`, `git switch` and `git switch -c`.
- A GitHub Flow challenge ("Merge Through a Pull Request").
- Keyboard access and labels: commit dots and pipeline stages are focusable buttons, the terminal
  input and the Settings button have accessible names, `Esc` already closes dialogs.
- 34 new regression tests (162 Vitest tests) and an E2E test that checks every quick action is on
  screen at 1280px and on phones.

## [1.5.1] - 2026-11-11

### Fixed
- The `apk upgrade` layer of the Docker image was reused from the CI build cache, so the image kept
  `libxslt 1.1.43-r3` with two HIGH CVEs (CVE-2026-87636, CVE-2026-9947) although Alpine already
  shipped the fix. Trivy then blocked the merges of the Dependabot updates. CI now passes a value
  that changes every run (`APK_CACHE_BUST`), so the security update always runs; the image has
  `libxslt 1.1.43-r4` and Trivy reports 0 HIGH/CRITICAL findings.

### Changed
- Trivy 0.70.0 → 0.76.2 (`--vuln-type` → `--pkg-types`).
- Weekly scheduled CI run (Mondays 06:00 UTC, also startable by hand): builds, scans and tests `main`
  so newly published CVEs show up without waiting for the next merge. Scheduled runs never push or
  deploy; images are pushed on `push` events only.
- Caddy 2.11.9 also in the CI Caddyfile check and `set-user.sh`, matching the Dependabot bump.
- Includes the merged Dependabot updates: Caddy 2.11.7 → 2.11.9, `@vitejs/plugin-react` 6.1.2 → 6.2.1.

## [1.5.0] - 2026-11-04

Simulator correctness: the lab now follows its own Git and branch-protection rules.

### Fixed
- **CI gate bypass:** the pull request used the result of the *last* pipeline run, so a green run
  on one branch unlocked a PR from any other branch after `git checkout`. CI results are now stored
  per commit (like GitHub status checks) and the PR checks the head commit of its own branch.
- **Fake conflict merge:** in Trunk-Based and GitHub Flow the conflict targeted the non-existent
  `develop` branch, failed silently, yet printed "resolved" and awarded the trophy. Feature branches
  now integrate into `develop` only in GitFlow, otherwise into `main`; failures are reported.
- **Branch protection did nothing:** with "Strict Branch Protection" on (the default), direct commits
  to `main` are blocked and merges into `main` need a green pipeline on the source branch.
- **Squash & merge** created a two-parent merge commit; it now creates one single-parent commit on the
  target, like GitHub. PR numbers count up, and GitFlow feature PRs target `develop`.
- `git checkout -b <new> <base>` from another branch left HEAD on the old commit.
- Merging a branch into itself (possible from the terminal) and merging an already-merged branch
  created empty merge commits; they now fail with git-like messages ("Already up to date").
- An empty `develop` lane was drawn in Trunk-Based and GitHub Flow.
- Opening a PR or conflict while on the integration target itself is explained instead of opening.
- Feature-branch pipeline runs no longer claim a production release.
- `Esc` closes the open dialog (e.g. the onboarding tour).

### Added
- 21 regression tests (128 in total); each fails on the previous code.

## [1.4.0] - 2026-11-04

Proper login for the Arcane admin UI.

### Added
- **tinyauth** (`infra/tinyauth`) in front of Arcane: a login page at `auth.branchlab.tech` with
  password + TOTP (authenticator app), a 7-day `Secure`/`HttpOnly` session cookie and a
  15-minute lockout after 5 wrong passwords. Caddy checks every Arcane request with `forward_auth`.
- `infra/tinyauth/set-user.sh` creates or replaces the login and shows the TOTP QR code.
- Dependabot also updates the pinned tinyauth image.
- tinyauth is hidden in Arcane (stopping it there would lock Arcane), and Arcane's own
  updater is off for tinyauth and Caddy: their versions come from Git via Dependabot.

### Removed
- Caddy basic auth on Arcane (`set-arcane-password.sh`, `infra/caddy/.env`). Arcane's own
  401 responses made browsers forget the basic-auth password and ask for it several times in a row.

## [1.3.0] - 2026-11-04

Strict Content-Security-Policy, modal tests and privacy.

### Changed
- Content-Security-Policy is now deny-by-default (`default-src 'none'`) and no longer allows
  `'unsafe-inline'` styles. Only same-origin scripts, styles, fonts, images and requests are allowed.
- `Referrer-Policy` is now `no-referrer`: other sites (e.g. GitHub, when following a link)
  no longer learn that the visitor came from branchlab.tech.
- `vite preview` sends the production security headers (read from `nginx/security-headers.conf`),
  so local Playwright runs enforce the same CSP as production.
- Coverage thresholds raised (now ~90% statements / ~93% lines, 108 tests).

### Added
- E2E test that walks through every modal and a confetti-firing pipeline run and fails on any CSP
  violation reported by the browser.
- Component tests for the Commit, Branch, Merge, Merge Conflict, Pull Request, Trophy Room and
  Settings modals.

### Fixed
- The confetti library started a `blob:` Web Worker, which the CSP blocked. Confetti now renders
  on the main thread (`useWorker: false`), so no CSP exception is needed.
- The Branch, Merge and Pull Request modals kept the values from the first page render, e.g.
  "Branch off from" stayed on `feature/auth` after `git checkout main`. Modals now mount only
  while open and always start from the current lab state.

## [1.2.0] - 2026-11-04

Testing and maintainability.

### Added
- Code coverage with `@vitest/coverage-v8`. CI fails below the configured thresholds, shows a
  coverage table in the job summary and uploads the HTML report.
- Integration tests for the whole Interactive Lab, plus unit tests for the new hooks and the
  terminal command parser (34 → 85 tests, coverage 44% → 83% lines).
- Playwright end-to-end tests (desktop and mobile Chromium). CI runs them against the freshly
  built production Docker image before it is pushed, checking for console/CSP errors,
  third-party requests, lab flows, security headers and `/version.json`.
- `aria-label="Close"` on all modal close buttons.

### Changed
- `App.tsx` split from 890 to ~220 lines: `useGitSimulator`, `usePipelineSimulator`,
  `useTrophies`, `useTerminalLog` and `useModals` hooks, a pure `parseTerminalCommand` parser,
  and `AppNavbar`, `LabDashboard` and `LabQuickActions` components.
- Eight separate modal flags replaced by a single "open modal" state.

### Fixed
- In development (React StrictMode), unlocked achievements and chaos toggles were logged twice
  because side effects ran inside state updaters.
- Caddy error responses (Arcane's basic-auth 401 prompt, 502 pages) now also send HSTS and no
  `Server` header (`handle_errors` in the shared Caddy snippet).

## [1.1.0] - 2026-11-04

Security hardening round 2.

### Added
- Content-Security-Policy (only same-origin scripts, styles, fonts and images).
- HSTS (`max-age=1y; includeSubDomains`) on every site via a shared Caddy snippet.
- `infra/host/setup-host.sh`: OS setup as code, covering growing `/` to the full boot volume,
  fail2ban for SSH, automatic security updates with reboot-when-needed and Docker log rotation.
- Dependabot now also updates the pinned Caddy and Arcane images in `infra/`.

### Changed
- The app container runs nginx as a non-root user (`nginx-unprivileged`, port 8080).
- Base images are pinned to exact versions (Node 26.13.0, nginx 1.31.7, Caddy 2.11.7, Arcane v2.17.3).
- Fonts (Inter, JetBrains Mono) are self-hosted instead of loaded from Google Fonts.
- TypeScript `strict` mode is enabled in all tsconfig files.
- The deploy also applies the Arcane compose file, so its version is managed in Git.

### Removed
- `Server` (nginx version) and `Via` response headers.

## [1.0.0] - 2026-11-04

First versioned release. Production runs on Oracle Cloud at https://branchlab.tech.

### Added
- Interactive Git graph simulator for GitFlow, Trunk-Based Development and GitHub Flow.
- CI/CD pipeline visualizer with terminal logs and Chaos Mode (error injection).
- Merge conflict resolver, pull request simulation and the DevOps Trophy Room.
- Onboarding tutorial, homepage with the "Living Git Pulse" animation and a Settings modal.
- Responsive phone layout with a two-tier mobile navbar.
- Container image published to GHCR (`ghcr.io/petya122/branchlab`), tagged per commit (`sha-<short>`), per release (`1.0.0`, `1.0`) and `latest`.
- Docker `HEALTHCHECK` and `/version.json` build metadata (version + commit).
- CI: oxlint, `npm audit`, compose and Caddyfile validation, and a Trivy image scan.
- CD: deploy pulls the pre-built image, waits for the container to be healthy and runs a smoke test that checks the live commit.
- Manual rollback workflow to redeploy any published image tag.
- Dependabot for npm packages, GitHub Actions and Docker base images.
- `infra/` folder with the server's Caddy (edge proxy) and Arcane setup, and a server runbook.

### Changed
- Hosting moved from Vercel to an Oracle Cloud ARM64 VM with Docker, Caddy (automatic HTTPS) and Nginx.
- Domain changed from branchlab.me to branchlab.tech.
- Images are built in CI on a native ARM64 runner instead of on the server.
- Caddy is now a shared, server-wide proxy defined in `infra/caddy`, connected to apps over the `proxy` network.

### Fixed
- Security headers were missing on `/assets/` and image responses (nginx `add_header` inheritance).
- Duplicate `Cache-Control` headers on static assets.
- The app container's port 5000 was published to the internet and bypassed HTTPS.

### Removed
- Vercel configuration, Analytics and Speed Insights.
- Deprecated `X-XSS-Protection` header.
- Routes for the retired lecture4 demo stack.

[Unreleased]: https://github.com/Petya122/branchlab/compare/v1.7.0...HEAD
[1.7.0]: https://github.com/Petya122/branchlab/compare/v1.6.2...v1.7.0
[1.6.2]: https://github.com/Petya122/branchlab/compare/v1.6.1...v1.6.2
[1.6.1]: https://github.com/Petya122/branchlab/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/Petya122/branchlab/compare/v1.5.1...v1.6.0
[1.5.1]: https://github.com/Petya122/branchlab/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/Petya122/branchlab/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/Petya122/branchlab/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Petya122/branchlab/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Petya122/branchlab/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Petya122/branchlab/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Petya122/branchlab/releases/tag/v1.0.0
