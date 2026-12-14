import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createConnection, createServer } from "node:net";
import { executable } from "../backend/codex.ts";
import { database, freePort, host, migrate, stopDatabase } from "./database.ts";

const root = path.resolve(import.meta.dirname, "../../..");
process.chdir(root);
const action = process.argv[2] ?? "start";
const verify = process.argv.includes("--verify");
const pipe = "\\\\.\\pipe\\douyin-radar-" + createHash("sha256").update(root.toLowerCase()).digest("hex");
const children: ChildProcess[] = [];
let stopping = false;
let address = "";

function send(command: string) {
  return new Promise<string>((resolve,reject) => {
    const connection = createConnection(pipe);
    connection.on("connect",()=>connection.write(command));
    connection.once("data",data=>{ connection.destroy(); resolve(String(data)); });
    connection.once("error",err=>{
      if ((err as NodeJS.ErrnoException).code==="ENOENT") resolve("");
      else reject(err);
    });
  });
}

function stop(code: number) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  server.close();
  for (const child of children) if (child.exitCode == null && !child.signalCode) child.kill();
}

const server = createServer(socket=>{
  socket.on("error",()=>socket.destroy());
  socket.once("data",data=>{
    if (String(data)==="stop") {
      socket.end("stopping");
      stop(0);
    } else socket.end(address || "starting");
  });
});

function open(url: string) {
  console.log("选题工作台",url);
  if (!verify) spawn("explorer.exe",[url],{windowsHide:true,stdio:"ignore"}).on("error",()=>console.log("请手动打开以上网址"));
}

function loggedIn() {
  try {
    const status = spawnSync(executable(),["login","status"],{encoding:"utf8",windowsHide:true,timeout:15000});
    return status.status===0 && /ChatGPT/i.test(status.stdout+status.stderr);
  } catch { return false; }
}

async function main() {
  const quit = action==="stop" || action==="uninstall";
  const existing = await send(quit?"stop":"status");
  if (quit) {
    if (existing) await delay(1200);
    stopDatabase();
    console.log("本目录服务已停止。");
    if (action==="uninstall" && existsSync(".data/toolchain/installed")) {
      // npm workspace junctions inside node_modules must be unlinked, never followed.
      for (const dir of ["node_modules","packages/backend/node_modules","apps/web/build","apps/web/.react-router"]) {
        const target = path.resolve(root,dir);
        if (!existsSync(target)) continue;
        if (realpathSync(target)!==target || !target.startsWith(root+path.sep)) throw new Error("请检查目录链接 "+dir);
        rmSync(target,{recursive:true,force:true});
      }
    }
    return;
  }
  if (existing) {
    if (existing==="starting") console.log("本目录正在启动，请稍候。");
    else if (/^http:\/\/127\.0\.0\.1:\d+\/creator\/studio$/.test(existing)) open(existing);
    return;
  }
  await new Promise<void>((resolve,reject)=>{
    server.once("error",reject);
    server.listen(pipe,resolve);
  });
  process.once("SIGINT",()=>stop(0));
  process.once("SIGTERM",()=>stop(0));
  const edge = ["ProgramFiles(x86)","ProgramFiles","LOCALAPPDATA"].some(key=>
    process.env[key] && existsSync(path.join(process.env[key]!, "Microsoft/Edge/Application/msedge.exe")));
  if (!edge) console.warn("未找到 Edge，采集已暂停。安装 Microsoft Edge 后重新启动。");
  const ai = edge && !verify && loggedIn();
  console.log(ai?"Codex 已登录，拍摄建议使用账号额度，每 24 小时至多一批。":"AI 建议已暂停。请检查 Edge 和 Codex 桌面版 ChatGPT 登录状态。");
  const port = await freePort(3000);
  const origin = "http://"+host+":"+port;
  const env = {
    ...process.env, DATABASE_URL: await database(action==="install"),
    API_HOST: host, API_PORT: String(port), SITE_URL: origin, NODE_ENV: "development",
    COLLECT_ENABLED: "false", CREATOR_CHARTS_ENABLED: "false", MODEL_CALLS_ENABLED: "false", CREATOR_BRIEF_ENABLED:"false",
    FEISHU_CONTENT_PUSH_ENABLED: "false", FEISHU_INTERNAL_ENABLED: "false", DINGTALK_CONTENT_PUSH_ENABLED: "false",
    INDEXNOW_SUBMIT_ENABLED: "false", BAIDU_PUSH_ENABLED: "false", LOG_LEVEL: "warn",
  };
  if (action==="install") {
    await migrate(env);
    writeFileSync(".data/toolchain/installed","douyin-ai-radar");
  }
  if (stopping) return;
  const enabled = String(edge && !verify);
  for (const role of ["api","worker"]) {
    const model = String(role==="worker" && ai);
    const runtime = { ...env, COLLECT_ENABLED:enabled, CREATOR_CHARTS_ENABLED:enabled,
      MODEL_CALLS_ENABLED:model, CREATOR_BRIEF_ENABLED:model };
    const child = spawn(process.execPath,["apps/"+role+"/src/main.ts"],{env:runtime,stdio:"inherit",windowsHide:true});
    children.push(child);
    child.on("error",error=>{ console.error(error.message); stop(1); });
    child.on("exit",code=>{
      if (!stopping) { console.error(role,"已退出",code); stop(1); }
    });
  }
  const deadline = Date.now()+90000;
  while (!stopping) {
    const status = await fetch(origin+"/api/site/creator",{signal:AbortSignal.timeout(3000)})
      .then(r=>r.ok?r.json():null).catch(()=>null);
    if (status?.board && !stopping) {
      address = origin+"/creator/studio";
      open(address);
      console.log("请保留本窗口。退出时双击停止服务.cmd。");
      if (status.board.stale && enabled==="true") {
        fetch(origin+"/api/site/creator/collect",{method:"POST"})
          .then(r=>console.log(r.ok?"已采样。":"采样失败，可稍后手动重试。")).catch(()=>{});
      }
      return;
    }
    if (Date.now()>deadline) throw new Error("网页启动超时，请查看上方日志。");
    await delay(500);
  }
}

main().catch(error=>{
  console.error(error.message);
  stop(1);
});
