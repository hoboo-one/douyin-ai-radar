import path from "node:path";
import { sql } from "@aihot/backend/db";
import type { ServerModule } from "@aihot/backend/modules";
import { readCreatorSamples, readCreatorBrief } from "@aihot/backend/publication/creator";
import { beijingStamp } from "@aihot/contracts/time";
import { sendFile } from "@aihot/api/routes/static";
import { board, interval, pastPeaks } from "./backend/board.ts";
import { chartsEnabled, collectCharts } from "./backend/collect.ts";
import { briefEnabled, makeBrief } from "./backend/brief.ts";

let activeCollection: Promise<{ topics?: number; skipped?: boolean }> | null = null;
const isLoopback = (addr: string | undefined) => addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";

export const creatorServer: ServerModule = {
  name: "creator",
  tables: { creator_samples: "bounded", creator_briefs: "bounded" },
  async retention(now) {
    const result = await sql`DELETE FROM creator_samples WHERE observed_at < ${new Date(now.getTime() - 30 * 86400_000)}`;
    const briefs = await sql`DELETE FROM creator_briefs WHERE created_at < ${new Date(now.getTime() - 30 * 86400_000)}`;
    return { samples: result.count, briefs: briefs.count };
  },
  schedules: [{
    name: "creator.charts", cron: `*/${interval} * * * *`, run: collectCharts,
    when: chartsEnabled,
  }, {
    name: "creator.brief", cron: "10 * * * *", run: makeBrief, when: briefEnabled,
  }],
  http(app) {
    for (const [dir, prefix] of [["web", "/creator"], ["studio", "/creator/studio"]] as const) {
      for (const [file, type] of [["index.html", "text/html"], ["app.js", "text/javascript"], ["style.css", "text/css"]] as const) {
        app.get(file === "index.html" ? prefix : prefix + "/" + file, (req, reply) =>
          sendFile(req, reply, path.join(import.meta.dirname, dir, file), { type: type + "; charset=utf-8", cacheControl: "no-cache" }));
      }
    }
    app.get("/api/site/creator", async (_req, reply) => {
      const now = Date.now();
      const [samples, brief] = await Promise.all([readCreatorSamples(now), readCreatorBrief(now)]);
      const b = board(samples, now);
      const rows = b.rows.map(row => {
        const card = brief?.cards.find(c => c.id === row.id && c.title === row.title);
        return { ...row, suggestion: card && brief && {
          angle: card.angle, demo: card.demo, check: card.check, date: beijingStamp(brief.created_at),
        } };
      });
      const times = Object.fromEntries([now, ...samples.map(s => s.at)].map(at => [at, beijingStamp(at)]));
      return reply.header("Cache-Control", "no-store").send({
        now, times, interval, board: { ...b, liveCount: rows.length, rows: [...rows, ...pastPeaks(samples,b)] },
      });
    });
    app.post("/api/site/creator/collect", async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      if (!isLoopback(req.raw.socket.remoteAddress) || !chartsEnabled()) {
        return reply.code(403).send({ ok: false, message: "仅允许在本机开启采集的环境下执行手动采样。" });
      }
      try {
        if (!activeCollection) {
          activeCollection = collectCharts().finally(() => { activeCollection = null; });
        }
        const result = await activeCollection;
        return reply.send({ ok: true, ...result });
      } catch {
        return reply.code(502).send({ ok: false, message: "未能读取完整抖音热榜，请检查本机网络与 Edge 浏览器。" });
      }
    });
  },
};
