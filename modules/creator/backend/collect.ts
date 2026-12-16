/// <reference lib="dom" />
import path from "node:path";
import type { Page } from "playwright";
import { collectionEnabled, config } from "@aihot/backend/config";
import { sql } from "@aihot/backend/db";
import { addDays, beijingAt, beijingDate, isValidDate } from "@aihot/contracts/time";
import type { RankedItem, Video } from "@aihot/backend/publication/creator";

export const searchTerms = ["AI","人工智能","前沿科技","AI工具","AI视频","大模型","AI智能体","AI编程","具身智能","AI黑科技"];
const day = 86400000;
type RawVideo = {
  id: string; title: string; author: string; date: string;
  likes: string; comments?: string; shares?: string;
};

function metric(text = "") {
  const m = text.replace(/[,\s]/g,"").match(/^(?:点赞|赞|评论|分享|转发)?(\d+(?:\.\d+)?)(万|亿)?(?:点赞|赞|评论|分享|转发)?$/);
  if (!m) return null;
  const value = Math.round(Number(m[1]) * (m[2] === "万" ? 1e4 : m[2] === "亿" ? 1e8 : 1));
  return Number.isSafeInteger(value) ? value : null;
}

function publishTime(text: string, now: number) {
  if (text === "刚刚") return now;
  const relative = text.match(/^(\d+)(秒|分钟|小时|天|周|个月|年)前$/);
  if (relative) {
    const unit: Record<string,number> = {秒:1000,分钟:60000,小时:3600000,天:day,周:7*day,个月:30*day,年:365*day};
    return now - Number(relative[1]) * unit[relative[2]];
  }
  const today = beijingDate(now);
  const at = (date:string, hour="0", minute="00") => {
    if (!isValidDate(date) || Number(hour)>23 || Number(minute)>59) return null;
    return beijingAt(date,hour.padStart(2,"0")+":"+minute).getTime();
  };
  if (/^(今天|昨天|前天)/.test(text)) {
    const clock = text.match(/(\d{1,2}):(\d{2})/);
    const offset = text.startsWith("昨天") ? -1 : text.startsWith("前天") ? -2 : 0;
    return at(addDays(today,offset),clock?.[1],clock?.[2]);
  }
  const date = text.match(/^(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})日?(?:\s+(\d{1,2}):(\d\d))?$/);
  if (!date) return null;
  let year = Number(date[1] || today.slice(0,4));
  const md = date[2].padStart(2,"0")+"-"+date[3].padStart(2,"0");
  if (!date[1] && md>today.slice(5)) year--;
  return at(year+"-"+md,date[4],date[5]);
}

export function parseVideo(raw: RawVideo, keyword: string, now: number): Video | null {
  const title = raw.title.replace(/\s+/g," ").trim();
  if (!/^\d+$/.test(raw.id) || !title) return null;
  const publishedAt = publishTime(raw.date.trim(),now);
  if (publishedAt != null && (publishedAt > now || now - publishedAt > 7 * day)) return null;
  return {id:raw.id, title:title.slice(0,300), author:raw.author.replace(/^@/,"").trim().slice(0,80),
    publishedAt, keywords:[keyword], likes:metric(raw.likes), comments:metric(raw.comments), shares:metric(raw.shares)};
}

export function rankVideos(hits: Video[], now: number): RankedItem[] {
  const unique = new Map<string, Video>();
  for (const hit of hits) {
    const old = unique.get(hit.id);
    if (!old) unique.set(hit.id,{...hit,keywords:[...hit.keywords]});
    else {
      old.keywords = [...new Set([...old.keywords,...hit.keywords])];
      old.author ||= hit.author;
      old.publishedAt ??= hit.publishedAt;
      for (const field of ["likes","comments","shares"] as const) old[field] ??= hit[field];
    }
  }
  return [...unique.values()].map(v => {
    const total = (v.likes ?? 0) + (v.comments ?? 0) + (v.shares ?? 0);
    const speed = v.publishedAt == null || v.likes == null ? null :
      Math.round(total / Math.max(1,(now-v.publishedAt)/3600000) * 10)/10;
    return {...v,speed};
  }).sort((a,b)=>(b.speed ?? -1)-(a.speed ?? -1) || (b.likes ?? -1)-(a.likes ?? -1) ||
    (b.publishedAt ?? 0)-(a.publishedAt ?? 0)).map((v,i)=>({...v,rank:i+1}));
}

const cards = 'a[href*="/video/"],a[href*="modal_id="]';

// Use displayed search cards only. Never treat a duration, a date or a user ID as a like count.
export async function visibleVideos(page: Page): Promise<RawVideo[]> {
  return page.locator(cards).evaluateAll(links => {
    const results = new Map<string, RawVideo>();
    for (const link of links) {
      const a = link as HTMLAnchorElement;
      if (!a.getClientRects().length) continue;
      const url = new URL(a.href);
      if (url.origin !== "https://www.douyin.com") continue;
      const id = url.pathname.match(/^\/video\/(\d+)\/?$/)?.[1] ?? url.searchParams.get("modal_id");
      if (!id || !/^\d+$/.test(id)) continue;
      const box = a.closest<HTMLElement>('[data-e2e="search_video_item"],li,article') ?? a;
      const lines = box.innerText.split(/\n+/).map(s=>s.trim()).filter(Boolean);
      const datePattern = /(?:^|[\s·])((?:\d+)(?:秒|分钟|小时|天|周|个月|年)前|刚刚|(?:今天|昨天|前天)(?:\s+\d{1,2}:\d\d)?|(?:\d{4}[年./-])?\d{1,2}[月./-]\d{1,2}日?(?:\s+\d{1,2}:\d\d)?)$/;
      const date = lines.map(s=>s.match(datePattern)?.[1]).find(Boolean) ?? "";
      const read = (selector: string) => box.querySelector<HTMLElement>(selector)?.innerText?.trim() ?? "";
      const author = (read('a[href*="/user/"]') || lines.find(s=>s.startsWith("@")) || "").replace(datePattern,"").replace(/[\s·]+$/,"");
      const count = /^(?:点赞|赞)?[\d,]+(?:\.\d+)?[万亿]?(?:赞|点赞)?$/;
      const duration = /^(?:\d+:)?\d{1,2}:\d\d$/;
      const afterTime = lines.findIndex(s=>duration.test(s));
      const likes = read('[data-e2e*="like"],[data-e2e*="digg"]') ||
        lines.find(s=>count.test(s) && /赞/.test(s)) ||
        (afterTime >= 0 && count.test(lines[afterTime+1] || "") ? lines[afterTime+1] : "");
      const caption = read('[data-e2e="search-card-desc"],[data-e2e="video-desc"],h3');
      const title = caption || lines.filter(s=>s!==author && !s.startsWith("@") && !duration.test(s) &&
        !count.test(s) && !datePattern.test(s) && !/^(?:视频|收藏|分享|评论|点赞|广告|置顶|展开|已关注|关注|鸣谢|·)$/.test(s))
        .sort((a,b)=>b.length-a.length)[0] || a.querySelector("img")?.alt || "";
      if (!title || lines.includes("广告")) continue;
      const row = {id,title,author,date,likes,comments:read('[data-e2e*="comment-count"]'),shares:read('[data-e2e*="share-count"]')};
      if (!results.has(id) || likes) results.set(id,row);
    }
    return [...results.values()];
  });
}

export function chartsEnabled() {
  return process.platform === "win32" && collectionEnabled() && process.env.CREATOR_CHARTS_ENABLED === "true"
    && !/_(test|ci)$/.test(new URL(config.databaseUrl).pathname);
}

const verify = "请在专用 Edge 窗口完成抖音登录或验证，保持窗口打开。";
const noCards = "未读到可用的视频卡片，请检查抖音登录、验证提示和网络。";

async function search(page: Page, term: string, progress: (message:string)=>void) {
  await page.goto("https://www.douyin.com/search/"+encodeURIComponent(term)+"?type=video",
    {waitUntil:"domcontentloaded", timeout:25000});
  let gate = false;
  let deadline = Date.now()+15000;
  while (Date.now() < deadline) {
    if (page.isClosed()) throw new Error(noCards);
    const title = await page.title().catch(()=>"");
    const body = await page.locator("body").innerText({timeout:1000}).catch(()=>"");
    const verification = /验证码|安全验证/.test(title) || /请完成验证/.test(body);
    const blocked = verification || /登录后(?:查看|使用|搜索)|请先登录|扫码登录/.test(body);
    const onResults = () => {
      const url = new URL(page.url());
      return url.origin === "https://www.douyin.com" && decodeURIComponent(url.pathname).replace(/\/$/,"") === "/search/"+term;
    };
    if (!verification && onResults()) {
      const rows = await visibleVideos(page).catch(()=>[]);
      if (rows.length) {
        await page.waitForTimeout(800);
        if (onResults()) return (await visibleVideos(page)).slice(0,12);
      }
      if (!blocked && /暂无搜索结果|没有找到相关|未找到相关/.test(body)) return [];
    }
    if (!gate && blocked) {
      gate=true;
      progress(verify);
      deadline=Date.now()+120000;
    }
    await page.waitForTimeout(600);
  }
  throw new Error(gate ? "抖音登录或验证未完成，请重新点击采集并在 Edge 中完成验证。" : noCards);
}

export async function collectCharts(progress: (message:string)=>void) {
  if (!chartsEnabled()) throw new Error("当前环境未启用本机采集。");
  const {chromium} = await import("playwright");
  const hits: Video[] = [];
  let completed=0;
  let message="";
  let context;
  try {
    context = await chromium.launchPersistentContext(path.resolve(".data/creator-edge"),{
      channel:"msedge", headless:false, locale:"zh-CN", viewport:null,
    });
    const page = context.pages()[0] ?? await context.newPage();
    for (const term of searchTerms) {
      progress("搜索 "+(completed+1)+"/"+searchTerms.length+" · "+term);
      const rows = await search(page,term,progress);
      for (const row of rows) {
        const video = parseVideo(row,term,Date.now());
        if (video) hits.push(video);
      }
      completed++;
    }
  } catch (error) {
    message = !context ? "无法启动专用 Edge，请关闭占用此目录的窗口后重试。"
      : error instanceof Error && error.message.startsWith("抖音登录") ? error.message : noCards;
  } finally {
    await context?.close().catch(()=>{});
  }
  const at = Date.now();
  const items = rankVideos(hits,at);
  const failure = items.length ? null : message || "本轮搜索没有找到近 7 天内的可用视频。";
  await sql`INSERT INTO creator_samples(platform,observed_at,items,failure)
    VALUES ('douyin-search',${new Date(at)},${sql.json(items)},${failure})`;
  if (failure) throw new Error(failure);
  return {topics:items.length, at, completed, message};
}
