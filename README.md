# Secret Santa (client-only)

Vite + React + TypeScript + Tailwind + Supabase (Auth, Postgres, Realtime).

## Features

- Create a room with a 6-char join code (e.g. `AB12CD`)
- Join lobby on multiple devices
- Live lobby updates (players + exclusions)
- Optional scheduled start time (days/weeks ahead)
- Host starts a countdown (manually or at scheduled time), then generates assignments client-side
- Each player can reveal only their own recipient (RLS-protected)

## Supabase Setup

1) Create a new Supabase project.

2) Enable anonymous auth:
- Dashboard -> Authentication -> Providers -> enable **Anonymous Sign-ins**

3) Run the schema + RLS:
- Dashboard -> SQL editor -> run `supabase/schema.sql`

4) Enable Realtime for Postgres Changes:
- Dashboard -> Database -> Replication
  - Enable replication
  - Add `public.rooms`, `public.room_members`, `public.assignments` to the `supabase_realtime` publication

## Local Dev

1) Create `.env` from `.env.example`:

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

2) Install + run:

```
npm install
npm run dev
```

Tests:

```
npm test
```

## Deploy (Vercel)

- Import the repo in Vercel
- Set Environment Variables:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
- Build command: `npm run build`
- Output directory: `dist`

SPA routing is handled via `vercel.json`.

## Notes

- All assignment generation runs in the host’s browser. The host is trusted for this version.
- `rooms` are not selectable unless you’re a member (RLS), so the app joins via the `public.join_room(room_code, display_name)` RPC.
