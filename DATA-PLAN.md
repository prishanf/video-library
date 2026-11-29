# Data Plan

## Context provenance
- `I can copy and paste the link and then I can also tag what type of videos that like a category of videos for example I watch communication related videos productivity related videos, AI related videos and so forth` (verbatim user request; defines the core workflow — paste a link, assign a category — and names the example categories Communication, Productivity, AI, which ship as one-tap starter category suggestions, not as saved user data)
- `Similar to speaking practice app` (verbatim user request; the sibling Speaking Practice app is the model — a personal practice/reference library the user builds up himself, so this library likewise starts empty and is entirely user-entered)
- `I want to actually have a library of different categories of videos that I can go back and refer` (verbatim user request; defines browsing by category and re-watching as the primary read path)

## Tested sources
### YouTube oEmbed
**Used by**: `previewLink` action (title/author/thumbnail auto-fill when a link is pasted)
**Test command**: `curl -s 'https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ&format=json'`
**Sample output**: `{"title":"Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)","author_name":"Rick Astley","thumbnail_url":"https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg","provider_name":"YouTube", ...}`
**Processing**: Called server-side with the user's pasted URL; returns title, channel/author, and thumbnail URL. On any failure (non-YouTube link, private video) the add form falls back to fully manual title entry — never blocks saving.

### Vimeo oEmbed
**Used by**: `previewLink` action (same auto-fill for Vimeo links)
**Test command**: `curl -s 'https://vimeo.com/api/oembed.json?url=https://vimeo.com/76979871'`
**Sample output**: `{"type":"video","provider_name":"Vimeo","title":"The New Vimeo Player (You Know, For Videos)","author_name":"Vimeo", ...}`
**Processing**: Same as YouTube; other hosts (TikTok, X, generic pages) save with a user-typed title and a platform label derived from the hostname.

### Thumbnail ownership
**Used by**: `addVideo` / `updateVideo` actions
**Processing**: When oEmbed returns a thumbnail URL, the server downloads the bytes once at save time and stores them via `ctx.blobs` (only the blob key is persisted on the video row). Cards render the owned blob copy, never the remote CDN URL. If the download fails, `thumbnail_blob_key` stays null and the card renders a clean platform-tinted placeholder with the title — no broken image.

## Long-term data behavior
- **Refresh policy**: None. All content is user-entered and changes only through the UI; no external feed, no scheduled refresh.
- **Growth**: One row per saved video and per category in `ctx.db`; thumbnails as blobs keyed per video. Lists are fetched in full (personal library scale) and filtered client-side for instant search/category switching.
- **Ordering**: Videos newest-saved first by default, with sort options (newest, oldest, title A–Z). Categories ordered by video count, then name.
- **Time semantics**: `created_at` is a creation instant rendered viewer-local as a relative/short date ("Saved Nov 12"). No event times or timezones involved.

## Rejected approaches
- **Tried**: Seeding the library with example videos in Communication/Productivity/AI so the page doesn't open empty
  **Why rejected**: The user never supplied specific videos; invented rows would be fake records presented as his library. The library starts empty with a guided empty state and one-tap starter categories (Communication, Productivity, AI — his own examples) that he can accept or ignore.
- **Tried**: Rendering oEmbed thumbnail URLs directly from the CDN
  **Why rejected**: Remote CDN URLs are not owned bytes and can break from the artifact origin; thumbnails are copied into blob storage at save time instead.
- **Tried**: Embedding an inline player for every card
  **Why rejected**: Heavy iframes for a whole library hurt phone scrolling; cards link out to the original video, with one inline YouTube/Vimeo embed only inside the detail view when tapped.
