import test, { after } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { creatorServer } from "../server.ts";
import { manualBudget } from "../scripts/database.ts";
import { closeDb, sql } from "@aihot/backend/db";
import { readCreatorSamples, type BoardSample } from "@aihot/backend/publication/creator";
import { board, relevant } from "../backend/board.ts";
import { chartsEnabled, parseVideo, rankVideos, searchTerms } from "../backend/collect.ts";
import { withinPlan } from "../backend/codex.ts";
import * as brief from "../backend/brief.ts";

after(closeDb);
test("upgrade the old installer budget for manual clicks and preserve an explicit stop", async () => {
  const url = process.env.DATABASE_URL!;
  await sql`INSERT INTO budgets(service,per_minute,per_hour,per_day,note)
    VALUES ('creator-codex',1,1,1,'Local creator daily brief')`;
  await manualBudget(url);
  const [updated] = await sql`SELECT per_day FROM budgets WHERE service='creator-codex'`;
  assert.ok(updated.per_day > 1);
  await sql`UPDATE budgets SET per_day=0 WHERE service='creator-codex'`;
  await manualBudget(url);
  const [stopped] = await sql`SELECT per_day FROM budgets WHERE service='creator-codex'`;
  assert.equal(stopped.per_day, 0);
});

test("manual-only chart work has no schedules and cannot be submitted by a normal page read", async t => {
  assert.equal(creatorServer.schedules?.length ?? 0, 0);
  const app = Fastify();
  t.after(() => app.close());
  creatorServer.http!(app);
  const url = "/api/site/creator";
  const response = await app.inject({url});
  assert.equal(response.json().board.busy, false);
  assert.equal((await app.inject({method:"POST",url:url+"/collect"})).statusCode, 403);
  assert.equal((await sql`SELECT 1 FROM creator_samples`).length, 0);
  assert.equal((await sql`SELECT 1 FROM receipt_attempts WHERE service = 'creator-codex'`).length, 0);
});

test("Codex requires available plan limits, no paid credits and a non-test worker", async () => {
  const ok = { primary: {usedPercent: 80}, secondary: {usedPercent: 94}, credits: {hasCredits:false} };
  assert.equal(withinPlan(ok), true);
  assert.equal(withinPlan({ ...ok, primary: {usedPercent:95} }), false);
  assert.equal(withinPlan({ ...ok, credits: {hasCredits:true} }), false);
  assert.equal(withinPlan({}), false);
  assert.deepEqual(await brief.makeBrief(Date.now()), { skipped: "disabled" });
});

const now = Date.parse("2026-01-03T10:30:00+08:00");
const raw = {id:"7654321000000000001", title:"AI 工具实测", author:"小明", likes:"1.2万", date:"2小时前"};
const video = (changes = {}, term="AI") => parseVideo({...raw,...changes},term,now)!;
const sample = (items = [video()]): BoardSample => ({at:now, items:rankVideos(items,now), failure:null});
const advice = {index:0, related:[] as number[], topic:"新模型实测", angle:"能完成任务吗？", demo:"录制屏幕", check:"核实版本"};

test("video hits are deduplicated across searches and recent engagement outranks old totals", () => {
  assert.ok(searchTerms.includes("人工智能") && searchTerms.includes("前沿科技"));
  const s=sample([video(), video({},"人工智能"), video({id:"7654321000000000002",likes:"2万",date:"2天前"})]);
  assert.equal(s.items.length,2);
  assert.deepEqual(s.items[0].keywords,["AI","人工智能"]);
  assert.equal(s.items[0].likes,12000);
  assert.equal(s.items[0].speed,6000);
  assert.equal(s.items[0].id,raw.id);
  assert.equal(s.items[0].comments,null);
  assert.equal(video({likes:"点赞"}).likes,null);
  assert.equal(sample([video({date:""})]).items[0].speed,null);
  assert.equal(video({date:"12-31"}).publishedAt,Date.parse("2025-12-31T00:00:00+08:00"));
  assert.equal(video({date:"昨天 9:07"}).publishedAt,Date.parse("2026-01-02T09:07:00+08:00"));
  assert.equal(video({date:"12-32"}).publishedAt,null);
  assert.equal(video({date:"2025-01-02"}),null);
  assert.equal(video({id:"javascript:bad"}),null);
});

test("promotions, contest tags and rumors cannot enter keyword recommendations", () => {
  for (const title of ["折叠手机测评【AI创造公开赛】","英伟达的显卡1080ti","千问让效率直接翻倍","网传GPT将停服"]) {
    assert.equal(relevant(video({title})),false,title);
  }
  assert.ok(relevant(video({title:"网传GPT将停服？官方辟谣"})));
});

test("Codex sees new products, merges related videos and cannot invent sources", () => {
  const s=sample([video({title:"新助手会成为人类的贾维斯吗"}),video({id:"7654321000000000003",author:"小李"})]);
  const batch=brief.reviewBatch([s],now)!;
  assert.ok(batch.prompt.includes("贾维斯"));
  assert.equal(brief.reviewBatch([{...s,failure:"验证"}],now),null);
  const card={...advice,related:[1]};
  const selected=brief.reviewCards(batch.entries,{cards:[card]});
  const b=board([s],now,selected);
  assert.equal(b.rows.length,1);
  assert.equal(b.rows[0].sources.length,2);
  assert.equal(b.rows[0].creators,2);
  assert.equal(b.rows[0].title,card.topic);
  assert.equal(b.rows[0].url,"https://www.douyin.com/video/"+raw.id);
  for (const cards of [[card,card],[{...card,index:5}],[{...card,related:[0]}]]) {
    assert.throws(()=>brief.reviewCards(batch.entries,{cards}));
  }
});

test("event speed counts each author once and does not fabricate unavailable engagement", () => {
  const s=sample([video({likes:"100",date:"30分钟前",comments:"12",shares:"8"}),
    video({id:"101",likes:"100",date:"1小时前"}),video({id:"102",likes:"45",date:"1小时前",author:"小王"})]);
  const selected=brief.reviewCards(s.items,{cards:[{...advice,related:[1,2]}]});
  const [event]=board([s],now,selected).rows;
  assert.equal(event.creators,2);
  assert.equal(event.speed,165);
  assert.equal(event.sources.length,3);
  const unseen=sample([video({likes:"点赞",date:""})]);
  const [unknown]=board([unseen],now).rows;
  assert.equal(unknown.speed,null);
  assert.equal(unknown.likes,null);
  assert.equal(unknown.heatDelta,null);
});

test("manual samples keep per-video history and cap keyword candidates at ten", () => {
  const recent=sample(Array.from({length:13},(_,i)=>video({id:String(i),likes:String(i+1)})));
  const older={...sample([video({id:"12",likes:"4"})]),at:now-2*3600000};
  const b=board([recent,older],now);
  assert.equal(b.rows.length,10);
  assert.equal(b.rows[0].id,"12");
  assert.equal(b.rows[0].heatDelta,9);
  assert.deepEqual(b.rows[0].history.map(x=>x.at),[older.at,now]);
  assert.equal(b.rows[1].heatDelta,null);
  assert.equal(board([recent],now+25*3600000).stale,true);
});

test("only search samples appear, cached results remain visible after a failed read", async t => {
  assert.equal(chartsEnabled(),false);
  const app=Fastify();
  t.after(()=>app.close());
  creatorServer.http!(app);
  const read=async()=> (await app.inject({url:"/api/site/creator"})).json().board;
  const data=sample().items;
  await sql`INSERT INTO creator_samples(platform,observed_at,items) VALUES ('douyin',now()-interval '4 seconds',${sql.json(data)})`;
  assert.equal((await read()).total,0);
  await sql`INSERT INTO creator_samples(platform,observed_at,items) VALUES ('douyin-search',now()-interval '3 seconds',${sql.json(data)})`;
  assert.equal((await read()).rows[0].likes,12000);
  await sql`INSERT INTO creator_samples(platform,observed_at,items,failure) VALUES ('douyin-search',now()-interval '2 seconds','[]','验证未完成')`;
  const cached=await read();
  assert.equal(cached.failure,"验证未完成");
  assert.equal(cached.rows.length,1);
  assert.deepEqual(await readCreatorSamples(Date.now()+25*3600000),[]);
});
