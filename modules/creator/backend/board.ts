import type { BoardSample, RankedItem } from "@aihot/backend/publication/creator";

const minute = 60_000;
export const interval = 30;
export const limit = 10;
const terms = /(?<![a-z])AI(?![a-z])|AIGC|人工智能|大模型|机器人|GPT|OpenAI|豆包|千问|通义|Gemini|Claude|Anthropic|DeepSeek|智能体|智谱|即梦|可灵|Kimi|ChatGLM|Midjourney|文心一言|Cursor|Codex|Sora|Grok|Seedance|NVIDIA|英伟达|算力芯片|机器学习|神经网络|具身智能/i;
export function relevant(item: RankedItem) {
  // A contest tag alone says nothing about the subject of the video.
  const title = item.title.replace(/【[^【】]*AI[^【】]*(?:公开赛|创作赛|创作大赛)】/gi, "");
  if (!terms.test(title) || /接单培训|招生中|返现|领券|加群领取|付费社群|效率直接翻倍/.test(title)) return false;
  if (/(?:网传|据传|疑似|或将|封号元凶[?？])/.test(title) && !/辟谣|澄清|核实|证伪/.test(title)) return false;
  // A hardware brand on a consumer graphics card is insufficient evidence of an AI story.
  return !/显卡|GeForce|[GR]TX\s*\d/i.test(title) || terms.test(title.replace(/英伟达|NVIDIA/gi, ""));
}

export function heatValue(text: string) {
  const match = text.match(/^(\d+(?:\.\d+)?)(万|亿)?热度$/);
  if (!match) return null;
  const value = Math.round(Number(match[1]) * (match[2] === "万" ? 10000 : match[2] === "亿" ? 1e8 : 1));
  return Number.isSafeInteger(value) ? value : null;
}

export function board(series: BoardSample[], now: number) {
  const current = series.find(s => !s.failure);
  const stale = !current || now - current.at > (interval + 10) * minute;
  const failure = series[0]?.failure ?? null;
  const rows = (current?.items ?? []).filter(relevant).map(item => {
    const history: { at: number; rank: number; heat: number | null }[] = [];
    // Stop at a missed sample, a failed read or a disappearance. A returning topic starts a new run.
    const available = series.slice(series.indexOf(current!));
    for (const sample of available) {
      if (sample.failure || (history.length && history.at(-1)!.at - sample.at > (interval + 10) * minute)) break;
      const match = sample.items.find(i => i.id === item.id);
      if (!match) break;
      history.push({ at: sample.at, rank: match.rank, heat: heatValue(match.heat) });
    }
    const first = history[0];
    const past = history.find(h => first.at - h.at >= 120 * minute) ?? history.at(-1)!;
    const elapsed = (first.at - past.at) / minute;
    const comparable = !stale && !failure && elapsed > 0;
    const heatDelta = comparable && first.heat != null && past.heat != null ? first.heat - past.heat : null;
    const older = available.slice(history.length).find(s => s.items.some(i => i.id === item.id));
    const prior = older ? { at: older.at, rank: older.items.find(i => i.id === item.id)!.rank } : null;
    const url = "https://www.douyin.com/hot/" + item.id + "/" + encodeURIComponent(item.title);
    return { ...item, url, prior, history: history.reverse(), delta: comparable ? past.rank - item.rank : null,
      minutes: Math.round(elapsed), heatDelta };
  }).sort((a,b) => (heatValue(b.heat) ?? 0) - (heatValue(a.heat) ?? 0) || a.rank - b.rank);
  return { at: current?.at ?? null, attempted: series[0]?.at ?? null, stale, failure,
    total: current?.items.length ?? 0, rows: rows.slice(0, limit) };
}

// Keep past peaks separate from the live board so they never enter the daily prompt.
export function pastPeaks(samples: BoardSample[], current: ReturnType<typeof board>) {
  if (current.stale || current.failure || current.rows.length >= limit) return [];
  const live = new Set(current.rows.map(x => x.id));
  const peaks = new Map<string, {item: RankedItem; at: number}>();
  for (const sample of samples) {
    if (sample.failure) continue;
    for (const item of sample.items) {
      if (live.has(item.id) || !relevant(item)) continue;
      const previous = peaks.get(item.id);
      if (!previous || heatValue(item.heat)! > heatValue(previous.item.heat)!) peaks.set(item.id, {item, at:sample.at});
    }
  }
  return [...peaks.values()].sort((a,b) => heatValue(b.item.heat)! - heatValue(a.item.heat)!)
    .slice(0, limit-current.rows.length).map(({item,at}) => ({
      ...board([{at,items:[item],failure:null}],at).rows[0], archived:true, peakAt:at
    }));
}
