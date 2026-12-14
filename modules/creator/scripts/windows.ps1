param([ValidateSet('install','start','stop','update','uninstall')][string]$Action, [switch]$Verify)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Set-Location -LiteralPath $root
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$tools = Join-Path $root '.data/toolchain'
$nodeDir = Join-Path $tools 'node-v24.22.1-win-x64'
$node = Join-Path $nodeDir 'node.exe'
$pg = Join-Path $tools 'package/native/bin/pg_ctl.exe'
$legacy = Join-Path $root '.data/runtime/node_modules'
function Install-VerifiedArchive($Url, $File, $Algorithm, $Digest) {
    $target = Join-Path $tools $File
    if (!(Test-Path -LiteralPath $target) -or (Get-FileHash -LiteralPath $target -Algorithm $Algorithm).Hash -ne $Digest) {
        Write-Host "下载 $File"
        & curl.exe --fail --location --show-error --silent --proto '=https' --output $target $Url
        if ($LASTEXITCODE -ne 0) { throw "无法下载 $Url" }
    }
    if ((Get-FileHash -LiteralPath $target -Algorithm $Algorithm).Hash -ne $Digest) { throw "校验失败 $File" }
    & tar.exe -xf $target -C $tools
    if ($LASTEXITCODE -ne 0) { throw "解压失败 $File" }
}
if ($Action -eq 'update') {
    $version = (Get-Content -Raw -LiteralPath "$PSScriptRoot/version.json" | ConvertFrom-Json).version
    $release = 'https://github.com/hoboo-one/douyin-ai-radar/releases/latest'
    $url = & curl.exe --silent --show-error --fail --location --max-time 20 --output NUL --write-out '%{url_effective}' $release
    if ($LASTEXITCODE -ne 0 -or $url -notmatch '^https://github\.com/hoboo-one/douyin-ai-radar/releases/tag/v(\d+\.\d+\.\d+)$') {
        throw "无法获取版本，请访问 $release"
    }
    $latest = $Matches[1]
    Write-Host "当前 v$version   最新 v$latest"
    if ([version]$latest -gt [version]$version) { Write-Host "有可用更新 $url" }
    else { Write-Host '已是最新版本。' }
    exit 0
}
if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -and $env:PROCESSOR_ARCHITEW6432 -ne 'AMD64') { throw '需要 Windows x64。' }
if ($Action -eq 'install') {
    if (Test-Path -LiteralPath '.data/creator-db/postmaster.pid') { throw '请先双击停止服务，确认本目录数据库已停止后再安装。' }
    [IO.Directory]::CreateDirectory($tools) | Out-Null
    Install-VerifiedArchive 'https://nodejs.org/dist/v24.22.1/node-v24.22.1-win-x64.zip' 'node.zip' SHA256 'd2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5'
    $sha = [BitConverter]::ToString([Convert]::FromBase64String('BAbR0nRsyJZs/4wO7b5fyF3HsrhTevEo74zUr5nmFS+zX1s7MbrIOVSos0fGQoLNmpP1Ljj+Jik0B3JDz6xx9w==')).Replace('-','')
    Install-VerifiedArchive 'https://registry.npmjs.org/@embedded-postgres/windows-x64/-/windows-x64-17.12.0-beta.19.tgz' 'postgres.tgz' SHA512 $sha
} elseif (!(Test-Path -LiteralPath $node)) {
    $node = Join-Path $legacy 'node-win-x64/bin/node.exe'
    $pg = Join-Path $legacy '@embedded-postgres/windows-x64/native/bin/pg_ctl.exe'
}
if (!(Test-Path -LiteralPath $node) -or !(Test-Path -LiteralPath $pg)) { throw '请先双击一键安装.cmd。' }
$env:Path = (Split-Path -Parent $node) + ';' + $env:Path
if ($Action -eq 'install') {
    Write-Host '按锁文件安装项目依赖，请保持网络连接。'
    & $node "$nodeDir/node_modules/npm/bin/npm-cli.js" ci --include=dev --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) { throw '项目依赖安装失败。' }
    & $node "$nodeDir/node_modules/npm/bin/npm-cli.js" run build -w '@aihot/web'
    if ($LASTEXITCODE -ne 0) { throw '网页构建失败。' }
}
if ($Action -eq 'uninstall') {
    if (!(Test-Path -LiteralPath "$tools/installed")) { throw '找不到安装记录，已保留现有文件。' }
    if ((Read-Host '移除安装器管理的依赖和运行时，保留源码、数据库和密码。输入 YES 确认') -cne 'YES') { exit 0 }
}
$flags = @()
if ($Verify) { $flags += '--verify' }
& $node "$PSScriptRoot/local.ts" $Action $pg @flags
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($Action -eq 'uninstall') {
    foreach ($part in @((Join-Path $root '.data'),$tools)) {
        if ((Get-Item -Force -LiteralPath $part).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "目录为链接，已跳过 $part" }
    }
    if ((Resolve-Path -LiteralPath $tools).Path -ne (Join-Path $root '.data\toolchain')) { throw '运行时目录异常。' }
    Remove-Item -LiteralPath $tools -Recurse -Force
    Write-Host '卸载完成。数据库和密码保留在 .data 目录中。'
}
