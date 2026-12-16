# Douyin AI Radar · 抖音 AI 选题工作台

点击 **立即采集**，通过本机 Edge 在抖音搜索 AI、人工智能、前沿科技等 10 组关键词。启动和刷新工作台不会触发采集或调用 Codex。

- 每组最多读取 12 条视频，合并重复视频，排除已知发布超过 7 天的作品。遇到登录或验证提示，请在弹出的 Edge 窗口中于两分钟内完成。
- 采集成功后，启用的本机 Codex 会使用账号额度识别同一事件，推荐最多 10 个选题，提供拍摄切入点、实测步骤和核实建议。未启用时展示关键词候选。
- 默认按每小时可见互动量估算的速度排序，也可按点赞数或发布时间查看。支持打开原视频、收藏选题和对比近 24 小时内的手动采样记录。

排序仅反映本次搜索样本，无法换算为实际推流量。账号状态、页面结构及登录要求会影响采集。本项目与抖音官方无关联。

## Windows 一键安装

**[下载当前主分支 ZIP](https://github.com/hoboo-one/douyin-ai-radar/archive/refs/heads/main.zip)** · [安装与维护说明](docs/windows-install.md)

支持 Windows 10/11 x64。无需预装 Git、Docker、Node.js 或 PostgreSQL。

1. 下载上方主分支 ZIP，完整解压到本机可写目录。
2. 双击 **一键安装.cmd**，保持联网，首次安装完成后浏览器自动打开工作台。
3. 以后双击 **启动选题页.cmd**。保留运行窗口，退出时双击 **停止服务.cmd**。

安装器将校验并安装本地运行时、安装依赖、构建网页和初始化独立数据库。端口冲突时自动另选端口，以启动窗口的地址为准。采集需要 Microsoft Edge。AI 功能需要 Windows 版 Codex 桌面应用、ChatGPT 登录、模型权限和可用额度。未登录 Codex 也可以查看关键词候选。

**检查更新.cmd** 只检查新版本。**卸载.cmd** 保留数据库、密码和源码。请勿上传或分享本机的 `.data` 目录。详见[工作台架构与数据口径](docs/creator-architecture.md)。

## 代码和许可

选题功能在 [modules/creator](modules/creator)，数据读取在 [publication/creator.ts](packages/backend/src/publication/creator.ts)。基于 [KKKKhazix/AIHOT](https://github.com/KKKKhazix/AIHOT/tree/7ea6cb73e4a7b2b0ea092f5a720f3c7dcb9340c9) 开发，保留原作者版权声明。

代码采用 [MIT 许可证](LICENSE)。上游名称与标志、第三方字体和平台内容遵循各自的权利与许可，详见 [NOTICE](NOTICE)。
