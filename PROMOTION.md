# Seating.Art promotion guide

These drafts use the creator’s voice. Check each community’s posting rules and use fictional guests in screenshots, videos and example charts. Link to the [repository](https://github.com/gabriel1ll7/Seating-Planner) or [Docker Compose quick start](https://github.com/gabriel1ll7/Seating-Planner#quick-start).

**Sharing:** Anyone who can reach a venue’s public link can read the chart, including guest names. Never publish the separate 22-character edit key. Back it up securely because the server can’t recover it.

**On this device:** When browser storage is available, the app saves each newly generated key in `localStorage` under the venue slug so the creator can keep editing after a reload. Keys never appear in URLs, toasts or logs. Existing four-digit PINs still work but aren’t saved to `localStorage`. Locking a venue clears its key from the current tab and this browser’s storage for future reloads. It doesn’t lock other tabs that are already unlocked.

## GitHub

**Repository description**

```text
Self-hosted seating chart planner. Drag tables, arrange guests and share a read-only chart. Built with React, Konva and PostgreSQL. MIT licensed.
```

**Suggested topics:** `seating-chart`, `event-planning`, `self-hosted`, `react`, `typescript`, `konva`, `postgresql`, `docker-compose`

## Reddit

### r/SideProject

**Title:** I got tired of redrawing tables for my son’s baptism party, so I built Seating.Art

```text
Every time I moved a guest on paper, I had to figure out who still fit at each table. I wanted to try different arrangements without starting over.

I built Seating.Art so I could drag guests between tables, move the tables around the room and undo a change if the first arrangement worked better.

It’s open source and self-hosted. What’s the hardest part of putting together a seating chart for your events?

https://github.com/gabriel1ll7/Seating-Planner
```

### r/opensource

**Title:** Seating.Art: an MIT-licensed seating chart planner you can self-host

```text
I built Seating.Art for my son’s baptism party. You can run it with Docker Compose and PostgreSQL 16, lay out the room and seat guests at tables of 6–12.

A venue’s public link shows the chart and guest names. Editing a new venue requires a separate key. I’d especially like feedback on whether that distinction is clear when you create your first chart.

Setup: https://github.com/gabriel1ll7/Seating-Planner#quick-start
```

### r/reactjs

**Title:** How would you handle undo in a React seating chart editor?

```text
I built Seating.Art with React 18, TypeScript, Konva and Jotai. You can drag a table across the room or move a guest to another table. The editor supports 50 steps of undo and redo.

I’d love feedback on the editor. When a single drag changes several seats, what would you expect one click on Undo to reverse?

https://github.com/gabriel1ll7/Seating-Planner
```

### r/webdev

**Title:** Two tabs, one seating chart: handling conflicting saves in Seating.Art

```text
Imagine moving a guest in one tab while another tab still has yesterday’s seating chart open. If the stale tab saves, should the latest arrangement disappear?

In Seating.Art, the Express API rejects a stale revision with HTTP 409. The editor asks you to reload rather than overwrite newer changes. GitHub Actions tests that response over HTTP using Docker Compose and PostgreSQL.

How would you explain that conflict to someone in the middle of planning an event?

https://github.com/gabriel1ll7/Seating-Planner
```

### r/typescript

**Title:** How would you model offline drafts and save conflicts in TypeScript?

```text
I’m building Seating.Art, a seating chart planner with a React and TypeScript editor. An unsaved draft can stay on the device while offline. When the editor reconnects, a newer venue revision on the server can prevent that draft from being saved.

I’d welcome feedback on how to represent those states in TypeScript. What would you model separately so the UI doesn’t confuse “saved locally” with “saved on the server”?

https://github.com/gabriel1ll7/Seating-Planner
```

## Hacker News

**Title:** Show HN: Seating.Art – A self-hosted seating chart planner

**URL:** https://github.com/gabriel1ll7/Seating-Planner

**First comment**

```text
I started this while planning my son’s baptism party. I was drawing tables on paper and wanted to move people around without erasing half the chart.

Seating.Art uses React, Konva and Jotai for the editor. Bun serves the built frontend and an Express 5 API. Docker Compose runs the app alongside PostgreSQL 16.

You can try it locally with fictional guests. Open the same venue in two tabs and save a change in each. The second save should hit a revision conflict rather than silently replace the first.

I’d be interested in how you’d help someone reconcile the two layouts.
```

## Product Hunt

**Name:** Seating.Art

**Tagline:** Drag guests into place on a self-hosted seating chart

**Description**

```text
Lay out a room, set 6–12 seats per table and drag guests between tables. Undo a last-minute swap or share a public, read-only chart that includes guest names. Seating.Art is open source and runs on your own server with Docker Compose and PostgreSQL.
```

**Maker comment**

```text
I built Seating.Art because I kept redrawing the seating chart for my son’s baptism party. Now I can try a different table arrangement and undo it if the original worked better. What’s the first thing you change when a guest cancels at the last minute?
```

## Discord and Slack

**React communities**

```text
I built a seating chart editor with React, Konva and Jotai. I’d love a second set of eyes on how the editor handles dragging guests between tables and undoing moves. Code and setup: https://github.com/gabriel1ll7/Seating-Planner
```

**TypeScript communities**

```text
How do you distinguish an offline draft from a rejected save in your types? I’m working on that problem in Seating.Art, a self-hosted seating chart planner. Feedback welcome: https://github.com/gabriel1ll7/Seating-Planner
```

## X / Twitter

**Thread**

```text
1/3 I kept redrawing tables on paper for my son’s baptism party. So I built Seating.Art, an open-source seating chart planner you can self-host.

https://github.com/gabriel1ll7/Seating-Planner
```

```text
2/3 Drag tables around the room, choose 6–12 seats per table and move guests between them. Prefer the old arrangement? The editor supports 50 steps of undo and redo.
```

```text
3/3 Run it with Docker Compose and PostgreSQL. Try a chart with fictional guests first: public links show guest names. Keep the edit key separate.

https://github.com/gabriel1ll7/Seating-Planner#quick-start
```

## DEV Community, Hashnode and Medium

**Title:** What happens when two tabs save the same seating chart?

**Tags:** `react`, `typescript`, `opensource`, `showdev`

```markdown
I started [Seating.Art](https://github.com/gabriel1ll7/Seating-Planner) because I was tired of drawing tables on paper for my son’s baptism party. Moving a guest is easier on a canvas. Keeping two copies of that canvas in sync is another problem.

## One guest, two tables

Open a venue in two tabs. Both start with the same revision. In the first tab, move Alex to table two and save. In the second, move Alex to table three and save.

The second tab has no idea about the first move. Accepting its copy of the chart would erase a decision someone just made.

## Rejecting a stale save

The Express API checks the revision and responds with HTTP 409 Conflict when the client is behind. The editor prompts you to reload. That protects the newer chart, but it doesn’t merge the two arrangements. You may need to repeat your move.

## Testing the boundary

GitHub Actions runs lint, type checks, frontend and backend builds, and tests. A second job starts the app and PostgreSQL with Docker Compose, reapplies the schema and tests the API over HTTP. It saves a change, retries the same revision and checks for HTTP 409. It also checks that failed PIN attempts are rate-limited per client IP.

You can [run the app locally](https://github.com/gabriel1ll7/Seating-Planner#quick-start) and try the two-tab example with fictional guests. What would you want to see before deciding whether to reload?
```

## YouTube walkthrough

**Title:** Plan a room and seat guests with Seating.Art | React + Konva

**Description**

```text
I built Seating.Art to plan my son’s baptism party. Here’s how to lay out a room, set table sizes, move guests and undo a seating change.

Use fictional names when you try it: a venue’s public read-only link includes guest names. Keep the separate edit key somewhere safe.

Docker Compose setup: https://github.com/gabriel1ll7/Seating-Planner#quick-start
Source code (MIT): https://github.com/gabriel1ll7/Seating-Planner
```

## Email to event planning communities

**Subject:** A seating chart you can rearrange without redrawing the room

```text
Hi there,

I built Seating.Art while planning my son’s baptism party. It lets you move tables around a room and drag guests from one table to another when plans change.

It’s open source and needs to run on a computer or server you manage. Setup instructions are here: https://github.com/gabriel1ll7/Seating-Planner#quick-start

If you try it, start with fictional names. Anyone who can open the public chart link can see the guest names.

What would make this more useful for the events you organize?

Thanks for taking a look!
```

## Indie Hackers

**Title:** From a paper seating chart to a self-hosted app

```text
I started Seating.Art to solve a problem at home: rearranging tables for my son’s baptism party. The editor lets you drag guests into seats, but there’s a step before anyone can move their first guest: setting up the app.

I’ve published the code under the MIT license with a Docker Compose quick start. For those of you who build self-hosted tools for nontechnical users, how do you help an organizer get started when someone else runs the server?

https://github.com/gabriel1ll7/Seating-Planner#quick-start
```
