import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync, symlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import postgres from "postgres";

export const host = "127.0.0.1";
const data = ".data/creator-db";
const key = ".data/creator.pgpass";
const ctl = process.argv[3] || path.resolve(".data/runtime/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe");

export async function freePort(preferred: number): Promise<number> {
  return new Promise((resolve,reject) => {
    const server = createServer();
    server.once("error", (e: NodeJS.ErrnoException) => {
      if (preferred && e.code === "EADDRINUSE") freePort(0).then(resolve,reject);
      else reject(e);
    });
    server.listen(preferred,host,()=>{
      const addr = server.address();
      server.close();
      if (addr && typeof addr !== "string") resolve(addr.port);
      else reject(new Error("无法分配本机端口"));
    });
  });
}

function control(...args: string[]) {
  const result = spawnSync(ctl, ["-D",data,...args], { windowsHide:true, stdio:"ignore" });
  if (result.error) throw result.error;
  return result.status;
}

export function stopDatabase() {
  if (existsSync(data+"/postmaster.pid") && control("status") === 0 &&
      control("stop","-m","fast","-w") !== 0) throw new Error("停止数据库失败，请检查 .data/creator-pg.log");
}

// Windows initdb embeds its installation path into UTF-8 bootstrap SQL using the system code page.
function initialize() {
  const root = process.cwd();
  const ascii = (s:string) => /^[ -~]+$/.test(s);
  const base = [tmpdir(), process.env.LOCALAPPDATA, path.dirname(root)].find(dir=>dir && ascii(dir));
  if (!ascii(root) && !base) throw new Error("请将项目解压到纯英文路径，再运行安装。");
  const temp = ascii(root) ? undefined : mkdtempSync(path.join(base!, "radar-init-"));
  const cwd = temp ? path.join(temp,"source") : root;
  try {
    if (temp) symlinkSync(root,cwd,"junction");
    const exe = path.join(cwd,path.relative(root,path.dirname(ctl)),"initdb.exe");
    const init = spawnSync(exe,
      ["-D",data,"-U","creator","--pwfile="+key,"--auth=scram-sha-256","--encoding=UTF8","--locale=C"],
      {cwd,windowsHide:true,stdio:"inherit"});
    if (init.status !== 0) throw new Error("数据库初始化失败，请核对目录写入权限和上述错误。");
  } finally {
    if (temp) {
      if (existsSync(cwd)) rmdirSync(cwd);
      rmdirSync(temp);
    }
  }
}

export async function database(install: boolean) {
  if (!existsSync(data+"/PG_VERSION")) {
    if (!install || existsSync(data)) throw new Error("数据库尚未安装或初始化未完成。请检查 .data/creator-db，勿覆盖已有数据。");
    if (!existsSync(key)) writeFileSync(key,randomBytes(32).toString("hex")+"\n",{flag:"wx"});
    initialize();
  }
  if (!existsSync(key)) throw new Error("缺少 .data/creator.pgpass，请从本目录备份恢复密码。");
  const password = readFileSync(key,"utf8").trim();
  if (!password) throw new Error("数据库密码文件为空");
  if (control("status") !== 0) {
    const port = await freePort(35438);
    if (control("-l",".data/creator-pg.log","-o","-p "+port+" -h "+host,"-w","start") !== 0)
      throw new Error("数据库无法启动，请检查 .data/creator-pg.log");
  }
  const port = Number(readFileSync(data+"/postmaster.pid","utf8").split("\n")[3]);
  const base = "postgres://creator:"+encodeURIComponent(password)+"@"+host+":"+port+"/";
  if (install) {
    const sql = postgres(base+"postgres",{max:1});
    try {
      if (!(await sql`SELECT 1 FROM pg_database WHERE datname='creator'`).length) await sql`CREATE DATABASE creator`;
    } finally { await sql.end(); }
  }
  return base+"creator";
}

export async function migrate(env: NodeJS.ProcessEnv) {
  const child = spawnSync(process.execPath,["scripts/migrate.ts"],{env,stdio:"inherit",windowsHide:true});
  if (child.status !== 0) throw new Error("数据库迁移失败，已停止启动。");
}

export async function manualBudget(url: string) {
  const sql = postgres(url,{max:1});
  try {
    await sql`INSERT INTO budgets(service,per_minute,per_hour,per_day,note)
      VALUES ('creator-codex',3,12,48,'Local creator manual review')
      ON CONFLICT (service) DO UPDATE SET per_minute=excluded.per_minute, per_hour=excluded.per_hour,
        per_day=excluded.per_day, note=excluded.note
      WHERE budgets.note='Local creator daily brief' AND budgets.per_minute=1
        AND budgets.per_hour=1 AND budgets.per_day=1`;
  } finally { await sql.end(); }
}
