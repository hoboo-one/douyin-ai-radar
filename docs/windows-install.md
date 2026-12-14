# Windows 安装与维护

适用于 Windows 10/11 x64，需联网下载依赖，系统应提供 Windows PowerShell、curl.exe 和 tar.exe。建议用普通用户将压缩包完整解压到本机可写的短路径，如 `D:\Radar`。不要在压缩包内直接运行。无需预装 Git、Node.js、PostgreSQL 或 Docker。

1. 从 [GitHub Releases](https://github.com/hoboo-one/douyin-ai-radar/releases/latest) 下载 **Source code (zip)** 并解压。
2. 双击 **一键安装.cmd**。安装器下载并校验 Node.js 24.22.1 和 PostgreSQL 17.12 的 Windows 二进制包，按锁文件安装 npm 依赖，构建网页并初始化本地数据库。成功后用默认浏览器打开工作台。
3. 保留运行窗口。以后双击 **启动选题页.cmd**。窗口打印实际地址，如果浏览器未自动打开，复制该地址即可。
4. 退出前等采集、AI 分析完成，再双击 **停止服务.cmd**。仅关闭本目录的网页、采集和数据库。直接关闭窗口可能留下数据库进程，此时也可运行停止脚本。

## 依赖和数据

- 采集使用本机 Microsoft Edge。未检测到 Edge 时仍可浏览历史。安装 Edge 后重启工作台即可。只读取抖音公开热榜，网络和页面变化都可能导致采集失败。
- AI 建议需要 Windows 版 Codex 桌面应用通过 ChatGPT 登录，并有可用额度和指定模型权限。检测到登录时自动启用，每 24 小时最多一批，使用现有额度。公开标题、名次和热度会发送给模型服务。不会自动购买额度。未登录时仍可使用热榜。
- 网页和数据库只监听本机。若端口冲突，启动器会另选端口。收藏由浏览器按地址保存，切换端口或电脑后不会自动同步。
- 安装器不修改系统 PATH，不安装系统服务。npm 会重建当前项目的 node_modules，可能使用用户已有的 npm 镜像和缓存。运行时位于 `.data/toolchain`。数据库与密码在 `.data/creator-db` 和 `.data/creator.pgpass`。请放在个人账户专用的目录中，勿分享或提交这些文件。

## 更新与卸载

- **检查更新.cmd** 查询 GitHub 最新正式版并显示链接，不会改动文件。
- 更新前先停止服务，备份整个目录。用新版源码覆盖旧版源码，保留 `.data`，再次运行 **一键安装.cmd**。已有数据库会执行增量迁移。回退时停止服务并恢复整份备份。初次升级旧脚本时先在旧窗口按 Ctrl+C，再运行新版停止脚本。
- **卸载.cmd** 输入 YES 后删除本目录安装器管理的运行时、应用依赖和构建结果。保留源码、数据库、密码及浏览器收藏。重新安装可以继续使用原数据库。
- 下载失败时检查网络、磁盘空间和下载域名 nodejs.org、registry.npmjs.org。校验失败时请勿跳过校验。安装中断后先运行停止脚本，如有旧数据请先备份。数据库日志在 `.data/creator-pg.log`。中文路径初始化失败时可尝试更短的纯英文路径。

## 验收

安装脚本附带 `-Verify` 参数，供开发者在独立解压目录中验证安装。此模式会下载软件依赖并启动本地网页，关闭抖音采集、模型调用和自动打开浏览器。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File modules\creator\scripts\windows.ps1 install -Verify
```

使用窗口显示的地址检查页面和同源的 `/api/site/creator`，再测试停止、重复安装和保留数据的卸载。
