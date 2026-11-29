// Drizzle schema for the Video Library space.
//
// Two tables: `categories` (user-created shelves like Communication,
// Productivity, AI) and `videos` (one row per saved link). A video belongs
// to at most one category; deleting a category un-shelves its videos rather
// than deleting them. Thumbnails fetched at save time live in ctx.blobs;
// only the blob key is stored here.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Palette key, one of: rust, ochre, forest, slate, plum, teal. */
  color: text("color").notNull().default("rust"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const videos = sqliteTable("videos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  url: text("url").notNull(),
  title: text("title").notNull(),
  author: text("author"),
  /** Display label for the source: "YouTube", "Vimeo", or the hostname. */
  platform: text("platform").notNull(),
  categoryId: integer("category_id").references(() => categories.id),
  /** JSON-encoded array of free-form tag strings. */
  tags: text("tags").notNull().default("[]"),
  notes: text("notes"),
  thumbnailBlobKey: text("thumbnail_blob_key"),
  /** iframe src for YouTube/Vimeo embeds; null for other hosts. */
  embedUrl: text("embed_url"),
  watched: integer("watched", { mode: "boolean" }).notNull().default(false),
  favorite: integer("favorite", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
