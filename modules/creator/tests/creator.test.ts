import test, { after } from "node:test";
import assert from "node:assert/strict";
import { closeDb, sql } from "@aihot/backend/db";
import { readCreatorBrief, readCreatorSamples, type BoardSample } from "@aihot/backend/publication/creator";
import { board, pastPeaks, relevant } from "../backend/board.ts";
import { chartsEnabled, parseDouyin, validate } from "../backend/collect.ts";
import { withinPlan } from "../backend/codex.ts";
import { makeBrief } from "../backend/brief.ts";

after(closeDb);
test("Codex requires available plan limits, no paid credits and a non-test worker", async () => {
  const ok = { primary: {usedPercent: 80}, secondary: {usedPercent: 94}, credits: {hasCredits:false} };
  assert.equal(withinPlan(ok), true);
  assert.equal(withinPlan({ ...ok, primary: {usedPercent:95} }), false);
  assert.equal(withinPlan({ ...ok, credits: {hasCredits:true} }), false);
  assert.equal(withinPlan({}), false);
  assert.deepEqual(await makeBrief(), { skipped: "disabled" });
});
const now = Date.parse("2026-05-03T09:00:00+08:00");
const sample = (age: number, rank: number, heat = "10.0万热度"): BoardSample => ({
  at: now - age * 60000, failure: null,
  items: [{ title: "AI 产品体验", rank, heat, id: "101" }],
});

test("filter incidental AI tags, hardware, promotions and speculation while retaining relevant reports", () => {
  const accepts = (title: string) => relevant({ ...sample(0, 1).items[0], title });
  for (const title of ["折叠手机测评【AI创造公开赛】", "英伟达的显卡1080ti", "Claude 封号元凶？", "千问让效率直接翻倍", "网传GPT将停服"]) {
    assert.equal(accepts(title), false, title);
  }
  for (const title of ["AI 短片实测【AI创造公开赛】", "英伟达显卡跑大模型", "网传GPT将停服？官方辟谣", "英伟达发布算力芯片"]) {
    assert.equal(accepts(title), true, title);
  }
});

test("order by displayed Douyin heat with the original rank as a tiebreaker", () => {
  const data = sample(0, 1, "999万热度");
  const topic = data.items[0];
  data.items.push({ ...topic, rank: 4, heat: "0.1亿热度", id:"104" },
    { ...topic, rank: 3, heat: "1000万热度", id:"103" },
    { ...topic, rank: 2, heat: "9000万热度", title:"春天到了", id:"102" });
  const {rows} = board([data], now);
  assert.deepEqual(rows.map(r => r.rank), [3,4,1]);
  assert.equal(rows[0].url, "https://www.douyin.com/hot/103/" + encodeURIComponent(topic.title));
  assert.equal(rows[0].heatDelta, null);
});

test("ten topics maximum, live first and only one peak for each departed topic", () => {
  const live = sample(0, 1);
  live.items = Array.from({length:12}, (_,i)=>({...live.items[0], id:String(i), rank:i+1, heat:(i+1)+"万热度"}));
  const full = board([live],now);
  assert.deepEqual(full.rows.map(x=>x.id), ["11","10","9","8","7","6","5","4","3","2"]);
  const one = sample(0,1);
  const old = sample(30,2,"50万热度");
  old.items[0].id = "202";
  const series = [one,old,{...old,at:now-3600000},live];
  const peaks = pastPeaks(series,board([one],now));
  assert.equal(peaks.length,9);
  assert.equal(peaks[0].peakAt,old.at);
  assert.equal(new Set(peaks.map(x=>x.id)).size,9);
  assert.ok(peaks.every(x=>x.archived && x.id!=="101"));
});

test("rank and heat can move in opposite directions, but stale comparisons stay empty", () => {
  const past = sample(120, 35);
  const run = [sample(0, 12, "9.8万热度"), sample(30, 15), sample(60, 20), sample(90, 32), past];
  const [topic] = board(run, now).rows;
  assert.equal(topic.heatDelta, -2000);
  assert.equal(topic.delta, 23);
  assert.equal(topic.history[0].at, past.at);
  const stale = board(run, now + 60 * 60000).rows[0];
  assert.equal(stale.delta, null);
  assert.equal(stale.heatDelta, null);
});

test("missing rounds, failures and leaving the chart interrupt rather than bridge a trend", () => {
  const current = sample(0, 5);
  const past = sample(60, 2);
  for (const gap of [[], [{ ...sample(30, 3), items: [] }], [{ ...sample(30, 3), failure: "不可用", items: [] }]]) {
    const [work] = board([current, ...gap, past], now).rows;
    assert.equal(work.delta, null);
    assert.equal(work.history.length, 1);
    assert.equal(work.prior?.rank, 2);
  }
  const b = board([{ ...current, items: [], failure: "不可用" }, sample(30, 2), past], now);
  assert.equal(b.failure, "不可用");
  assert.equal(b.rows[0].delta, null);
});

test("exclude the pinned topic and do not silently shift ranks on an incomplete chart", () => {
  const raw = Array.from({ length: 50 }, (_, i) => ({
    id: String(i+1), title: "AI 演示", text: (i < 3 ? "" : (i+1) + "\n") + "AI 演示\n50万热度",
  }));
  const items = parseDouyin([{ id: "0", title: "置顶", text: "置顶" }, ...raw]);
  validate(items);
  assert.throws(() => validate([{ ...items[0], heat: "未知热度" }, ...items.slice(1)]));
  assert.equal(items[0].id, "1");
  assert.throws(() => parseDouyin(raw.slice(1)));
  assert.throws(() => validate(items.slice(0, 49)));
  assert.throws(() => validate([...items.slice(0,49), { ...items[0], rank: 50 }]));
});

test("public read retains JSON arrays in PostgreSQL and the test worker cannot access live charts", async () => {
  assert.equal(chartsEnabled(), false);
  const data = sample(0, 5);
  await sql`INSERT INTO creator_samples (platform, observed_at, items) VALUES ('douyin', ${new Date(now)}, ${sql.json(data.items)})`;
  await sql`INSERT INTO creator_samples (platform, observed_at, items) VALUES ('other', ${new Date(now)}, ${sql.json(data.items)})`;
  const card = {platform:"douyin", id:"101", title:"AI 产品体验", angle:"问题", demo:"实测", check:"核实"};
  await sql`INSERT INTO creator_briefs(receipt_id, created_at, cards) VALUES
    (1, ${new Date(now)}, ${sql.json([card, {...card, platform:"other"}])})`;
  assert.deepEqual((await readCreatorBrief(now)).cards, [card]);
  const records = await readCreatorSamples(now);
  assert.deepEqual(records, [data]);
  assert.equal(board(records, now).rows[0].rank, 5);
  assert.deepEqual(await readCreatorSamples(now + 25*3600000), []);
});
