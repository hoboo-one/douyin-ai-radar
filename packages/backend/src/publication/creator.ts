import { sql } from "../db.ts";

export type RankedItem = {
  id: string;
  rank: number;
  title: string;
  heat: string;
};
export type BoardSample = { at: number; items: RankedItem[]; failure: string | null };
type Card = Pick<RankedItem, "id" | "title"> & { platform: "douyin"; angle: string; demo: string; check: string };

export async function readCreatorBrief(now: number) {
  const [latest] = await sql<{ created_at: Date; cards: Card[] }[]>`
    SELECT created_at, jsonb_path_query_array(cards, '$[*] ? (@.platform == "douyin")') AS cards FROM creator_briefs
    WHERE created_at BETWEEN ${new Date(now - 24 * 3600_000)} AND ${new Date(now)}
    ORDER BY created_at DESC LIMIT 1`;
  return latest;
}

/** Only public chart fields. Collector errors carry a fixed status, never the page or browser logs. */
export async function readCreatorSamples(now: number): Promise<BoardSample[]> {
  const samples = await sql<{ observed_at: Date; items: RankedItem[]; failure: string | null }[]>`
    SELECT observed_at, items, failure FROM creator_samples
    WHERE platform = 'douyin' AND observed_at BETWEEN ${new Date(now - 24 * 3600_000)} AND ${new Date(now)}
    ORDER BY observed_at DESC`;
  return samples.map(({ observed_at, items, failure }) => ({ at: observed_at.getTime(), items, failure }));
}
