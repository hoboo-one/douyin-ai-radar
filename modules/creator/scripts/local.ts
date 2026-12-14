import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:net";

const root = path.resolve(import.meta.dirname, "../../..");
process.chdir(root);
const host = "127.0.0.1";
const port = 3000;
const address = "http://" + host + ":" + port + "/creator";
const studioAddress = address + "/studio";

async function main() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => server.close(() => resolve()));
  });
  const ctl = path.join(root, ".data/runtime/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe");
  const db = (args: string[]) => spawnSync(ctl, ["-D", path.join(root, ".data/creator-db"), ...args], { windowsHide: true });
  if (db(["status"]).status !== 0) {
    const started = db(["-l", path.join(root, ".data/creator-pg.log"), "-o", "-p 35438 -h 127.0.0.1", "-w", "start"]);
    if (started.status !== 0) throw new Error("数据库无法启动，请检查 .data/creator-pg.log");
  }
  const password = readFileSync(".data/creator.pgpass", "utf8").trim();
  const env = {
    ...process.env, DATABASE_URL: "postgres://creator:" + encodeURIComponent(password) + "@127.0.0.1:35438/creator",
    API_HOST: host, API_PORT: String(port), SITE_URL: new URL(address).origin, NODE_ENV: "development",
    COLLECT_ENABLED: "false", CREATOR_CHARTS_ENABLED: "false", MODEL_CALLS_ENABLED: "false",
    FEISHU_CONTENT_PUSH_ENABLED: "false", FEISHU_INTERNAL_ENABLED: "false", DINGTALK_CONTENT_PUSH_ENABLED: "false",
    INDEXNOW_SUBMIT_ENABLED: "false", BAIDU_PUSH_ENABLED: "false", LOG_LEVEL: "warn",
  };
  const children: ChildProcess[] = [];
  let stopping = false;
  function stop(code: number) {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    for (const child of children) if (child.exitCode == null && !child.signalCode) child.kill();
  }
  process.once("SIGINT", () => stop(0));
  process.once("SIGTERM", () => stop(0));
  for (const role of ["api","worker"]) {
    const runtime = role === "worker"
      ? { ...env, COLLECT_ENABLED: "true", CREATOR_CHARTS_ENABLED: "true", MODEL_CALLS_ENABLED: "true", CREATOR_BRIEF_ENABLED: "true" }
      : { ...env, COLLECT_ENABLED: "true", CREATOR_CHARTS_ENABLED: "true" };
    const child = spawn(process.execPath, ["apps/" + role + "/src/main.ts"], { env: runtime, stdio: "inherit", windowsHide: true });
    children.push(child);
    child.on("error", error => { console.error(error.message); stop(1); });
    child.on("exit", code => {
      if (!stopping) { console.error(role, "已退出", code); stop(1); }
    });
  }
  while (!stopping) {
    const status = await fetch(new URL("/api/site/creator", address)).then(r => r.ok ? r.json() : null).catch(() => null);
    if (status) {
      console.log("选题页已启动\n- 新版空间流体工作台:", studioAddress, "\n- 原版页面:", address, "\n请保留此窗口，按 Ctrl+C 停止网页和采集。");
      if (status.board?.stale) {
        console.log("检测到上次采样已超过 40 分钟，正在后台自动补采最新一轮抖音热榜…");
        fetch(new URL("/api/site/creator/collect", address), { method: "POST" })
          .then(r => console.log(r.ok ? "最新抖音热榜自动补采完成。" : "自动补采未成功，可稍后在页面点击「立即采集」重试。"))
          .catch(() => {});
      }
      return;
    }
    await delay(1000);
  }
}

main().catch(error => {
  if (error.code === "EADDRINUSE") console.error("3000 端口已使用。已启动时请直接访问", address);
  else console.error(error.message);
  process.exitCode = 1;
});
