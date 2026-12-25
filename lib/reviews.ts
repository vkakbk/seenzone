import "server-only";
import type { MediaType } from "./filters";
import { getViewer, userClient } from "./supabase";

export type Review = {
  id: number; username: string; colour: number; picture: string | null; body: string; spoiler: boolean; created_at: string; edited: boolean;
  score: number | null; frozen: boolean; my_vote: number; mine: boolean; rating: number | null; total: number;
};
export type MyReview = { id: number; body: string; spoiler: boolean; spoiler_locked: boolean; status: "visible" | "held" | "removed"; deleted: boolean; created_at: string; edited_at: string | null };
export type ReviewSort = "top" | "new";
export const REVIEWS_PER_PAGE = 10;

export async function listReviews(type: MediaType, id: number, season: number | null, sort: ReviewSort, page: number): Promise<Review[]> {
  const db = await userClient();
  const { data, error } = await db.rpc("list_reviews", {
    p_type: type, p_tmdb_id: id, p_season: season, p_sort: sort, p_limit: REVIEWS_PER_PAGE, p_offset: (page - 1) * REVIEWS_PER_PAGE,
  });
  if (error) throw error;
  return data as Review[];
}

export async function myReview(type: MediaType, id: number, season: number | null): Promise<MyReview | null> {
  if (!(await getViewer())) return null;
  const db = await userClient();
  const { data, error } = await db.rpc("my_review", { p_type: type, p_tmdb_id: id, p_season: season });
  if (error) throw error;
  return (data as MyReview[])[0] ?? null;
}

export type QueueItem = {
  id: number; media_type: MediaType; tmdb_id: number; title: string; season_number: number | null; author: string; body: string;
  spoiler: boolean; status: "visible" | "held" | "removed"; hold_reason: string | null; deleted: boolean;
  reports: { reason: string; details: string | null }[]; frozen_at: string | null; spike_direction: number | null; spike_votes: number; spike_young: number;
};

export async function modQueue(removed: boolean): Promise<QueueItem[]> {
  const db = await userClient();
  const { data, error } = await db.rpc("mod_queue", { p_removed: removed });
  if (error) throw error;
  return data as QueueItem[];
}
