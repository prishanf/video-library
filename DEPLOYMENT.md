# Deploying Video Library

## Read this first

This repo is the app exactly as it runs on Muse: a React client, server
actions, and a SQLite database (`app.db`, not committed) accessed through
Drizzle ORM. Nothing here is deployed yet, and deploying it on Vercel or
Cloudflare is a **port, not a config change**. Three things need swapping:

1. **Database:** SQLite → Postgres (Neon or Supabase), via `DATABASE_URL`.
2. **Server actions:** the Muse SDK's action RPC → plain HTTP endpoints.
3. **Client build:** the SDK's `buildClient()` → a portable bundler
   (Vite is the simplest).

The client already talks to the server in exactly one way: it POSTs
`{action, args}` to `./actions` (`client/src/api.ts`). Keep that contract
and the port stays small. The action handler bodies in
`server/src/actions.ts` stay almost the same — only how they get the
database (and thumbnails) changes.

## How the app is built today

- **Client:** React 19 + TypeScript in `client/src/`. `client/src/api.ts`
  is a typed RPC client that posts `{action, args}` to `./actions`.
- **Server:** `server/src/actions.ts` defines the actions (`getLibrary`,
  `previewLink`, `addVideo`, `updateVideo`, `deleteVideo`, `addCategory`,
  `updateCategory`, `deleteCategory`, `ensureStarterCategories`). Each
  one gets the database from `ctx.db<typeof schema>()` and calls
  `ctx.invalidateQueries()` after writes.
- **Database:** Drizzle ORM over SQLite. Schema in `server/src/schema.ts`,
  migrations in `drizzle/` (SQLite dialect). Tables: `categories`,
  `videos`.
- **Thumbnails:** when a video is saved, the server downloads its
  thumbnail once into `ctx.blobs` and stores only the blob key in
  `videos.thumbnail_blob_key`. Playback uses the `embed_url` iframe, so
  thumbnails are display-only.
- **Build:** `client/build.mjs` calls `buildClient()` from
  `@hatch/space-sdk/build`; output is `client/dist/` (see `space.json`).
- **The catch:** `@hatch/space-sdk` is a `file:` dependency pointing
  inside the Muse runtime. It will not resolve outside Muse — that is the
  main reason this is a port.

## Step 1 — Provision Postgres

### Neon (recommended for Cloudflare, works on Vercel too)

1. Create a project at Neon and create a database.
2. In the Neon dashboard, copy the connection string. Use the **pooled**
   one — its hostname contains `-pooler`. Serverless functions open many
   short-lived connections and the pooler handles that.
3. It looks like:
   `postgres://<user>:<password>@<host>-pooler.<region>.aws.neon.tech/<database>?sslmode=require`

### Supabase (recommended for Vercel)

1. Create a project at Supabase.
2. Go to Project Settings → Database → Connection string. Use the
   **Transaction pooler** URI (port `6543`) for serverless. The direct
   connection (port `5432`) holds one connection per function instance
   and will exhaust the pool.
3. It looks like:
   `postgres://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`

Keep the string in `DATABASE_URL`. Never commit it.

## Step 2 — Port the schema to Postgres

In `server/src/schema.ts`, change the import and the table definitions
from `drizzle-orm/sqlite-core` to `drizzle-orm/pg-core`. Type mapping for
this app:

| SQLite (today) | Postgres |
| --- | --- |
| `integer("id").primaryKey({ autoIncrement: true })` | `serial("id").primaryKey()` |
| `text(...)` | `text(...)` (unchanged) |
| `integer("created_at", { mode: "timestamp_ms" })` | `timestamp("created_at").defaultNow().notNull()` |
| `integer("watched", { mode: "boolean" })` | `boolean("watched").default(false)` |
| `text("tags")` holding a JSON array | `jsonb("tags").default("[]")` |
| `integer("category_id").references(() => categories.id)` | same, plus `onDelete: "set null"` — deleting a category un-shelves its videos instead of deleting them |

Tables and columns, verbatim from `server/src/schema.ts`:

- `categories`: `id`, `name`, `color`, `created_at`
- `videos`: `id`, `url`, `title`, `author`, `platform`, `category_id`,
  `tags`, `notes`, `thumbnail_blob_key`, `embed_url`, `watched`,
  `favorite`, `created_at`

Then regenerate migrations for Postgres — **do not run the SQLite
migrations in `drizzle/` against Postgres**:

```sh
bun add -d drizzle-kit
# drizzle.config.ts: dialect "postgresql", schema "./server/src/schema.ts", out "./drizzle"
bunx drizzle-kit generate
bunx drizzle-kit migrate   # with DATABASE_URL set; run once per environment
```

## Step 3 — Replace the database client

Add a `server/src/db.ts` that creates one Drizzle client from
`DATABASE_URL`. Pick the driver for your host:

```ts
// Neon — HTTP driver. Works on Vercel and in Cloudflare Workers
// (fetch-based, no TCP).
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

const sql = neon(process.env.DATABASE_URL!);
export const db = drizzle(sql, { schema });
```

```ts
// Supabase / any Postgres on Vercel (Node runtime) — postgres.js with
// the pooler URL.
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

const client = postgres(process.env.DATABASE_URL!);
export const db = drizzle(client, { schema });
```

Then in `server/src/actions.ts`, replace every
`const db = ctx.db<typeof schema>()` with the imported `db`, and drop
`ctx.invalidateQueries()` — instead, invalidate the affected React Query
keys in the client's mutation `onSuccess` handlers.

## Step 4 — Replace thumbnail storage

`ctx.blobs` does not exist outside Muse. Two options, simplest first:

1. **Skip the download (recommended).** Store the remote thumbnail URL
   directly instead of a blob key: YouTube thumbnails live at
   `https://i.ytimg.com/vi/<id>/hqdefault.jpg` and Vimeo exposes one in
   its oEmbed response, which `previewLink` already fetches. Drop the
   `thumbnail_blob_key` column (or keep it unused) and render the remote
   URL. Nothing else changes — embeds already load from the remote host.
2. **Object storage.** Keep the download step, but put the bytes in
   Cloudflare R2 (Workers/Pages), Vercel Blob, or S3, and store the
   public URL or object key in `thumbnail_blob_key`.

## Step 5 — Expose the actions as HTTP endpoints

Keep the contract the client already uses: `POST { action, args }` to
`./actions`. One handler is enough — route by action name:

```ts
// api/actions.ts (Vercel) or functions/actions.ts (Cloudflare Pages)
import { db } from "../server/src/db";
import { actions } from "../server/src/actions"; // handler functions, no SDK

export async function POST(req: Request) {
  const { action, args } = await req.json();
  const handler = actions[action];
  if (!handler) {
    return Response.json({ error: `unknown action: ${action}` }, { status: 404 });
  }
  return Response.json(await handler(args, { db }));
}
```

The client needs no change if the API is served at the same origin under
`/actions` — `client/src/api.ts` posts to `./actions` relative to the
page. If the API lives on another origin, point the client at the full
URL and handle CORS.

## Step 6 — Replace the client build

`client/build.mjs` calls the SDK's `buildClient()`. Replace it with Vite
(simplest portable option): `vite build` with `client/src/main.tsx` as
the entry and `client/dist` as the output — or a plain `Bun.build`
script with the same entry and outdir. Also replace the
`createActionClient` import in `client/src/api.ts` with a tiny fetch
wrapper that posts `{action, args}` to `/actions` and returns the JSON.
Remove the `@hatch/space-sdk` dependency from `package.json` as part of
this step (that `file:` reference is what breaks `bun install` outside
Muse), and add the driver you chose in Step 3 plus `drizzle-kit`.

## Step 7 — Deploy on Vercel

1. Import the repo (`github.com/prishanf/video-library`) in Vercel.
2. Framework preset: Vite (or Other if you kept a custom build script).
3. Build Command: the client build (e.g. `vite build`); Output
   Directory: `client/dist`.
4. Environment variable: `DATABASE_URL` — the pooled connection string
   from Step 1 (Neon pooled, or Supabase transaction pooler).
5. API: add `api/actions.ts` (Node runtime) with the handler from
   Step 5. Vercel serves it at `/api/actions`, while the client posts
   to `/actions` — add a rewrite in `vercel.json` so no client change
   is needed:
   ```json
   { "rewrites": [{ "source": "/actions", "destination": "/api/actions" }] }
   ```
6. Run migrations once from your machine with `DATABASE_URL` set:
   `bunx drizzle-kit migrate`.
7. Deploy. Every push to `main` redeploys.

## Step 8 — Deploy on Cloudflare

1. Build the client to `client/dist` (Step 6).
2. Serve it with Pages: `wrangler pages deploy client/dist
   --project-name video-library`, and put the actions handler in
   `functions/actions.ts` (Pages Functions serve it at `/actions`
   directly — no rewrite needed). Or use a Worker with static assets
   and route `/actions` yourself.
3. Use the Neon HTTP driver from Step 3 — it is fetch-based, so it
   works in Workers without TCP. Supabase is a poor fit in Workers (it
   needs a TCP connection); prefer Neon here.
4. Set the secret: `wrangler secret put DATABASE_URL` (paste the pooled
   Neon string), or set it in the dashboard under Settings → Variables.
5. Run migrations once from your machine (Step 2).
6. Deploy with `wrangler pages deploy` / `wrangler deploy`.

## Which database for which host

| Host | Database | Driver |
| --- | --- | --- |
| Vercel | Neon or Supabase | Neon HTTP driver, or `postgres.js` / `node-postgres` with the pooled URL |
| Cloudflare Workers / Pages | Neon | Neon HTTP driver (`@neondatabase/serverless`) |

## Environment variables

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Pooled Postgres connection string (Neon `-pooler` host, or Supabase transaction pooler on port 6543). The only secret the app needs — link metadata uses the keyless oEmbed endpoint. |

## Existing data

The repo ships an empty schema — the data in the Muse-hosted app lives
in `app.db`, which is not committed. To carry it over, export the two
tables from SQLite (e.g. `sqlite3 app.db .dump`, or a small export
script) and import the rows into Postgres, mapping the columns in the
table in Step 2. That is a separate step from deploying the code.

## If something breaks

- `relation does not exist`: migrations have not run against that
  database — run `drizzle-kit migrate` with the same `DATABASE_URL` the
  deployment uses.
- `too many connections` / connection timeouts on Vercel: you are using
  the direct connection string instead of the pooled one — switch to
  the pooler URL.
- `file:../...space-sdk.tgz` install error: the SDK dependency was not
  removed — the port in Steps 3–6 replaces every `@hatch/space-sdk`
  import.
- `404` on `./actions`: the API route is not served at the same
  origin/path the client expects — check the route path (and the
  Vercel rewrite) against the client's post URL.
- Broken thumbnails: the blob keys from the hosted app do not exist in
  the new deployment — use the remote-URL option in Step 4 instead of
  migrating blob objects.
