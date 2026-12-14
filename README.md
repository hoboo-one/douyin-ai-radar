# Douyin AI Radar · 抖音 AI 选题工作台

为需要半天到一天制作视频的 AI 创作者准备的本机选题工具。打开工作台，先看哪些话题还在榜，再看过去几小时的热度与榜位变化。

- 用 Windows 上的 Edge 每半小时读取抖音公开热榜 50 条，按标题筛选 AI 话题。
- 最多展示 10 条。在榜话题优先，空位用过去 24 小时已离榜话题的观测峰值补充，保留采样时间。
- 可查看原话题、收藏选题、对比排名与热度。离榜和采集失败会中断走势。
- 可选用本机 Codex 账号生成视频切入点和对照实测方案，默认关闭。该功能会把公开话题信息发送给模型服务并消耗账号额度。

公开热度无法换算为实际推流量。标题筛选有误差，无法覆盖没有进入综合热榜的垂直爆款。页面结构或登录要求变化可能导致采集失败。本项目与抖音官方无关联。

## 本机运行

需要 Windows、Node.js 24.22.1 或更高的 24.x、npm、PostgreSQL 17 和 Microsoft Edge。先创建一个空的专用 PostgreSQL 数据库，准备有建表权限的连接地址。以下命令在 PowerShell 中执行。

```powershell
git clone https://github.com/hoboo-one/douyin-ai-radar.git
Set-Location douyin-ai-radar
npm.cmd ci
npm.cmd run build -w @aihot/web
$env:DATABASE_URL = Read-Host 'PostgreSQL URL'
$env:API_HOST = '127.0.0.1'
$env:API_PORT = '3000'
$env:SITE_URL = 'http://127.0.0.1:3000'
$env:MODEL_CALLS_ENABLED = 'false'
$env:COLLECT_ENABLED = 'true'
$env:CREATOR_CHARTS_ENABLED = 'true'
node scripts/migrate.ts
```

确认迁移成功后，在同一窗口执行以下命令。保留窗口，退出时按 Ctrl+C。

```powershell
$worker = Start-Process -FilePath node.exe -ArgumentList 'apps/worker/src/main.ts' -WindowStyle Hidden -PassThru
try { node apps/api/src/main.ts } finally { Stop-Process -Id $worker.Id -ErrorAction SilentlyContinue }
```

访问 [选题工作台](http://127.0.0.1:3000/creator/studio) 或 [简洁版](http://127.0.0.1:3000/creator)。首次使用可在工作台手动采样，或等待整点及半点任务。请勿把本机接口暴露到公网。不要上传数据库、Cookie、账号凭据或 .env 文件。

仓库中的中文启动脚本依赖开发机单独安装的本地运行时，首次克隆请使用上面的命令。更多细节见[模块说明](docs/creator-architecture.md)。模型功能还需要本机 Codex 桌面应用、可用模型权限和服务预算，相关实现见 [brief.ts](modules/creator/backend/brief.ts)。

## 代码和许可

选题功能在 [modules/creator](modules/creator)，数据读取在 [publication/creator.ts](packages/backend/src/publication/creator.ts)。基于 [KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT/tree/7ea6cb73e4a7b2b0ea092f5a720f3c7dcb9340c9) 开发，保留原作者版权声明。

代码采用 [MIT 许可证](LICENSE)。上游名称与标志、第三方字体和平台内容遵循各自的权利与许可，详见 [NOTICE](NOTICE)。
