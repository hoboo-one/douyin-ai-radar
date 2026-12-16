import { sql } from "../db.ts";

export type Video = {
  id: string;
  title: string;
  author: string;
  keywords: string[];
  publishedAt: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
};
export type RankedItem = Video & { rank: number; speed: number | null };
export type BoardSample = { at: number; items: RankedItem[]; failure: string | null };
export type Card = {
  id: string; title: string; topic: string; related: string[];
  angle: string; demo: string; check: string;
};

export async function readCreatorBrief(at: number) {
  const [batch] = await sql<{ created_at: Date; cards: Card[] }[]>`
    SELECT b.created_at, b.cards FROM creator_briefs b JOIN receipts r ON r.id=b.receipt_id
    WHERE r.service='creator-codex' AND r.purpose='creator_search' AND r.request->>'at'=${String(at)}
    ORDER BY b.created_at DESC LIMIT 1`;
  return batch;
}

export async function readCreatorSamples(now: number): Promise<BoardSample[]> {
  const samples = await sql<{ observed_at: Date; items: RankedItem[]; failure: string | null }[]>`
    SELECT observed_at, items, failure FROM creator_samples
    WHERE platform = 'douyin-search' AND observed_at BETWEEN ${new Date(now - 24 * 3600_000)} AND ${new Date(now)}
    ORDER BY observed_at DESC`;
  return samples.map(({ observed_at, items, failure }) => ({ at: observed_at.getTime(), items, failure }));
}
