import type { BoardSample, RankedItem, Card } from "@aihot/backend/publication/creator";
import { beijingDay } from "@aihot/contracts/time";

const minute = 60_000;
const maxGap = 24 * 60 * minute;
export const limit = 10;
const terms = /(?<![a-z])AI(?![a-z])|AIGC|人工智能|大模型|机器人|GPT|OpenAI|豆包|千问|通义|Gemini|Claude|Anthropic|DeepSeek|智能体|智谱|即梦|可灵|Kimi|ChatGLM|Midjourney|文心一言|Cursor|Codex|Sora|Grok|Seedance|NVIDIA|英伟达|算力芯片|机器学习|神经网络|具身智能/i;
export function relevant(item: Pick<RankedItem,"title">, selected = false) {
  // A contest tag alone says nothing about the subject of the video.
  const title = item.title.replace(/【[^【】]*AI[^【】]*(?:公开赛|创作赛|创作大赛)】/gi, "");
  const semantic = title === item.title && selected;
  if ((!semantic && !terms.test(title)) || /接单培训|招生中|返现|领券|加群领取|付费社群|效率直接翻倍/.test(title)) return false;
  if (/(?:网传|据传|疑似|或将|封号元凶[?？])/.test(title) && !/辟谣|澄清|核实|证伪/.test(title)) return false;
  // A hardware brand on a consumer graphics card is insufficient evidence of an AI story.
  return !/显卡|GeForce|[GR]TX\s*\d/i.test(title) || terms.test(title.replace(/英伟达|NVIDIA/gi, ""));
}

export function board(series: BoardSample[], now: number, selected: Card[] = []) {
  const current = series.find(s=>!s.failure);
  const failure = series[0]?.failure ?? null;
  const stale = !current || now-current.at > maxGap;
  const items = current?.items ?? [];
  const candidates = items.flatMap(item => {
    const card = selected.find(c=>c.id===item.id && c.title===item.title);
    if ((selected.length && !card) || !relevant(item,Boolean(card))) return [];
    const sources = [item, ...items.filter(v=>card?.related.includes(v.id))];
    const authors = new Map<string,number>();
    for (const v of sources) {
      if (v.author && v.speed != null) authors.set(v.author, Math.max(authors.get(v.author) ?? 0,v.speed));
    }
    const speed = authors.size ? [...authors.values()].reduce((a,b)=>a+b,0) : item.speed;
    const creators = new Set(sources.map(v=>v.author).filter(Boolean)).size;
    return [{item,card,sources,creators,speed}];
  });
  candidates.sort((a,b)=>(b.speed ?? -1)-(a.speed ?? -1) || b.creators-a.creators || a.item.rank-b.item.rank);
  const rows = candidates.slice(0,limit).map(({item,card,sources,creators,speed})=>{
    const history = [];
    for (const sample of series) {
      if (sample.failure) continue;
      const v=sample.items.find(x=>x.id===item.id);
      if (v) history.push({at:sample.at, rank:v.rank, heat:v.likes});
    }
    const first=history[0], past=history.at(-1)!;
    const minutes=Math.round((first.at-past.at)/minute);
    const comparable=!stale && !failure && minutes>0;
    const displayDate = (v: RankedItem) => v.publishedAt == null ? null : beijingDay(v.publishedAt);
    return {...item, title:card?.topic ?? item.title, video:true, creators, publishedDay:displayDate(item),
      sources:sources.map(v=>({...v,publishedDay:displayDate(v)})),
      speed:speed==null ? null : Math.round(speed*10)/10,
      heat:item.likes == null ? "—" : item.likes+"赞", url:"https://www.douyin.com/video/"+item.id,
      history:history.reverse(), minutes,
      heatDelta:comparable && first.heat!=null && past.heat!=null ? first.heat-past.heat : null,
      delta:comparable ? past.rank-first.rank : null};
  });
  return { at:current?.at ?? null, attempted:series[0]?.at ?? null, stale, failure,
    total:items.length, keywords:[...new Set(items.flatMap(i=>i.keywords))], rows };
}
