# Execution models

Where the orchestrator and the workers have run, what each model taught, and what holds in any of them. Written on
2026-11-29 (F3) at the maintainer's request ("registra essas decisões"), from `lessons.md`, the F0–F3 briefs, F2
`decisions.md` and the incident of 2026-11-23. How a cloud session is set up is in [`cloud-sessions.md`](cloud-sessions.md).

## The three models

|                       | 1. All on the Mac (F0–F1, to 2026-11-19)    | 2. Hybrid (F2, from 2026-11-20)                                                                            | 3. All in the cloud (F3, from 2026-11-28)                                                                                          |
| --------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Orchestrator          | the maintainer's MacBook                    | the MacBook, on 24/7, "para não ter que lidar com problemas de senha ou segredos" (maintainer, 2026-11-20) | a cloud session; handed to a new session at 40 % context (ORQ001…ORQ016)                                                           |
| Workers               | `feature-worker` subagents in git worktrees | cloud sessions, Sonnet, at most 3                                                                          | cloud sessions, Sonnet, at most 3                                                                                                  |
| Reviewers             | subagents on the Mac                        | subagents on the Mac                                                                                       | subagents in the orchestrator's container                                                                                          |
| Only on the Mac       | everything                                  | OCR tuning on the real prints, load runs, anything with the maintainer's credentials                       | nothing; the real prints reach CI as the encrypted archive (`ocr-real`)                                                            |
| Secrets the agent has | none (rule 6)                               | none (rule 6)                                                                                              | none: GitHub access to this repository only; deploy keys live in GitHub, Render and Cloudflare secrets and only workflows use them |

## What each model taught

### 1. All on the Mac

- **The machine was the limit.** Six finished worktrees of 5–7 GB each filled the disk on 2026-11-11; Docker and
  Postgres failed with I/O errors until Docker Desktop restarted.
- **8 GB of memory made false failures.** Tight wall-clock tests failed only there, and the traced acceptance scenarios
  passed only with one Playwright worker.
- **The host OS got in the way.** `docker-credential-desktop` hung test starts for more than 10 minutes twice
  (2026-11-12), and the Windows-target clippy of the agent could not build on macOS (F0, agent-skeleton T22), so it
  moved into Docker.
- **Prints next to the code leaked.** Three real D2R screenshots were committed to a public branch on 2026-11-11 and stay
  in its history; `scripts/check-images.mjs` exists because of it.
- **What it gave:** the maintainer was at hand for the permission prompts (10–20 for `harness-bootstrap` alone).

### 2. Hybrid

- **Keeping the orchestrator near the secrets did not help.** By rule 6 the agent reads no secret anywhere. The incident
  of 2026-11-23 happened with the orchestrator on the Mac: the docs said staging secrets existed that were never
  created, and the agent cannot see GitHub secrets or environments, so each check was one question to the maintainer.
  What fixed it was "settings land with the code" (`lessons.md`), not the machine.
- **Two places cost friction.** Cloud pushes got 403 until the Claude GitHub App was installed; GraphQL (`gh pr create`)
  is blocked in the cloud, so only the Mac opened pull requests; a cloud pilot refused to install packages on another
  session's word; `render.com` was unreachable from the cloud (ADR 033, batch 3).
- **What carried forward:** batch 0 (the worker drafts spec, scenarios and tasks; the orchestrator reviews before any
  code) and the cap of 3 workers, because every session shares the plan's quota.

### 3. All in the cloud

- **The maintainer's machine left the loop.** No disk, memory or "keep it on" constraint; the maintainer follows from
  the phone; every session starts from the same setup script.
- **The new cost is the hand-off.** Sixteen orchestrators so far. It works only because no state lives in a session:
  `pnpm phase:status`, `decisions.md` and the written hand-off carry it. Each hand-off is a child session, and the
  platform caps the depth of that chain (see the lesson below).
- **What still shares a tree breaks.** Reviewers run in the orchestrator's container; on 2026-11-29 one left the checkout
  on a detached head and a commit failed.
- **The network is closed by default.** Each new GitHub artifact storage shard needed its own allowed host (seven so
  far), approved by the maintainer.
- **The real bottleneck is still the maintainer's.** Real prints and settings are the only waits in F3:
  `game-search-reading` and `pt-br-select-screen` wait for prints.

## What holds in any model

1. **The agent never needs to hold a secret.** Secrets live in GitHub, Render and Cloudflare, and workflows use them.
   What needs the maintainer is creating and checking settings, so a feature that needs one merges with a checklist
   the maintainer ticked, wherever the agent runs.
2. **Isolate by container, not by folder.** Worktrees on one machine share disk, memory and Docker; cloud sessions do
   not. What is still shared (the reviewers) is where failures remain.
3. **State lives in files, never in a session.** It is what let sixteen orchestrators take over without losing work.
4. **CI proves what the agent's machine cannot run**: the Windows agent build, OCR on the encrypted prints, load. With
   that, where the agent runs matters little.
5. **What exists only on the maintainer's machine is the bottleneck in every model.** Ask for it once per phase, in one
   batch (all prints at once).
6. **The worker cap comes from the plan's quota, not from the machine.** It was 3 in the hybrid and in the cloud.
