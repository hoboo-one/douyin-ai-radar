/// <reference lib="dom" />
import type { Browser, Page } from "playwright";
import { collectionEnabled, config } from "@aihot/backend/config";
import { sql } from "@aihot/backend/db";
import type { RankedItem } from "@aihot/backend/publication/creator";
import { heatValue } from "./board.ts";

export function validate(rows: RankedItem[]) {
  if (rows.length !== 50 || new Set(rows.map(r => r.id)).size !== rows.length ||
      !rows.every((r, i) => r.rank === i + 1 && r.title && /^\d+$/.test(r.id) && heatValue(r.heat) != null)) {
    throw new Error("抖音热榜缺项或格式变化");
  }
}

export function parseDouyin(raw: { title: string; id: string; text: string }[]) {
  const rows: RankedItem[] = [];
  for (const { title, id, text } of raw) {
    const lines = text.trim().split(/\r?\n/);
    const heat = lines.at(-1)!;
    if (!heat.endsWith("热度")) continue;
    const rank = rows.length + 1;
    // Medals replace the first three numerals. The unnumbered pinned topic has no heat field.
    if ((rank > 3 || /^\d+$/.test(lines[0]) && lines.length > 2) && lines[0] !== String(rank)) throw new Error("榜位不连续");
    rows.push({ title, id, rank, heat });
  }
  return rows;
}

async function douyin(page: Page) {
  const links = page.locator('li a[href*="/hot/"]');
  await links.nth(49).waitFor({ state: "attached", timeout: 15000 });
  return parseDouyin(await links.evaluateAll(els => els.map(el => {
    const a = el as HTMLAnchorElement;
    return { title: a.innerText.trim(), id: a.pathname.split("/")[2], text: a.closest("li")!.innerText };
  })));
}

async function collectOne(browser: Browser) {
  const page = await browser.newPage({ locale: "zh-CN" });
  await page.goto("https://www.douyin.com/hot", { waitUntil: "domcontentloaded", timeout: 25000 });
  const items = await douyin(page);
  validate(items);
  await sql`INSERT INTO creator_samples(platform, observed_at, items) VALUES ('douyin', now(), ${sql.json(items)})`;
  return { topics: items.length };
}

export function chartsEnabled() {
  return process.platform === "win32" && collectionEnabled() && process.env.CREATOR_CHARTS_ENABLED === "true"
    && !/_(test|ci)$/.test(new URL(config.databaseUrl).pathname);
}

export async function collectCharts() {
  if (!chartsEnabled()) return { skipped: true };
  const { chromium } = await import("playwright");
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
    return await collectOne(browser);
  } catch (e) {
    await sql`INSERT INTO creator_samples(platform, observed_at, items, failure)
      VALUES ('douyin', now(), '[]', '未能读取完整抖音热榜')`;
    throw e;
  } finally {
    await browser?.close();
  }
}
