# Video Library

A web app for keeping a library of videos to go back to — paste a YouTube or Vimeo link and it fills in the title, channel, and thumbnail, then file it under a category with tags and a note.

## What it does

- **Add by link:** paste a video URL; title, channel, and thumbnail resolve automatically.
- **Categories and tags:** six starter categories (Communication, Productivity, AI, Leadership, Learning, Technology), with the freedom to add, rename, recolor, or delete them.
- **Browse:** filter by category, search across titles, tags, and notes, mark videos watched or favorite, and watch them in the app.

## Run it

Built with the Muse space runtime (Bun + React + TypeScript + drizzle). The `@hatch/space-sdk` dependency resolves from that environment.

```sh
bun install
bun run build
bun run typecheck
```

Saved videos and categories live in the app's database (`app.db`), which is not committed here.

## Deploying

To run this app outside Muse — on Vercel or Cloudflare, with Neon or Supabase Postgres instead of the built-in SQLite file — see [DEPLOYMENT.md](DEPLOYMENT.md). It is a port, not a config change: the database, the action RPC, thumbnail storage, and the client build each need the swap described there.
