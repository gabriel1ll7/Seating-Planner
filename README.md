# Seating.Art

[![CI](https://github.com/gabriel1ll7/Seating-Planner/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/gabriel1ll7/Seating-Planner/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/gabriel1ll7/Seating-Planner)](LICENSE)

**Stack:**
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 18](https://img.shields.io/badge/React-18-20232A?logo=react)](https://react.dev/)
[![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/docs/16/)
[![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose/)
[![Bun 1.4](https://img.shields.io/badge/Bun-1.4-14151A?logo=bun)](https://bun.sh/)

Seating.Art is a self-hosted seating chart planner. Lay out a room, seat guests and share a read-only chart with the people setting up your event.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/seating-dark.png" />
  <img alt="Seating.Art visual seating chart editor showing tables, venue elements, and guest assignments" src="docs/screenshots/seating-light.png" />
</picture>

- **Arrange the room.** Drag tables and venue elements around the canvas. Switch between light and dark themes.
- **Import guests.** In edit mode, open **Bulk Import** and paste a CSV or names separated by commas or line breaks. Check the live preview for validation errors before importing. One Undo reverses the whole import.
- **Seat guests.** Drag names from the sidebar or move guests between tables. Tables seat 6–12 people. Shrinking or removing a table returns displaced guests to the unassigned list.
- **Find guests and tables.** Search in the sidebar in edit or read-only mode. Clear the search to see the full list again.
- **Export the plan or guest list.** In edit or read-only mode, open **Export** in the header. Download a high-DPI PNG of the floor plan without editing overlays or an RFC 4180 CSV guest list with a UTF-8 byte order mark (BOM) and protection against spreadsheet formula injection.
- **Undo and redo** up to 50 steps with the header buttons or keyboard shortcuts.
- **Save without overwriting another editor.** The app retains unsaved drafts offline. If another editor saves first, a conflict banner offers to reload the latest version instead of silently replacing it.
- **Run it yourself.** Docker Compose starts the app and PostgreSQL together.

> **Before sharing:** Anyone with the venue URL can read the chart, including guest names. Only give the separate edit key to trusted editors. Back it up in a password manager: the server cannot recover a lost key.

## Quick start

Clone the repository, then choose Docker Compose to run the app or Bun to work on the code.

```sh
git clone https://github.com/gabriel1ll7/Seating-Planner.git
cd Seating-Planner
```

### Self-host with Docker Compose

Install Docker with the Compose plugin. For a **new database**, generate a password with `openssl rand -hex 32`. Save it as `POSTGRES_PASSWORD` in a private `.env` file beside `docker-compose.yml`, using `NAME=value` syntax. Keep this file out of Git. For an existing volume, use its current database password and [upgrade the schema](#database-initialization-and-upgrades) before starting the new app.

```sh
docker compose up --build -d
docker compose ps
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080). The app listens on the host's loopback interface. To serve it beyond this machine, [configure an HTTPS reverse proxy](#reverse-proxy-and-production-security). To stop the stack without removing the database volume, run `docker compose down`.

### Local development with Bun

Use Bun 1.4.0, PostgreSQL 16 and the `createdb` and `psql` clients. Stop the Compose app first if it's using port 8080. Install dependencies from the repository root:

```sh
bun install --frozen-lockfile
(cd server && bun install --frozen-lockfile)
```

These commands use Bun’s text lockfiles, `bun.lock` and `server/bun.lock`. [Dependabot](.github/dependabot.yml) checks for updates to Bun dependencies and GitHub Actions.

The following example assumes your local PostgreSQL role can connect to `localhost:5432` and create databases. If you already have a development database, skip `createdb` and export its connection URL instead.

```sh
createdb -h localhost -p 5432 seating_art
export DATABASE_URL='postgresql://localhost:5432/seating_art'
(cd server && bun run db:init)
bun run dev
```

Open [http://localhost:8080](http://localhost:8080). Vite serves the editor on port 8080 and the Express API runs on port 3000. Keep `DATABASE_URL` available in the shell that starts the API.

## Database initialization and upgrades

For a new standalone database or an existing installation, run the schema script from the repository root with `DATABASE_URL` pointing to the target database. For an upgrade, back up the database and stop writes first. Run this from an environment that can reach PostgreSQL; you don't need to expose the database port publicly.

```sh
psql -v ON_ERROR_STOP=1 "${DATABASE_URL:?required}" -f server/src/sql/init_db.sql
```

With Bun installed, `(cd server && bun run db:init)` runs the same command. Both require `DATABASE_URL` and stop at the first SQL error.

The script is safe to rerun. It creates the `venues` table if needed and adds the `revision` column to older tables without deleting charts. **Reusing a PostgreSQL volume does not rerun first-start initialization scripts.** Apply the upgrade explicitly before starting the updated app.

## Reverse proxy and production security

- **Use HTTPS.** Terminate TLS at a reverse proxy such as Caddy or Nginx and forward requests to `127.0.0.1:8080`. Keep the app and database off the public network.
- **Configure client IPs.** Compose binds `127.0.0.1:8080:8080` and defaults to `TRUST_PROXY=1` for one reverse proxy on the host. Configure that proxy to **overwrite** `X-Forwarded-For` with the actual client IP. With `TRUST_PROXY=1`, untrusted local callers can spoof this header by connecting directly over loopback. The API uses the client IP to rate-limit venue creation and failed edit-key or PIN attempts. Outside Compose, the server defaults to `TRUST_PROXY=false`.
- **Keep the default same-origin setup** unless a separate frontend needs access. For cross-origin requests, set `CORS_ORIGIN` to the trusted frontend origin. CORS does not make a public venue private.
- **Treat venue links as public.** A venue path such as `/slug` grants read access, including guest names. If viewing must be private, restrict access at the proxy or network level.
- **Back up the edit key.** Reveal or copy the new venue’s 22-character (132-bit) key from the header dialog. When browser storage is available, the app saves the generated key in `localStorage` under the venue slug so the creator can keep editing after a reload. Keys never appear in URLs, toasts or logs. The server stores only a `bcryptjs` hash. Existing four-digit PINs still work for unlocking and saving, but the app does not save them to `localStorage`.
- **Lock the venue on shared devices.** Locking clears the key from the current tab and removes it from this browser’s storage for future reloads. Other tabs that are already unlocked stay unlocked.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Undo | `Ctrl+Z` or `Cmd+Z` |
| Redo | `Ctrl+Shift+Z`, `Cmd+Shift+Z` or `Ctrl+Y` |
| Remove the selected item | `Delete` or `Backspace` |

Delete shortcuts do not remove canvas items while you're typing in an input or remove a locked Venue Space.

## Testing and verification

Run these commands from the repository root after installing both sets of dependencies:

```sh
bun run lint
bun run typecheck
bun run build
bun run build:backend
bun test
```

To run only the server tests, use `(cd server && bun run test)`. The script runs `bun test ../tests/server` from the `server` directory.

On pushes to `main` and on pull requests, [CI](https://github.com/gabriel1ll7/Seating-Planner/actions/workflows/ci.yml) uses Bun 1.4.0 to install both sets of dependencies with frozen lockfiles and run the checks above. If they pass, a second job starts the Compose stack with PostgreSQL 16 and reapplies the schema to check that it’s safe to rerun. It then tests venue creation and updates, rejection of stale saves (`409 Conflict`) and per-IP rate limits on failed PIN attempts over HTTP.

## Architecture

- **Editor:** React 18 and TypeScript render the sidebar and controls. Konva draws the canvas, and Jotai manages editor state. Vite builds the frontend.
- **Application server:** In Docker, Bun runs Express 5 to serve the built frontend and API from one origin.
- **Storage:** PostgreSQL stores each venue as JSONB with a revision number. A save must match the current revision. A stale save returns `409 Conflict` so the editor can offer a reload instead of overwriting newer work.

See [CONTRIBUTING.md](CONTRIBUTING.md) to report a bug, suggest a feature or submit a change. Seating.Art is licensed under the [MIT License](LICENSE).
