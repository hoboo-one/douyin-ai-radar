import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import { readFile } from "node:fs/promises";

export const model = "gpt-6.3-astra";
export function executable() {
  const folder = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "(Get-AppxPackage -Name OpenAI.Codex -ErrorAction Stop).InstallLocation"], { encoding: "utf8", windowsHide: true }).trim();
  if (!path.isAbsolute(folder)) throw new Error("未找到本机 Codex");
  return path.join(folder, "app", "resources", "codex.exe");
}

// Do not pass the database URL or provider keys to the Codex subprocess.
function options(cwd: string) {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH","SystemRoot","USERPROFILE","LOCALAPPDATA","APPDATA","TEMP","TMP","HOME","CODEX_HOME","HTTPS_PROXY","HTTP_PROXY","NO_PROXY"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { cwd, env, windowsHide: true };
}

export function withinPlan(info: {primary?: {usedPercent:number}; secondary?: {usedPercent:number}; credits?: {hasCredits:boolean}}) {
  return info.credits?.hasCredits === false && [info.primary,info.secondary].every(w =>
    w && Number.isFinite(w.usedPercent) && w.usedPercent >= 0 && w.usedPercent < 95);
}

export async function checkPlan(exe: string, cwd: string) {
  const child = spawn(exe, ["app-server", "--listen", "stdio://"], { ...options(cwd), timeout: 20000 });
  child.stderr.resume();
  child.on("error", () => child.stdout.destroy());
  child.stdin.on("error", () => child.stdout.destroy());
  const send = (id: number, method: string, params: unknown) => child.stdin.write(JSON.stringify({ id, method, params }) + "\n");
  try {
    send(1, "initialize", {clientInfo:{name:"local_creator_status",version:"1.0.0"}});
    for await (const line of createInterface({ input: child.stdout })) {
      const msg = JSON.parse(line);
      if (msg.id === 1) send(2, "account/rateLimits/read", {});
      if (msg.id === 2) return withinPlan(msg.result?.rateLimits ?? {});
    }
    return false;
  } finally {
    child.stdin.end();
    child.kill();
  }
}

export async function generate(exe: string, dir: string, prompt: string) {
  const target = path.join(dir, "brief.json");
  const child = spawn(exe, ["exec", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check",
    "--sandbox", "read-only", "-c", 'approval_policy="never"', "-c", 'forced_login_method="chatgpt"',
    "-c", 'web_search="disabled"', "--disable", "shell_tool", "--disable", "apps", "--disable", "plugins",
    "--disable", "browser_use", "--model", model, "-c", 'model_reasoning_effort="high"',
    "--output-schema", path.join(import.meta.dirname, "brief-schema.json"), "--output-last-message", target, "-"],
    { ...options(dir), timeout: 180000 });
  child.stdout.resume();
  let failure = "";
  child.stderr.on("data", buf => { failure = (failure + String(buf)).slice(-1500); });
  await new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.stdin.on("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(new Error("Codex 未完成选题整理，退出码 " + code +
      (/limit|quota/i.test(failure) ? "，请检查剩余额度" : ""))));
    child.stdin.end(prompt);
  });
  return JSON.parse(await readFile(target, "utf8"));
}
