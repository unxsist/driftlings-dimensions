import type {
  ClaimedResult, DeleteLevelResponse, LevelDetailResponse, LevelListResponse, LevelTab, LikeResponse, PlayResponse,
  PublishRequest, PublishResponse, ReportReason, ReportResponse, ThumbResponse, World,
} from "@driftlings/net";
import { SIM_VERSION } from "@driftlings/pathsim";
import { authed, maybeAuthed } from "./account";
import { apiBase } from "./client";

/** Community levels: browse, search, look closer, like, play, report, publish and tidy up. */

export interface ListQuery {
  tab?: LevelTab;
  /** Words to search titles, blurbs and authors for (or a level code). */
  q?: string;
  world?: World;
  /** `next` from the previous page. */
  cursor?: string | null;
}

/** A page of level cards. The "mine" tab needs an account; the others don't. */
export function listLevels(query: ListQuery = {}, signal?: AbortSignal): Promise<LevelListResponse> {
  const q = new URLSearchParams();
  if (query.tab) q.set("tab", query.tab);
  if (query.q?.trim()) q.set("q", query.q.trim());
  if (query.world) q.set("world", query.world);
  if (query.cursor) q.set("cursor", query.cursor);
  const path = `/api/levels?${q.toString()}`;
  return (query.tab === "mine" ? authed : maybeAuthed)<LevelListResponse>("GET", path, undefined, { signal });
}

/** Search every live level (a shortcut for `listLevels({ q })`). */
export const searchLevels = (q: string, query: Omit<ListQuery, "q"> = {}, signal?: AbortSignal) => listLevels({ ...query, q }, signal);

/** One level: its card, blurb, spec, compiled level, and the player's like and best. */
export const getLevel = (code: string) => maybeAuthed<LevelDetailResponse>("GET", `/api/levels/${encodeURIComponent(code)}`);

/** Like it, or take the like back. */
export const toggleLike = (code: string) => authed<LikeResponse>("POST", `/api/levels/${encodeURIComponent(code)}/like`);

/** Count a play (once a run ends, with whether it cleared). */
export const recordPlay = (code: string, cleared: boolean) => authed<PlayResponse>("POST", `/api/levels/${encodeURIComponent(code)}/play`, { cleared });

/** Tell the moderators something's wrong with a level. */
export const reportLevel = (code: string, reason: ReportReason, note?: string) =>
  authed<ReportResponse>("POST", `/api/levels/${encodeURIComponent(code)}/report`, note?.trim() ? { reason, note: note.trim() } : { reason });

/** Share a level: its spec and the author's clear (encoded with pathsim's `encodeReplay`). */
export function publishLevel(spec: unknown, replay: string, claimed: ClaimedResult): Promise<PublishResponse> {
  const body: PublishRequest = { spec, replay, claimed, simVersion: String(SIM_VERSION) };
  return authed<PublishResponse>("POST", "/api/levels", body);
}

/** Set a level's picture (a WebP or PNG, at most `LIMITS.thumbBytes`). */
export const uploadThumb = (code: string, image: Blob) =>
  authed<ThumbResponse>("PUT", `/api/levels/${encodeURIComponent(code)}/thumb`, undefined, { raw: image, type: image.type || "image/webp" });

/** Take a level down (its author, or a moderator). */
export const deleteLevel = (code: string) => authed<DeleteLevelResponse>("DELETE", `/api/levels/${encodeURIComponent(code)}`);

/** A thumbnail path from a card (`/api/thumbs/<key>`) as a URL the page can load. */
export const thumbSrc = (thumb: string | null): string | null => (thumb ? `${apiBase()}${thumb}` : null);

/** The share link for a level: `/l/<code>` on the API's host (absolute, for copying). */
export function shareUrl(code: string): string {
  const base = apiBase() || (typeof location !== "undefined" ? location.origin : "");
  return `${base}/l/${encodeURIComponent(code)}`;
}
