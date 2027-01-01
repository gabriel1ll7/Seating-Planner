# Contributing to Seating.Art

## Report a bug or suggest a feature

Search [existing issues](https://github.com/gabriel1ll7/Seating-Planner/issues) first. If you don't find a match, [report a bug](https://github.com/gabriel1ll7/Seating-Planner/issues/new?template=bug_report.md) with reproducible steps or [suggest a feature](https://github.com/gabriel1ll7/Seating-Planner/issues/new?template=feature_request.md) with a concrete seating problem it would solve.

Use fictional guests in examples. Remove venue links, edit keys, PINs, `DATABASE_URL` values and other credentials from screenshots, logs and recordings before posting.

## Set up a local checkout

Use Bun 1.4.0, PostgreSQL 16 and the PostgreSQL command-line tools. Start from `main`:

```sh
git clone https://github.com/gabriel1ll7/Seating-Planner.git
cd Seating-Planner
bun install --frozen-lockfile
(cd server && bun install --frozen-lockfile)
```

Follow [local development](README.md#local-development-with-bun) to set `DATABASE_URL` and initialize a **development** database. From the repository root, start both servers:

```sh
bun run dev
```

Open [the Vite app](http://localhost:8080). To run the frontend and API in separate terminals, use `bun run dev:frontend` and `bun run dev:backend` instead. Stop any Compose app already using port 8080 first.

## Make and test a change

Create a topic branch from `main`. Keep the change focused, follow the surrounding TypeScript patterns and update the documentation if setup or user-facing behavior changes.

Add a regression test for a bug fix. Look in `tests/editor/` for canvas and history behavior, `tests/server/` for API routes and `tests/sync/` for saving and conflict handling. Run these checks from the repository root:

```sh
bun run lint
bun run typecheck
bun test
bun run build
bun run build:backend
```

[GitHub Actions](https://github.com/gabriel1ll7/Seating-Planner/actions/workflows/ci.yml) also runs a live HTTP concurrency check against Docker Compose and PostgreSQL. For changes to saving, try opening the same venue in two tabs, saving in one, then saving a stale edit in the other. The second tab should offer to reload rather than overwrite the first save.

## Open a pull request

Push your branch to your fork (or the project if you have write access) and open a pull request against `main`. Describe the problem, explain the change, link related issues and list the checks you ran. For visual changes, include a redacted screenshot and note which browsers and screen sizes you tried. Call out any migration steps or new environment variables.

Contributions are licensed under the project's [MIT License](LICENSE).
