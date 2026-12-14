# Douyin AI Radar · 抖音 AI 选题工作台

为需要半天到一天制作视频的 AI 创作者准备的本机选题工具。打开工作台，先看哪些话题还在榜，再看过去几小时的热度与榜位变化。

- 用 Windows 上的 Edge 每半小时读取抖音公开热榜 50 条，按标题筛选 AI 话题。
- 最多展示 10 条。在榜话题优先，空位用过去 24 小时已离榜话题的观测峰值补充，保留采样时间。
- 可查看原话题、收藏选题、对比排名与热度。离榜和采集失败会中断走势。
- 可选用本机 Codex 账号生成视频切入点和对照实测方案，启动器检测到 ChatGPT 登录后自动启用。该功能会把公开话题信息发送给模型服务并消耗账号额度。

公开热度无法换算为实际推流量。标题筛选有误差，无法覆盖没有进入综合热榜的垂直爆款。页面结构或登录要求变化可能导致采集失败。本项目与抖音官方无关联。

## Windows 一键安装

**[下载最新版 ZIP](https://github.com/hoboo-one/douyin-ai-radar/releases/latest)** · [安装与维护说明](docs/windows-install.md)

支持 Windows 10/11 x64。无需预装 Git、Docker、Node.js 或 PostgreSQL。

1. 在发布页下载 **Source code (zip)**，完整解压到本机可写目录。
2. 双击 **一键安装.cmd**，保持联网，首次安装完成后浏览器自动打开工作台。
3. 以后双击 **启动选题页.cmd**。保留运行窗口，退出时双击 **停止服务.cmd**。

安装器将校验并安装本地运行时、安装依赖、构建网页和初始化独立数据库。端口冲突时自动另选端口，以启动窗口的地址为准。采集需要 Microsoft Edge。AI 功能需要 Windows 版 Codex 桌面应用、ChatGPT 登录、模型权限和可用额度。未登录也能浏览热榜。

**检查更新.cmd** 只检查新版本。**卸载.cmd** 保留数据库、密码和源码。请勿上传或分享本机的 `.data` 目录。详见[工作台架构与数据口径](docs/creator-architecture.md)。

## 代码和许可

选题功能在 [modules/creator](modules/creator)，数据读取在 [publication/creator.ts](packages/backend/src/publication/creator.ts)。基于 [KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT/tree/7ea6cb73e4a7b2b0ea092f5a720f3c7dcb9340c9) 开发，保留原作者版权声明。

代码采用 [MIT 许可证](LICENSE)。上游名称与标志、第三方字体和平台内容遵循各自的权利与许可，详见 [NOTICE](NOTICE)。
