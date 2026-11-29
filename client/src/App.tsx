import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Library = ApiResponse<typeof api, "getLibrary">;
type Video = Library["videos"][number];
type Category = Library["categories"][number];
type Preview = ApiResponse<typeof api, "previewLink">;

const CATEGORY_COLORS: Record<string, string> = {
  rust: "#c05621",
  ochre: "#a8741a",
  forest: "#5b7553",
  slate: "#4a6785",
  plum: "#7a5270",
  teal: "#2f6f6a",
};
const COLOR_KEYS = Object.keys(CATEGORY_COLORS);

function colorOf(cat: Category | undefined): string {
  return (cat && CATEGORY_COLORS[cat.color]) || "#8a8175";
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function looksLikeUrl(s: string): boolean {
  const t = s.trim();
  return t.length >= 8 && t.includes(".") && !t.includes(" ");
}

function splitTags(input: string): string[] {
  return input.split(",").map((t) => t.trim()).filter(Boolean);
}

// ---------- small icons ----------

function PlayIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4 2.5v11l9-5.5-9-5.5z" />
    </svg>
  );
}

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5z" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M2.5 8.5l3.5 3.5 7-8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---------- category chip ----------

function CategoryChip({ category, small }: { category: Category; small?: boolean }) {
  const c = colorOf(category);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${small ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-xs"}`}
      style={{ color: c, borderColor: `${c}66`, backgroundColor: `${c}14` }}
    >
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c }} aria-hidden="true" />
      {category.name}
    </span>
  );
}

function ColorSwatches({ value, onChange, label }: { value: string; onChange: (c: string) => void; label: string }) {
  return (
    <div className="flex items-center gap-2" role="radiogroup" aria-label={label}>
      {COLOR_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          aria-label={`${label}: ${key}`}
          onClick={() => onChange(key)}
          className="h-7 w-7 rounded-full border-2"
          style={{
            backgroundColor: CATEGORY_COLORS[key],
            borderColor: value === key ? "var(--text)" : "transparent",
          }}
        />
      ))}
    </div>
  );
}

// ---------- add-video form ----------

function AddVideoForm({ categories }: { categories: Category[] }) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["library"] });

  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [tagsInput, setTagsInput] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatColor, setNewCatColor] = useState("rust");
  const [newCatError, setNewCatError] = useState<string | null>(null);

  const previewMutation = useMutation({
    mutationFn: (u: string) => api.previewLink({ url: u }),
    onSuccess: (data) => {
      setPreview(data);
      setPreviewFailed(false);
      if (!titleTouched && data.title) setTitle(data.title);
    },
    onError: () => {
      setPreview(null);
      setPreviewFailed(true);
    },
  });
  const previewMutate = previewMutation.mutate;
  const lastPreviewed = useRef("");

  useEffect(() => {
    const t = url.trim();
    if (!looksLikeUrl(t) || t === lastPreviewed.current) return;
    const handle = setTimeout(() => {
      lastPreviewed.current = t;
      previewMutate(t);
    }, 600);
    return () => clearTimeout(handle);
  }, [url, previewMutate]);

  const addCategoryMutation = useMutation({
    mutationFn: async () => await api.addCategory({ name: newCatName.trim(), color: newCatColor as never }),
    onSuccess: (data) => {
      invalidate();
      setCategoryId(data.id);
      setNewCatOpen(false);
      setNewCatName("");
      setNewCatError(null);
    },
    onError: (e) => setNewCatError(e instanceof Error ? e.message : "Couldn't create that category."),
  });

  const addVideoMutation = useMutation({
    mutationFn: async () =>
      await api.addVideo({
        url: url.trim(),
        title: title.trim() || undefined,
        categoryId,
        tags: splitTags(tagsInput),
        notes: notes.trim() || undefined,
      }),
    onSuccess: () => {
      invalidate();
      setUrl("");
      setPreview(null);
      setTitle("");
      setTitleTouched(false);
      setTagsInput("");
      setNotes("");
      setFormError(null);
      lastPreviewed.current = "";
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 3000);
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Couldn't save that video."),
  });

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setUrl(text);
    } catch {
      // clipboard unavailable — the field is right there to paste into manually
    }
  };

  const showDetails = url.trim().length > 0;

  return (
    <section aria-label="Save a video" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
      <h2 className="font-display text-2xl font-semibold text-[var(--text)]">Save a video</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        Paste a link from YouTube, Vimeo, or anywhere else — the title fills in on its own.
      </p>

      <div className="mt-4 flex gap-2">
        <input
          {...FIELDS.addVideo.url}
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="Paste a video link…"
          aria-label="Video link"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setFormError(null);
          }}
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
        />
        <button
          type="button"
          onClick={pasteFromClipboard}
          className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-sm font-medium text-[var(--text)]"
        >
          Paste
        </button>
      </div>

      {showDetails && (
        <div className="mt-4 space-y-4">
          {previewMutation.isPending && <p className="text-sm text-[var(--dim)]">Looking up that link…</p>}

          {preview && (
            <div className="flex gap-3">
              {preview.thumbnailUrl && (
                <img
                  src={preview.thumbnailUrl}
                  alt=""
                  className="h-16 w-28 shrink-0 rounded-md object-cover"
                  loading="lazy"
                />
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text)]">
                  {preview.title ?? "Couldn't read this one automatically"}
                </p>
                <p className="text-xs text-[var(--dim)]">
                  {[preview.author, preview.platform].filter(Boolean).join(" · ")}
                </p>
              </div>
            </div>
          )}

          {previewFailed && (
            <p className="text-sm text-[var(--dim)]">
              Couldn't look that link up — you can still save it with your own title below.
            </p>
          )}

          <div>
            <label htmlFor="add-title" className="text-sm font-medium text-[var(--text)]">
              Title
            </label>
            <input
              {...FIELDS.addVideo.title}
              id="add-title"
              type="text"
              placeholder={preview?.title ? "" : "Type the video's title"}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleTouched(true);
              }}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
            />
          </div>

          <div>
            <span className="text-sm font-medium text-[var(--text)]">Category</span>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={categoryId === null}
                onClick={() => setCategoryId(null)}
                className={`rounded-full border px-3 py-1.5 text-sm ${categoryId === null ? "border-[var(--text)] bg-[var(--surface-alt)] font-medium text-[var(--text)]" : "border-[var(--border)] text-[var(--dim)]"}`}
              >
                No category
              </button>
              {categories.map((c) => {
                const col = colorOf(c);
                const active = categoryId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategoryId(active ? null : c.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm"
                    style={{
                      color: col,
                      borderColor: active ? col : `${col}66`,
                      backgroundColor: active ? `${col}1f` : `${col}0d`,
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col }} aria-hidden="true" />
                    {c.name}
                  </button>
                );
              })}
              <button
                type="button"
                aria-expanded={newCatOpen}
                onClick={() => setNewCatOpen((v) => !v)}
                className="rounded-full border border-dashed border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)]"
              >
                + New category
              </button>
            </div>

            {newCatOpen && (
              <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
                <input
                  {...FIELDS.addCategory.name}
                  type="text"
                  placeholder="Category name"
                  aria-label="New category name"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
                />
                <div className="mt-2 flex items-center justify-between gap-2">
                  <ColorSwatches value={newCatColor} onChange={setNewCatColor} label="New category color" />
                  <button
                    type="button"
                    disabled={!newCatName.trim() || addCategoryMutation.isPending}
                    onClick={() => addCategoryMutation.mutate()}
                    className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
                {newCatError && <p className="mt-2 text-sm text-[var(--accent)]">{newCatError}</p>}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="add-tags" className="text-sm font-medium text-[var(--text)]">
              Tags <span className="font-normal text-[var(--dim)]">(optional, separate with commas)</span>
            </label>
            <input
              id="add-tags"
              type="text"
              placeholder="e.g. storytelling, interviews, deep work"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
            />
          </div>

          <div>
            <label htmlFor="add-notes" className="text-sm font-medium text-[var(--text)]">
              Notes <span className="font-normal text-[var(--dim)]">(optional)</span>
            </label>
            <textarea
              {...FIELDS.addVideo.notes}
              id="add-notes"
              rows={2}
              placeholder="Why is this worth coming back to?"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
            />
          </div>

          {formError && (
            <p role="alert" className="text-sm font-medium text-[var(--accent)]">
              {formError}
            </p>
          )}

          <button
            type="button"
            disabled={!url.trim() || addVideoMutation.isPending}
            onClick={() => addVideoMutation.mutate()}
            className="w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-base font-semibold text-white disabled:opacity-50 sm:w-auto sm:px-6"
          >
            {addVideoMutation.isPending ? "Saving…" : "Save to library"}
          </button>
        </div>
      )}

      {justSaved && !showDetails && (
        <p className="mt-3 text-sm font-medium text-[var(--sage)]">Saved — it's on the shelf below.</p>
      )}
    </section>
  );
}

// ---------- video card ----------

function VideoCard({
  video,
  category,
  onOpen,
  onEdit,
}: {
  video: Video;
  category: Category | undefined;
  onOpen: (v: Video) => void;
  onEdit: (v: Video) => void;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["library"] });
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const toggle = useMutation({
    mutationFn: async (patch: { watched?: boolean; favorite?: boolean }) =>
      await api.updateVideo({ id: video.id, ...patch }),
    onSuccess: invalidate,
    onError: () => {},
  });
  const remove = useMutation({
    mutationFn: async () => await api.deleteVideo({ id: video.id }),
    onSuccess: invalidate,
    onError: () => setConfirmingDelete(false),
  });

  return (
    <article className="flex flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
      <button
        type="button"
        onClick={() => onOpen(video)}
        aria-label={`Watch ${video.title}`}
        className="relative block aspect-video w-full bg-[var(--surface-alt)] text-left"
      >
        {video.thumbnailUrl ? (
          <img src={video.thumbnailUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center">
            <span className="font-display text-lg font-semibold text-[var(--dim)]">{video.platform}</span>
            <span className="line-clamp-2 text-sm text-[var(--dim)]">{video.title}</span>
          </span>
        )}
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white">
            <PlayIcon />
          </span>
        </span>
        {video.watched && (
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-[var(--sage)] px-2 py-0.5 text-xs font-medium text-white">
            <CheckIcon /> Watched
          </span>
        )}
      </button>

      <div className="flex flex-1 flex-col p-3.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-lg font-semibold leading-snug text-[var(--text)]">
            {video.title}
          </h3>
          <button
            type="button"
            aria-label={video.favorite ? `Remove ${video.title} from favorites` : `Mark ${video.title} as favorite`}
            aria-pressed={video.favorite}
            onClick={() => toggle.mutate({ favorite: !video.favorite })}
            className={`shrink-0 p-1 ${video.favorite ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}
          >
            <StarIcon filled={video.favorite} />
          </button>
        </div>

        <p className="mt-0.5 text-xs text-[var(--dim)]">
          {[video.author, video.platform, `Saved ${fmtDate(video.created_at)}`].filter(Boolean).join(" · ")}
        </p>

        {(category || video.tags.length > 0) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {category && <CategoryChip category={category} small />}
            {video.tags.map((t) => (
              <span key={t} className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs text-[var(--dim)]">
                #{t}
              </span>
            ))}
          </div>
        )}

        {video.notes && <p className="mt-2 line-clamp-2 text-sm text-[var(--dim)]">{video.notes}</p>}

        <div className="mt-auto flex flex-wrap items-center gap-1 pt-3">
          <button
            type="button"
            onClick={() => onOpen(video)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-white"
          >
            <PlayIcon /> Watch
          </button>
          <button
            type="button"
            aria-pressed={video.watched}
            onClick={() => toggle.mutate({ watched: !video.watched })}
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--text)]"
          >
            {video.watched ? "Mark unwatched" : "Mark watched"}
          </button>
          <button
            type="button"
            onClick={() => onEdit(video)}
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--text)]"
          >
            Edit
          </button>
          {confirmingDelete ? (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => remove.mutate()}
                disabled={remove.isPending}
                className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
              >
                Confirm delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--text)]"
              >
                Keep
              </button>
            </span>
          ) : (
            <button
              type="button"
              aria-label={`Delete ${video.title}`}
              onClick={() => setConfirmingDelete(true)}
              className="rounded-lg px-2.5 py-1.5 text-sm text-[var(--dim)]"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

// ---------- detail / watch view ----------

function VideoDetail({
  video,
  category,
  onClose,
  onEdit,
}: {
  video: Video;
  category: Category | undefined;
  onClose: () => void;
  onEdit: (v: Video) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label={video.title}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 pb-safe sm:rounded-2xl sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-2xl font-semibold leading-snug text-[var(--text)]">{video.title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--text)]"
          >
            Close
          </button>
        </div>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {[video.author, video.platform, `Saved ${fmtDate(video.created_at)}`].filter(Boolean).join(" · ")}
        </p>

        <div className="mt-4 overflow-hidden rounded-lg bg-black">
          {video.embedUrl ? (
            <div className="aspect-video w-full">
              <iframe
                src={video.embedUrl}
                title={video.title}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          ) : video.thumbnailUrl ? (
            <img src={video.thumbnailUrl} alt="" className="aspect-video w-full object-cover" />
          ) : null}
        </div>

        {(category || video.tags.length > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {category && <CategoryChip category={category} />}
            {video.tags.map((t) => (
              <span key={t} className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs text-[var(--dim)]">
                #{t}
              </span>
            ))}
          </div>
        )}

        {video.notes && <p className="mt-3 whitespace-pre-wrap text-base text-[var(--text)]">{video.notes}</p>}

        <div className="mt-5 flex flex-wrap gap-2">
          <a
            href={video.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
          >
            Open on {video.platform} ↗
          </a>
          <button
            type="button"
            onClick={() => onEdit(video)}
            className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm text-[var(--text)]"
          >
            Edit details
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- edit video ----------

function EditVideoForm({
  video,
  categories,
  onClose,
}: {
  video: Video;
  categories: Category[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(video.title);
  const [categoryId, setCategoryId] = useState<number | null>(video.categoryId);
  const [tagsInput, setTagsInput] = useState(video.tags.join(", "));
  const [notes, setNotes] = useState(video.notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () =>
      await api.updateVideo({
        id: video.id,
        title: title.trim(),
        categoryId,
        tags: splitTags(tagsInput),
        notes: notes.trim() ? notes.trim() : null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["library"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't save those changes."),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label={`Edit ${video.title}`}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 pb-safe sm:rounded-2xl sm:p-5">
        <h3 className="font-display text-2xl font-semibold text-[var(--text)]">Edit video</h3>

        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="edit-title" className="text-sm font-medium text-[var(--text)]">Title</label>
            <input
              {...FIELDS.updateVideo.title}
              id="edit-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)]"
            />
          </div>

          <div>
            <span className="text-sm font-medium text-[var(--text)]">Category</span>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={categoryId === null}
                onClick={() => setCategoryId(null)}
                className={`rounded-full border px-3 py-1.5 text-sm ${categoryId === null ? "border-[var(--text)] bg-[var(--surface-alt)] font-medium text-[var(--text)]" : "border-[var(--border)] text-[var(--dim)]"}`}
              >
                No category
              </button>
              {categories.map((c) => {
                const col = colorOf(c);
                const active = categoryId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategoryId(active ? null : c.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm"
                    style={{
                      color: col,
                      borderColor: active ? col : `${col}66`,
                      backgroundColor: active ? `${col}1f` : `${col}0d`,
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: col }} aria-hidden="true" />
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="edit-tags" className="text-sm font-medium text-[var(--text)]">
              Tags <span className="font-normal text-[var(--dim)]">(separate with commas)</span>
            </label>
            <input
              id="edit-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)]"
            />
          </div>

          <div>
            <label htmlFor="edit-notes" className="text-sm font-medium text-[var(--text)]">Notes</label>
            <textarea
              {...FIELDS.updateVideo.notes}
              id="edit-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)]"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm font-medium text-[var(--accent)]">{error}</p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!title.trim() || save.isPending}
              onClick={() => save.mutate()}
              className="rounded-lg bg-[var(--accent)] px-5 py-2 text-base font-semibold text-white disabled:opacity-50"
            >
              {save.isPending ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border)] px-4 py-2 text-base text-[var(--text)]"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- category manager ----------

function CategoryRow({ category }: { category: Category }) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["library"] });
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const update = useMutation({
    mutationFn: async () => await api.updateCategory({ id: category.id, name: name.trim(), color: color as never }),
    onSuccess: () => {
      invalidate();
      setEditing(false);
      setError(null);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't update that category."),
  });
  const remove = useMutation({
    mutationFn: async () => await api.deleteCategory({ id: category.id }),
    onSuccess: invalidate,
    onError: () => setConfirmingDelete(false),
  });

  if (!editing) {
    return (
      <li className="flex items-center gap-3 py-2.5">
        <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ backgroundColor: colorOf(category) }} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-base text-[var(--text)]">{category.name}</span>
        <span className="text-sm text-[var(--dim)]">
          {category.videoCount} {category.videoCount === 1 ? "video" : "videos"}
        </span>
        <button
          type="button"
          onClick={() => {
            setName(category.name);
            setColor(category.color);
            setEditing(true);
          }}
          className="rounded-lg border border-[var(--border)] px-3 py-1 text-sm text-[var(--text)]"
        >
          Edit
        </button>
        {confirmingDelete ? (
          <span className="inline-flex gap-1">
            <button
              type="button"
              onClick={() => remove.mutate()}
              disabled={remove.isPending}
              className="rounded-lg bg-red-700 px-3 py-1 text-sm font-medium text-white disabled:opacity-50"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="rounded-lg border border-[var(--border)] px-3 py-1 text-sm text-[var(--text)]"
            >
              Keep
            </button>
          </span>
        ) : (
          <button
            type="button"
            aria-label={`Delete category ${category.name}`}
            onClick={() => setConfirmingDelete(true)}
            className="rounded-lg px-2 py-1 text-sm text-[var(--dim)]"
          >
            Delete
          </button>
        )}
      </li>
    );
  }

  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          {...FIELDS.updateCategory.name}
          type="text"
          aria-label="Category name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)]"
        />
        <ColorSwatches value={color} onChange={setColor} label={`Color for ${category.name}`} />
      </div>
      {error && <p className="mt-1.5 text-sm text-[var(--accent)]">{error}</p>}
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={!name.trim() || update.isPending}
          onClick={() => update.mutate()}
          className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--text)]"
        >
          Cancel
        </button>
      </div>
    </li>
  );
}

function CategoryManager({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [color, setColor] = useState("rust");
  const [error, setError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: async () => await api.addCategory({ name: name.trim(), color: color as never }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["library"] });
      setName("");
      setError(null);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't create that category."),
  });

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label="Manage categories">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 pb-safe sm:rounded-2xl sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-2xl font-semibold text-[var(--text)]">Categories</h3>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              Deleting a category keeps its videos — they just become uncategorized.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close category manager"
            className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--text)]"
          >
            Done
          </button>
        </div>

        <ul className="mt-2 divide-y divide-[var(--border)]">
          {categories.map((c) => (
            <CategoryRow key={c.id} category={c} />
          ))}
        </ul>
        {categories.length === 0 && (
          <p className="py-3 text-sm text-[var(--dim)]">No categories yet — add your first one below.</p>
        )}

        <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
          <span className="text-sm font-medium text-[var(--text)]">New category</span>
          <input
            {...FIELDS.addCategory.name}
            type="text"
            placeholder="Category name"
            aria-label="New category name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <ColorSwatches value={color} onChange={setColor} label="New category color" />
            <button
              type="button"
              disabled={!name.trim() || add.isPending}
              onClick={() => add.mutate()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              Add
            </button>
          </div>
          {error && <p className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
        </div>
      </div>
    </div>
  );
}

// ---------- main app ----------

type Filter =
  | { kind: "all" }
  | { kind: "favorites" }
  | { kind: "uncategorized" }
  | { kind: "category"; id: number };

type Sort = "newest" | "oldest" | "title";

export function App() {
  const library = useQuery({ queryKey: ["library"], queryFn: () => api.getLibrary({}) });
  const categories = useMemo(() => library.data?.categories ?? [], [library.data]);
  const videos = useMemo(() => library.data?.videos ?? [], [library.data]);
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const [filter, setFilter] = useState<Filter>({ kind: "all" });
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [detailId, setDetailId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [managingCats, setManagingCats] = useState(false);

  const detailVideo = detailId != null ? videos.find((v) => v.id === detailId) ?? null : null;
  const editingVideo = editingId != null ? videos.find((v) => v.id === editingId) ?? null : null;

  const visible = useMemo(() => {
    let list = videos;
    if (filter.kind === "favorites") list = list.filter((v) => v.favorite);
    else if (filter.kind === "uncategorized") list = list.filter((v) => v.categoryId == null);
    else if (filter.kind === "category") list = list.filter((v) => v.categoryId === filter.id);

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((v) => {
        const catName = v.categoryId != null ? categoryById.get(v.categoryId)?.name ?? "" : "";
        return [v.title, v.author ?? "", v.platform, v.notes ?? "", catName, ...v.tags]
          .join(" ")
          .toLowerCase()
          .includes(q);
      });
    }

    const sorted = [...list];
    if (sort === "oldest") sorted.reverse();
    else if (sort === "title") sorted.sort((a, b) => a.title.localeCompare(b.title));
    return sorted;
  }, [videos, filter, search, sort, categoryById]);

  const filterChip = (
    label: string,
    active: boolean,
    onClick: () => void,
    color?: string,
  ) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm"
      style={
        color
          ? {
              color,
              borderColor: active ? color : `${color}66`,
              backgroundColor: active ? `${color}1f` : `${color}0d`,
              fontWeight: active ? 600 : 400,
            }
          : {
              color: "var(--text)",
              borderColor: active ? "var(--text)" : "var(--border)",
              backgroundColor: active ? "var(--surface-alt)" : "var(--surface)",
              fontWeight: active ? 600 : 400,
            }
      }
    >
      {color && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />}
      {label}
    </button>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-5xl px-4 pb-10 pt-4 sm:px-6">
        <AddVideoForm categories={categories} />

        {/* filter bar */}
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <input
            type="search"
            aria-label="Search your library"
            placeholder="Search titles, tags, notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full min-w-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)] sm:w-auto sm:max-w-xs sm:flex-1"
          />
          <div className="flex items-center gap-2">
            <select
              aria-label="Sort videos"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)]"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="title">Title A–Z</option>
            </select>
            <button
              type="button"
              onClick={() => setManagingCats(true)}
              className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--text)]"
            >
              Manage categories
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
          {filterChip(`All · ${videos.length}`, filter.kind === "all", () => setFilter({ kind: "all" }))}
          {filterChip("★ Favorites", filter.kind === "favorites", () => setFilter({ kind: "favorites" }))}
          {categories.map((c) =>
            filterChip(
              `${c.name} · ${c.videoCount}`,
              filter.kind === "category" && filter.id === c.id,
              () => setFilter({ kind: "category", id: c.id }),
              colorOf(c),
            ),
          )}
          {filterChip("Uncategorized", filter.kind === "uncategorized", () => setFilter({ kind: "uncategorized" }))}
        </div>

        {/* library */}
        <section aria-label="Your videos" className="mt-5">
          {library.isPending && <p className="py-10 text-center text-[var(--dim)]">Loading your library…</p>}
          {library.isError && (
            <div className="py-10 text-center">
              <p className="text-[var(--text)]">Your library didn't load.</p>
              <button
                type="button"
                onClick={() => library.refetch()}
                className="mt-3 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
              >
                Try again
              </button>
            </div>
          )}

          {library.isSuccess && videos.length === 0 && (
            <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
              <p className="font-display text-2xl font-semibold text-[var(--text)]">Your shelves are empty — for now</p>
              <p className="mx-auto mt-2 max-w-md text-sm text-[var(--dim)]">
                Next time a video is worth remembering, paste its link above, pick a category like
                Communication, Productivity, or AI, and it'll be waiting here when you want it again.
              </p>
            </div>
          )}

          {library.isSuccess && videos.length > 0 && visible.length === 0 && (
            <p className="py-10 text-center text-[var(--dim)]">
              Nothing matches that filter. Try a different category or clear the search.
            </p>
          )}

          {visible.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((v) => (
                <VideoCard
                  key={v.id}
                  video={v}
                  category={v.categoryId != null ? categoryById.get(v.categoryId) : undefined}
                  onOpen={(vid) => setDetailId(vid.id)}
                  onEdit={(vid) => setEditingId(vid.id)}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      {detailVideo && (
        <VideoDetail
          video={detailVideo}
          category={detailVideo.categoryId != null ? categoryById.get(detailVideo.categoryId) : undefined}
          onClose={() => setDetailId(null)}
          onEdit={(v) => {
            setDetailId(null);
            setEditingId(v.id);
          }}
        />
      )}
      {editingVideo && (
        <EditVideoForm
          video={editingVideo}
          categories={categories}
          onClose={() => setEditingId(null)}
        />
      )}
      {managingCats && <CategoryManager categories={categories} onClose={() => setManagingCats(false)} />}
    </div>
  );
}
