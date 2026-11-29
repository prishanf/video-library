DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'rust',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT,
  platform TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id),
  tags TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  thumbnail_blob_key TEXT,
  embed_url TEXT,
  watched INTEGER NOT NULL DEFAULT 0,
  favorite INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
