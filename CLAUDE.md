# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Start here
Read `.claude/state/plan.md` (current batch, else first unchecked task), then only the entries you need in `.claude/state/index.md` (both local, gitignored). `.claude/state/features.md` maps features for `/alepax-devkit:learn`. Take paths from the index, grep for position, read ranges.

## Commands
- `npm run dev` (port 5173) · `npm run build` · `npm run build:pages`
- `npm run check`: lint (oxlint), typecheck, tests. Must pass before every commit.
- One test: `npx vitest run src/lib/url.test.ts` (add `-t "name"` to filter).

## Architecture
React 19 + TypeScript PWA, no backend of its own beyond a feed proxy. Details: `docs/ARCHITECTURE.md`, `docs/DESIGN.md`.
- IndexedDB (Dexie, `src/db`) is the source of truth, read with `useLiveQuery`. Zustand (`src/store`) holds only UI state.
- `features/sync`, `lib/parser`, `lib/proxy` and `db` also run in the service worker (`src/sw.ts`): no `window`, `document` or React.
- Feed HTML is stored raw and rendered only through `sanitizeHtml()`.
- The proxy logic in `server/` is exposed by `api/`, `functions/` and `worker/`. GitHub Pages has none of them.
- Imports use `@/` for `src/`.

## Workflow
- After a task marked `learn yes`, add or update its block in `features.md` (same fields as the blocks already there, at most 10 lines). `status` belongs to the learn skill: only set `new`, `changed` or `removed`.
- Tick a task in `plan.md` only with proof from this run; otherwise add `(unverified: how to check)`.
- Lead session designs, reviews and decides. Sub-agents run noisy or long work: Haiku for checks, labels, renames, docs, index; Sonnet for focus and reading order, edits over 3 files, unknown bugs. They return pass/fail, paths, 10 lines at most.
- Diagnose read-only before fixing. More than 5 files or a navigation change: plan mode first.
- Work on a branch. Before a PR run `/simplify`, then `/code-review medium`. Open the PR and stop; it is merged with a merge commit, never squashed.
- Every PR states that merging to `main` deploys to GitHub Pages.
- Accessibility is judged by web criteria (semantic HTML/ARIA, targets at least 44x44 CSS px, axe). Platforms not tried are marked "untested".
