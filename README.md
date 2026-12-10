# 🌿 BranchLab — GitFlow & CI/CD Pipeline Simulator

[![CI/CD Pipeline](https://github.com/Petya122/branchlab/actions/workflows/ci.yml/badge.svg)](https://github.com/Petya122/branchlab/actions/workflows/ci.yml)
[![Cloud Deployment](https://img.shields.io/badge/Deployed%20on-Oracle%20Cloud-red?logo=oracle)](https://branchlab.tech)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/Tested%20with-Vitest-green?logo=vitest)](https://vitest.dev/)

> **University DevOps School Project**  
> **Course:** DevOps és tesztelés (5. Félév) — Soproni Egyetem  
> **Repository:** [https://github.com/Petya122/branchlab](https://github.com/Petya122/branchlab)  
> **Production Target:** [https://branchlab.tech](https://branchlab.tech)

---

## 📖 Overview

**BranchLab** is an interactive web-based simulator designed to teach and demonstrate modern DevOps branching workflows and automated release pipelines. It models:

1. **Git Branching Strategies:**
   - **GitFlow** (`main`, `develop`, `feature/*`, `release/*`, `hotfix/*`)
   - **Trunk-Based Development** (single source trunk with short-lived feature branches)
   - **GitHub Flow** (lightweight PR-to-main strategy)
2. **CI/CD Pipeline Simulation:**
   - Mirrors this repository's own GitHub Actions workflow: Lint & Typecheck → Tests → Security Scan (npm audit + Trivy) → Docker Image & E2E → Deploy to Oracle Cloud (`main` only; other branches skip the deploy).
   - Real-time terminal log outputs and exit code status.
   - **Chaos Mode / Error Injection:** Simulate broken unit tests or lint errors to demonstrate branch protection gates.
   - CI results are stored per commit, so a pull request is only mergeable when its own latest commit is green.
3. **Interactive DevOps Challenges** (one per branching model):
   - Emergency production hotfix into the protected `main`.
   - Defending the CI quality gate (starts with a failing test).
   - Feature release into `develop`, and a GitHub Flow pull request.
4. **Lab terminal:** `git status`, `git log`, `git branch`, `git commit`, `git checkout`/`git switch`, `git merge`, `run pipeline`.
5. **Saved labs (backend):** save the current lab on the server, list, rename and delete your saved labs, and share one with a link (`branchlab.tech/?lab=<id>`) that opens the same Git graph in any browser. No account needed.

---

## 🛠️ Technology Stack

- **Frontend:** React 19 + Vite (TypeScript), served by Nginx
- **Backend:** Node.js 26 + Express 5 REST API (TypeScript run directly by Node), SQLite (`node:sqlite`) on a Docker volume ([`server/`](server/))
- **Styling:** Custom Vanilla CSS design system with CSS variables, obsidian dark mode, glowing branch rails, and glassmorphic cards.
- **Testing:** Vitest + React Testing Library + `@testing-library/jest-dom`; API: Vitest + supertest; E2E: Playwright
- **Icons & Effects:** `lucide-react`, `canvas-confetti`
- **CI/CD Automation:** GitHub Actions (`.github/workflows/ci.yml`)
- **Container Registry:** GitHub Container Registry (`ghcr.io/petya122/branchlab` + `ghcr.io/petya122/branchlab-api`)
- **Hosting & DNS:** Oracle Cloud Infrastructure (OCI) Linux VM (Ampere ARM64): Caddy (automatic HTTPS) in front of an Nginx container on `branchlab.tech`

---

## 🚀 Quick Start

### 1. Installation

```bash
npm install
npm --prefix server install   # the API has its own package
```

### 2. Run Local Development Server

```bash
npm run dev:api   # terminal 1: the API on :3000 (database in server/data/)
npm run dev       # terminal 2: the frontend on :5173, proxies /api to :3000
```

Open `http://localhost:5173` to explore the interactive dashboard. Without the API the lab works
fully; only Saved labs reports that it is unavailable.

### 3. Run Automated Tests

```bash
npm run test:run        # unit + integration tests (Vitest, jsdom)
npm run test:coverage   # same, with a coverage report in coverage/index.html
npm run test:e2e        # browser tests (Playwright, starts the API too); first time: npx playwright install chromium
npm --prefix server run test:run   # API tests (Vitest + supertest, in-memory SQLite)
```

### 4. Typecheck & Production Build

```bash
npm run typecheck
npm run build
```

### 5. Run with Docker & Docker Compose

```bash
# One-time: the shared network that Caddy and the apps use
docker network create proxy

# Build and run both containers locally: frontend (nginx) + API
docker compose up -d --build

# View container logs
docker compose logs -f
```

The production reverse proxy (Caddy) and the server's other services live in
[`infra/`](infra/README.md).

---

## 🧪 DevOps & Testing Architecture

What we test and **why** (and what we deliberately don't): see **[TESTING.md](TESTING.md)**.

| Test Level          | Tool                           | Scope                                                                      |
| :------------------ | :----------------------------- | :------------------------------------------------------------------------- |
| **Type Integrity**  | `tsc -b`                       | Zero any, strict null checks, typed Git DAG and pipeline state machines    |
| **Unit Tests**      | `vitest`                       | Git engine rules, terminal parser, level boundaries; team rules and the pipeline in the hooks |
| **Integration Tests** | `@testing-library/react`     | The whole lab driven like a student: CI quality gate, branch protection, dialogs; mostly regression tests of real bugs |
| **Coverage**        | `@vitest/coverage-v8`          | ~91% lines; CI fails below the thresholds in `vite.config.ts`, report shown in the job summary |
| **Mutation check**  | `python scripts/mutation-check.py` | Injects 10 realistic bugs one by one; the suite must catch all of them (10/10) |
| **API Tests**       | `vitest` + `supertest`         | The REST API with a real in-memory SQLite: the CRUD journey, ownership (401/403/404), boundaries (name length, 50 labs, 100 kB → 413), rate limit (429), input validation |
| **E2E Tests**       | **Playwright** (Chromium desktop + Android, WebKit/iPhone, Firefox) | Real browser against the production Docker images (nginx + API): the quality-gate journey (red CI blocks the PR, green merges it), a saved lab opened by another visitor through its share link, layout at 1280px and on phones, zero CSP violations, no third-party requests, security headers |
| **Lint**            | `oxlint`                       | React hooks rules and TypeScript lint, warnings fail the build             |
| **Security**        | `npm audit` + **Trivy**        | Vulnerable npm dependencies (frontend + API) and CVEs in both images (OS + library) |
| **CI Automation**   | **GitHub Actions**             | Automated validation on every `push` and `pull_request` to `main`          |
| **Deployment**      | **GHCR + OCI + Caddy**         | Versioned ARM64 image, health-checked deploy, smoke test on `branchlab.tech` |

---

## 🏗️ Architecture & Delivery Pipeline

```mermaid
flowchart LR
    dev[Feature branch] -->|pull request| pr{"CI checks<br/>Lint, Test & Build<br/>Docker Image + Trivy"}
    pr -->|green: squash merge| main[main]
    main --> build[Build ARM64 image]
    build -->|push sha-xxxxxxx, latest| ghcr[(GHCR)]
    ghcr --> deploy[Deploy job: SSH]
    deploy --> vm

    subgraph vm[OCI VM - Oracle Linux, ARM64]
        caddy[Caddy :80/:443<br/>automatic HTTPS] -->|proxy network| app[branchlab_app<br/>Nginx + static build]
        app -->|/api/* - internal backend network| api[branchlab_api<br/>Express REST API]
        api --> db[(SQLite<br/>branchlab_data volume)]
        caddy -->|forward_auth| tinyauth[tinyauth<br/>password + TOTP]
        caddy --> arcane[Arcane]
        caddy --> codeblue[codeblue-backend]
    end

    user((Browser)) -->|https://branchlab.tech| caddy
```

### Backend: the Saved labs API

The frontend calls `/api/...` on its own origin. Nginx forwards it to the API container over the
internal `branchlab_backend` Docker network (the same pattern as `proxy_pass http://backend:4000`
in the course), so there is no CORS and the API has no public port. The API network is
`internal: true`: the API can't even reach the internet.

| Method | Path | What it does | Status codes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Health check (Docker `HEALTHCHECK`, deploy smoke test) | 200 |
| `GET` | `/api/labs` | This browser's saved labs, newest first | 200, 401 |
| `POST` | `/api/labs` | Save a lab `{ name, model, state }` | 201, 400, 401, 409 (50 labs), 413 (> 100 kB), 429 |
| `GET` | `/api/labs/:id` | Open a lab (public: this is the share link) | 200, 404 |
| `PATCH` | `/api/labs/:id` | Rename `{ name }` (owner only) | 200, 400, 401, 403, 404, 429 |
| `DELETE` | `/api/labs/:id` | Delete (owner only) | 204, 401, 403, 404, 429 |

- **No accounts:** the browser creates a random UUID once and sends it as `X-Owner-Token`. The
  server stores only its SHA-256 hash, so labs belong to "this browser" without personal data.
- **Untrusted input:** a lab is shown to other visitors, so the server rebuilds it from known
  fields only and checks every reference (branches and HEAD point to existing commits, parents
  exist, hex colors only, valid branch names).
- **Graceful degradation:** nginx resolves the API at request time, so if the API container is
  down the site still loads and works; only Saved labs says it is unavailable (`/api` → 502).

### Branch workflow

`main` is protected by a GitHub ruleset: no direct pushes, no force pushes, and every change
arrives through a pull request whose **Lint, Test & Build**, **API Lint, Test & Audit** and
**Docker Image** checks are green. (All three are required: a failing job only *skips* the jobs
that depend on it, and GitHub would count a skipped required check as passed.)

```bash
git switch -c feat/my-change
# ...commit using Conventional Commits (feat:, fix:, chore:, ci:)...
git push -u origin feat/my-change
# open a PR, wait for green checks, squash-merge -> automatic deploy
```

**Dependency updates:** Dependabot opens weekly PRs (npm, GitHub Actions, Docker base images,
infra compose files) after a cooldown of 3–14 days. Low-risk ones (every package a patch update,
or a minor update of a dev-only package) are auto-merged by
`.github/workflows/dependabot-auto-merge.yml`, but only after the same required checks pass, and
the merge deploys like any other. Major updates, runtime minors and the infra images (Caddy,
Arcane, tinyauth, which CI does not run) always wait for a human review.

### Deploy, verify, roll back

| Step | What happens |
| :--- | :--- |
| Merge to `main` | CI builds both images (frontend + API) on a native ARM64 runner, scans them with Trivy, runs Playwright against them and pushes them to GHCR as `sha-<short>` and `latest` |
| Deploy | Ships the **newest `main` commit whose images are built** (so quick successive merges can never leave an older commit live). The server checks out that commit, pulls exactly those images and waits until both containers are **healthy** (`docker compose up --wait`), then reloads Caddy |
| Smoke test | CI fetches `https://branchlab.tech/version.json` and checks that the live commit equals the deployed one, and that `/api/health` answers `ok` |
| Release | Push a tag `vX.Y.Z` to publish the image as `X.Y.Z`. Update [`CHANGELOG.md`](CHANGELOG.md) first |
| Roll back | **Actions → Rollback / Redeploy → Run workflow** with a tag like `sha-1a2b3c4` or `1.0.0` |
