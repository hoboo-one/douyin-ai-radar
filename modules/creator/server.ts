import path from "node:path";
import { sql } from "@aihot/backend/db";
import { defineQueue, type ServerModule } from "@aihot/backend/modules";
import { readCreatorSamples, readCreatorBrief } from "@aihot/backend/publication/creator";
import { beijingStamp } from "@aihot/contracts/time";
import { sendFile } from "@aihot/api/routes/static";
import { board } from "./backend/board.ts";
import { chartsEnabled, collectCharts, searchTerms } from "./backend/collect.ts";
import { makeBrief } from "./backend/brief.ts";
import { enqueueOn, getBoss } from "@aihot/backend/jobs/queue";
import { setTimeout as delay } from "node:timers/promises";

const reviewQueue = defineQueue<{at: number}>({
  name: "creator.review",
  options: { retryLimit: 0, expireInSeconds: 240 },
  worker: { batchSize: 1 },
  run: ([sample]) => makeBrief(sample.at),
});

let activeCollection: ReturnType<typeof collectAndReview> | null = null;
let reviewMessage = "";
const failed = "Codex 识别未完成，显示关键词候选。";

async function requestReview(at: number) {
  if (process.env.CREATOR_BRIEF_ENABLED !== "true") return "Codex 未启用，请检查登录状态。显示关键词候选。";
  const id = await enqueueOn(reviewQueue, {at});
  if (!id) return failed;
  const boss = await getBoss();
  const deadline = Date.now() + 240000;
  while (Date.now() < deadline) {
    await delay(1000);
    const job = await boss.getJobById(reviewQueue.name, id);
    if (!job || job.state === "failed" || job.state === "cancelled") return failed;
    if (job.state !== "completed") continue;
    const result = job.output as { skipped?: string; cards?: number };
    if (result.skipped === "quota") return "Codex 额度不可用或无法确认，显示关键词候选。";
    if (result.skipped === "budget") return "已达到 Codex 调用预算，显示关键词候选。";
    if (result.skipped === "disabled") return "Codex 未启用，显示关键词候选。";
    if (typeof result.cards !== "number") return failed;
    return result.cards ? "Codex 已完成识别和拍摄建议。" : "Codex 未选出相关话题，显示关键词候选。";
  }
  return "识别等待超时，请刷新查看结果。";
}

async function collectAndReview() {
  reviewMessage = "正在打开抖音搜索…";
  const sample = await collectCharts(message=>{reviewMessage=message;});
  reviewMessage = "已采集 " + sample.topics + " 条，Codex 正在识别…";
  reviewMessage = (sample.message ? "只完成 "+sample.completed+"/"+searchTerms.length+" 组。"+sample.message : "") +
    await requestReview(sample.at).catch(() => failed);
  return { topics: sample.topics, review: reviewMessage };
}

const isLoopback = (addr: string | undefined) => addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";

export const creatorServer: ServerModule = {
  name: "creator",
  tables: { creator_samples: "bounded", creator_briefs: "bounded" },
  async retention(now) {
    const result = await sql`DELETE FROM creator_samples WHERE observed_at < ${new Date(now.getTime() - 30 * 86400_000)}`;
    const briefs = await sql`DELETE FROM creator_briefs WHERE created_at < ${new Date(now.getTime() - 30 * 86400_000)}`;
    return { samples: result.count, briefs: briefs.count };
  },
  queues: [reviewQueue],
  http(app) {
    for (const [dir, prefix] of [["web", "/creator"], ["studio", "/creator/studio"]] as const) {
      for (const [file, type] of [["index.html", "text/html"], ["app.js", "text/javascript"], ["style.css", "text/css"]] as const) {
        app.get(file === "index.html" ? prefix : prefix + "/" + file, (req, reply) =>
          sendFile(req, reply, path.join(import.meta.dirname, dir, file), { type: type + "; charset=utf-8", cacheControl: "no-cache" }));
      }
    }
    app.get("/api/site/creator", async (_req, reply) => {
      const now = Date.now();
      const samples = await readCreatorSamples(now);
      const latest = samples.find(s => !s.failure);
      const reviewed = latest ? await readCreatorBrief(latest.at) : null;
      const b = board(samples, now, reviewed?.cards);
      const review = reviewMessage || (reviewed ? "本轮 Codex 识别已完成。" : "点击「立即采集」搜索抖音 AI 视频并生成选题。");
      const rows = b.rows.map(row => {
        const card = reviewed?.cards.find(c => c.id === row.id);
        return { ...row, suggestion: card && reviewed && {
          angle: card.angle, demo: card.demo, check: card.check, date: beijingStamp(reviewed.created_at),
        } };
      });
      const times = Object.fromEntries([now, ...samples.map(s => s.at)].map(at => [at, beijingStamp(at)]));
      return reply.header("Cache-Control", "no-store").send({
        now, times, board: { ...b, review, busy: Boolean(activeCollection), searchTerms, rows },
      });
    });
    app.post("/api/site/creator/collect", async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      if (!isLoopback(req.raw.socket.remoteAddress) || !chartsEnabled() || req.headers["x-creator-action"] !== "collect" ||
          (req.headers.origin && req.headers.origin !== "http://" + req.headers.host)) {
        return reply.code(403).send({ ok: false, message: "仅允许在本机开启采集的环境下执行手动采样。" });
      }
      try {
        if (!activeCollection) {
          activeCollection = collectAndReview().finally(() => { activeCollection = null; });
        }
        const result = await activeCollection;
        return reply.send({ ok: true, ...result });
      } catch {
        reviewMessage = "搜索失败，本轮未调用 Codex。";
        return reply.code(502).send({ ok: false, message: "未完成抖音搜索，请检查 Edge、抖音登录状态和网络。" });
      }
    });
  },
};
