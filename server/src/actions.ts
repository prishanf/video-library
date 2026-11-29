// Actions for the Video Library.
//
// The user pastes a link; `previewLink` asks the host's public oEmbed
// endpoint (YouTube / Vimeo, no API key) for the title, channel, and
// thumbnail so the save form arrives pre-filled. `addVideo` re-checks the
// link server-side, downloads the thumbnail once into ctx.blobs (only the
// blob key is stored), and saves the row. Every other host saves fine with
// a user-typed title. Categories are fully user-managed; the six starter
// categories are inserted once by `ensureStarterCategories` (invoked as the
// post-submit action) only when the categories table is completely empty.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const COLOR_KEYS = ["rust", "ochre", "forest", "slate", "plum", "teal"] as const;

const STARTER_CATEGORIES: { name: string; color: (typeof COLOR_KEYS)[number] }[] = [
  { name: "Communication", color: "rust" },
  { name: "Productivity", color: "ochre" },
  { name: "AI", color: "slate" },
  { name: "Leadership", color: "plum" },
  { name: "Learning", color: "forest" },
  { name: "Technology", color: "teal" },
];

const videoShape = z.object({
  id: z.number(),
  url: z.string(),
  title: z.string(),
  author: z.string().nullable(),
  platform: z.string(),
  categoryId: z.number().nullable(),
  tags: z.array(z.string()),
  notes: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  embedUrl: z.string().nullable(),
  watched: z.boolean(),
  favorite: z.boolean(),
  created_at: z.string(),
});

const categoryShape = z.object({
  id: z.number(),
  name: z.string(),
  color: z.string(),
  videoCount: z.number(),
});

const libraryResponse = z.object({
  categories: z.array(categoryShape),
  videos: z.array(videoShape),
});

// ---------- link parsing ----------

interface ParsedLink {
  platform: string;
  embedUrl: string | null;
  oembedUrl: string | null;
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function parseLink(rawUrl: string): ParsedLink {
  const url = new URL(normalizeUrl(rawUrl));
  const host = url.hostname.replace(/^www\./, "").toLowerCase();

  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
    let id: string | null = null;
    if (host === "youtu.be") {
      id = url.pathname.split("/").filter(Boolean)[0] ?? null;
    } else if (url.pathname === "/watch") {
      id = url.searchParams.get("v");
    } else {
      const parts = url.pathname.split("/").filter(Boolean);
      if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts[1]) {
        id = parts[1];
      }
    }
    return {
      platform: "YouTube",
      embedUrl: id ? `https://www.youtube.com/embed/${id}` : null,
      oembedUrl: `https://www.youtube.com/oembed?url=${encodeURIComponent(url.toString())}&format=json`,
    };
  }

  if (host === "vimeo.com") {
    const id = url.pathname.split("/").filter(Boolean).find((p) => /^\d+$/.test(p)) ?? null;
    return {
      platform: "Vimeo",
      embedUrl: id ? `https://player.vimeo.com/video/${id}` : null,
      oembedUrl: `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url.toString())}`,
    };
  }

  return { platform: host, embedUrl: null, oembedUrl: null };
}

interface OEmbedData {
  title: string | null;
  author: string | null;
  thumbnailUrl: string | null;
}

async function fetchOEmbed(oembedUrl: string | null): Promise<OEmbedData> {
  const empty: OEmbedData = { title: null, author: null, thumbnailUrl: null };
  if (!oembedUrl) return empty;
  try {
    const res = await fetch(oembedUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; VideoLibrary/1.0)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return empty;
    const data = (await res.json()) as Record<string, unknown>;
    return {
      title: typeof data.title === "string" && data.title ? data.title : null,
      author: typeof data.author_name === "string" && data.author_name ? data.author_name : null,
      thumbnailUrl:
        typeof data.thumbnail_url === "string" && data.thumbnail_url ? data.thumbnail_url : null,
    };
  } catch {
    return empty;
  }
}

async function storeThumbnail(ctx: Ctx, thumbnailUrl: string | null): Promise<string | null> {
  if (!thumbnailUrl) return null;
  try {
    const res = await fetch(thumbnailUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/")) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > 5_000_000) return null;
    const key = `thumbs/${crypto.randomUUID()}`;
    await ctx.blobs.put(key, bytes, { contentType });
    return key;
  } catch {
    return null;
  }
}

function parseTags(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((t): t is string => typeof t === "string");
    }
  } catch {
    // fall through
  }
  return [];
}

function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tags) {
    const clean = t.trim().slice(0, 40);
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out.slice(0, 12);
}

async function loadLibrary(ctx: Ctx): Promise<z.infer<typeof libraryResponse>> {
  const db = ctx.db<typeof schema>();
  const [cats, vids] = await Promise.all([
    db.select().from(schema.categories).orderBy(asc(schema.categories.name)),
    db.select().from(schema.videos).orderBy(desc(schema.videos.createdAt)),
  ]);
  const counts = new Map<number, number>();
  for (const v of vids) {
    if (v.categoryId != null) counts.set(v.categoryId, (counts.get(v.categoryId) ?? 0) + 1);
  }
  const videos = await Promise.all(
    vids.map(async (v) => {
      let thumbnailUrl: string | null = null;
      if (v.thumbnailBlobKey) {
        try {
          thumbnailUrl = await ctx.blobs.getUrl(v.thumbnailBlobKey);
        } catch {
          thumbnailUrl = null;
        }
      }
      return {
        id: v.id,
        url: v.url,
        title: v.title,
        author: v.author,
        platform: v.platform,
        categoryId: v.categoryId,
        tags: parseTags(v.tags),
        notes: v.notes,
        thumbnailUrl,
        embedUrl: v.embedUrl,
        watched: v.watched,
        favorite: v.favorite,
        created_at: v.createdAt.toISOString(),
      };
    }),
  );
  return {
    categories: cats.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      videoCount: counts.get(c.id) ?? 0,
    })),
    videos,
  };
}

export const Actions = {
  getLibrary: defineAction({
    description: "Returns every category (with video counts) and every saved video, newest first.",
    request: z.object({}),
    response: libraryResponse,
    async handler(ctx) {
      return loadLibrary(ctx);
    },
  }),

  previewLink: defineAction({
    description:
      "Looks up a pasted video link via the host's oEmbed endpoint and returns its title, channel, thumbnail, and embed URL for pre-filling the save form.",
    request: z.object({ url: z.string().trim().min(1).max(2000) }),
    response: z.object({
      platform: z.string(),
      title: z.string().nullable(),
      author: z.string().nullable(),
      thumbnailUrl: z.string().nullable(),
      embedUrl: z.string().nullable(),
    }),
    async handler(_ctx, args) {
      let parsed: ParsedLink;
      try {
        parsed = parseLink(args.url);
      } catch {
        throw new Error("That doesn't look like a valid link — paste the full URL.");
      }
      const meta = await fetchOEmbed(parsed.oembedUrl);
      return {
        platform: parsed.platform,
        title: meta.title,
        author: meta.author,
        thumbnailUrl: meta.thumbnailUrl,
        embedUrl: parsed.embedUrl,
      };
    },
  }),

  addVideo: defineAction({
    description: "Saves a video link to the library with a category, tags, and notes.",
    request: z.object({
      url: z.string().trim().min(1).max(2000),
      title: z.string().trim().max(300).optional(),
      categoryId: z.number().int().positive().nullable().optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
      notes: z.string().trim().max(2000).optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      let parsed: ParsedLink;
      try {
        parsed = parseLink(args.url);
      } catch {
        throw new Error("That doesn't look like a valid link — paste the full URL.");
      }
      const meta = await fetchOEmbed(parsed.oembedUrl);
      const title = args.title?.trim() || meta.title;
      if (!title) {
        throw new Error(
          "Couldn't read a title from that link — type the video's title and save again.",
        );
      }
      const thumbnailBlobKey = await storeThumbnail(ctx, meta.thumbnailUrl);
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.videos)
        .values({
          url: normalizeUrl(args.url),
          title,
          author: meta.author,
          platform: parsed.platform,
          categoryId: args.categoryId ?? null,
          tags: JSON.stringify(cleanTags(args.tags)),
          notes: args.notes?.trim() ? args.notes.trim() : null,
          thumbnailBlobKey,
          embedUrl: parsed.embedUrl,
        })
        .returning({ id: schema.videos.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Saving the video failed — please try again.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateVideo: defineAction({
    description: "Edits a saved video's title, category, tags, notes, watched, or favorite state.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(300).optional(),
      categoryId: z.number().int().positive().nullable().optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
      notes: z.string().trim().max(2000).nullable().optional(),
      watched: z.boolean().optional(),
      favorite: z.boolean().optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const patch: Partial<typeof schema.videos.$inferInsert> = {};
      if (args.title !== undefined) patch.title = args.title;
      if (args.categoryId !== undefined) patch.categoryId = args.categoryId;
      if (args.tags !== undefined) patch.tags = JSON.stringify(cleanTags(args.tags));
      if (args.notes !== undefined) patch.notes = args.notes?.trim() ? args.notes.trim() : null;
      if (args.watched !== undefined) patch.watched = args.watched;
      if (args.favorite !== undefined) patch.favorite = args.favorite;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.videos).set(patch).where(eq(schema.videos.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteVideo: defineAction({
    description: "Removes a video from the library, along with its stored thumbnail.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({ thumbnailBlobKey: schema.videos.thumbnailBlobKey })
        .from(schema.videos)
        .where(eq(schema.videos.id, args.id));
      await db.delete(schema.videos).where(eq(schema.videos.id, args.id));
      const key = rows[0]?.thumbnailBlobKey;
      if (key) {
        try {
          await ctx.blobs.delete(key);
        } catch {
          // thumbnail cleanup is best-effort
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addCategory: defineAction({
    description: "Creates a new category for shelving videos.",
    request: z.object({
      name: z.string().trim().min(1).max(40),
      color: z.enum(COLOR_KEYS).default("rust"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.categories);
      if (existing.some((c) => c.name.toLowerCase() === args.name.toLowerCase())) {
        throw new Error(`You already have a category called “${args.name}”.`);
      }
      const result = await db
        .insert(schema.categories)
        .values({ name: args.name, color: args.color })
        .returning({ id: schema.categories.id });
      const inserted = result[0];
      if (!inserted) throw new Error("Creating the category failed — please try again.");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateCategory: defineAction({
    description: "Renames a category or changes its color.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(40).optional(),
      color: z.enum(COLOR_KEYS).optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      if (args.name !== undefined) {
        const existing = await db.select().from(schema.categories);
        if (
          existing.some(
            (c) => c.id !== args.id && c.name.toLowerCase() === args.name!.toLowerCase(),
          )
        ) {
          throw new Error(`You already have a category called “${args.name}”.`);
        }
      }
      const patch: Partial<typeof schema.categories.$inferInsert> = {};
      if (args.name !== undefined) patch.name = args.name;
      if (args.color !== undefined) patch.color = args.color;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.categories).set(patch).where(eq(schema.categories.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteCategory: defineAction({
    description:
      "Deletes a category. Its videos stay in the library and become uncategorized.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.videos)
        .set({ categoryId: null })
        .where(eq(schema.videos.categoryId, args.id));
      await db.delete(schema.categories).where(eq(schema.categories.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  ensureStarterCategories: defineAction({
    description:
      "Seeds the six starter categories (Communication, Productivity, AI, Leadership, Learning, Technology) only when no categories exist yet.",
    request: z.object({}),
    response: z.object({ created: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select({ id: schema.categories.id }).from(schema.categories);
      if (existing.length > 0) return { created: 0 };
      for (const c of STARTER_CATEGORIES) {
        await db.insert(schema.categories).values({ name: c.name, color: c.color });
      }
      ctx.invalidateQueries();
      return { created: STARTER_CATEGORIES.length };
    },
  }),
} satisfies ActionsModule;
