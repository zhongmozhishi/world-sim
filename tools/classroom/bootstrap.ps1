[CmdletBinding()]
param(
  [ValidateSet('Check', 'Demo', 'Fresh', 'Stop')]
  [string]$Mode = 'Check',
  [switch]$SkipInstalledNode,
  [switch]$NoDownload
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $Root

$WantedVersion = '24.24.0'
$MinimumMajor = 24
$DownloadSources = @(
  "https://nodejs.org/dist/v$WantedVersion",
  "https://npmmirror.com/mirrors/node/v$WantedVersion",
  "https://registry.npmmirror.com/-/binary/node/v$WantedVersion"
)
$ArchiveByArch = @{
  'x64' = @{
    Name = "node-v$WantedVersion-win-x64.zip"
    Sha256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
  }
  'arm64' = @{
    Name = "node-v$WantedVersion-win-arm64.zip"
    Sha256 = 'e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f'
  }
}

function Write-Section([string]$Text) {
  Write-Host ''
  Write-Host '══════════════════════════════════════════════════════' -ForegroundColor DarkCyan
  Write-Host "  $Text" -ForegroundColor Cyan
  Write-Host '══════════════════════════════════════════════════════' -ForegroundColor DarkCyan
}

function Get-CpuArch {
  $arch = [string]$env:PROCESSOR_ARCHITEW6432
  if ([string]::IsNullOrWhiteSpace($arch)) { $arch = [string]$env:PROCESSOR_ARCHITECTURE }
  if ([string]::IsNullOrWhiteSpace($arch)) { throw '无法识别当前 Windows 的处理器架构。' }
  switch ($arch.ToUpperInvariant()) {
    'AMD64' { return 'x64' }
    'ARM64' { return 'arm64' }
    default { throw "暂不支持此处理器架构：$arch（需要的 Windows 版本为 x64 或 arm64）。" }
  }
}

function Read-NodeInfo([string]$ExePath) {
  if ([string]::IsNullOrWhiteSpace($ExePath)) { return $null }
  if (-not (Test-Path -LiteralPath $ExePath -PathType Leaf)) { return $null }
  try {
    $raw = & $ExePath -p "process.versions.node + '|' + process.arch" 2>$null
    if ($LASTEXITCODE -ne 0) { return $null }
  } catch {
    return $null
  }
  $line = [string]($raw | Select-Object -Last 1)
  if ($line -notmatch '^\s*(\d+)\.(\d+)\.(\d+)\|([A-Za-z0-9_]+)\s*$') { return $null }
  return (New-Object psobject -Property @{
    Path = $ExePath
    Version = "$($Matches[1]).$($Matches[2]).$($Matches[3])"
    Major = [int]$Matches[1]
    Minor = [int]$Matches[2]
    Arch = [string]$Matches[4]
  })
}

function Find-UsableNode {
  $candidates = @()
  if (-not [string]::IsNullOrWhiteSpace($env:WORLD_SIM_NODE)) { $candidates += [string]$env:WORLD_SIM_NODE }
  if (-not $SkipInstalledNode) {
    $onPath = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($null -ne $onPath -and -not [string]::IsNullOrWhiteSpace($onPath.Source)) { $candidates += [string]$onPath.Source }
    if (-not [string]::IsNullOrWhiteSpace($env:ProgramFiles)) {
      $candidates += (Join-Path $env:ProgramFiles 'nodejs\node.exe')
    }
    if (-not [string]::IsNullOrWhiteSpace(${env:ProgramFiles(x86)})) {
      $candidates += (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe')
    }
    if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
      $candidates += (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
    }
  }
  $candidates += (Join-Path $Root 'runtime\node\node.exe')

  $seen = @{}
  $warned = @{}
  foreach ($candidate in $candidates) {
    if ([string]::IsNullOrWhiteSpace($candidate)) { continue }
    $key = $candidate.ToLowerInvariant()
    if ($seen.ContainsKey($key)) { continue }
    $seen[$key] = $true
    $info = Read-NodeInfo $candidate
    if ($null -eq $info) { continue }
    if ($info.Major -ge $MinimumMajor) { return $info }
    if (-not $warned.ContainsKey($info.Version)) {
      $warned[$info.Version] = $true
      Write-Host "  发现旧版 Node.js v$($info.Version)（$candidate），需要 v$MinimumMajor 或更高。" -ForegroundColor Yellow
    }
  }
  return $null
}

function Install-PortableNode {
  $arch = Get-CpuArch
  if (-not $ArchiveByArch.ContainsKey($arch)) { throw "没有为架构 $arch 准备 Node.js 下载包。" }
  $archive = $ArchiveByArch[$arch]
  $expected = ([string]$archive.Sha256).ToLowerInvariant()
  $tempZip = Join-Path ([System.IO.Path]::GetTempPath()) ("world-sim-node-{0}-{1}-{2}.zip" -f $WantedVersion, $arch, [Guid]::NewGuid().ToString('N'))
  $stage = $null
  try {
    Write-Host ''
    Write-Host "准备从公开信道下载 Node.js v$WantedVersion（Windows $arch，约 38 MB）…" -ForegroundColor Cyan
    $verified = $false
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    foreach ($base in $DownloadSources) {
      $url = "$base/$($archive.Name)"
      if (Test-Path -LiteralPath $tempZip) { Remove-Item -LiteralPath $tempZip -Force }
      Write-Host "  下载源: $base"
      $downloadOk = $false
      try {
        if ($null -ne $curl) {
          & $curl.Source --fail --location --retry 2 --retry-delay 2 --connect-timeout 20 --max-time 900 --silent --show-error --output $tempZip $url
          if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $tempZip)) { $downloadOk = $true }
        } else {
          Invoke-WebRequest -Uri $url -OutFile $tempZip -UseBasicParsing
          if (Test-Path -LiteralPath $tempZip) { $downloadOk = $true }
        }
      } catch {
        Write-Host "  这个源没成功：$($_.Exception.Message)" -ForegroundColor Yellow
      }
      if (-not $downloadOk) { continue }
      $sizeMB = [math]::Round((Get-Item -LiteralPath $tempZip).Length / 1MB, 1)
      $actual = (Get-FileHash -LiteralPath $tempZip -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($actual -ne $expected) {
        Write-Host "  已下载 ${sizeMB} MB，但 SHA-256 校验不符，换下一个公开源。" -ForegroundColor Yellow
        continue
      }
      Write-Host "  已下载 ${sizeMB} MB，SHA-256 校验通过。" -ForegroundColor Green
      $verified = $true
      break
    }
    if (-not $verified) {
      throw '无法从公开信道下载并校验 Node.js。请检查网络后重试，或手动安装 Node.js 24+（https://nodejs.org/en/download）。'
    }

    Write-Host '  正在解压便携版 Node.js（只解开到本课堂包目录，不改系统环境）…'
    $runtimeRoot = Join-Path $Root 'runtime'
    [void](New-Item -ItemType Directory -Path $runtimeRoot -Force)
    $stage = Join-Path $runtimeRoot ("_stage_" + [Guid]::NewGuid().ToString('N'))
    [void](New-Item -ItemType Directory -Path $stage -Force)
    $extracted = $false
    $tar = Get-Command tar.exe -ErrorAction SilentlyContinue
    if ($null -ne $tar) {
      & $tar.Source -xf $tempZip -C $stage
      if ($LASTEXITCODE -eq 0) { $extracted = $true }
    }
    if (-not $extracted) {
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      [System.IO.Compression.ZipFile]::ExtractToDirectory($tempZip, $stage)
    }
    $inner = Get-ChildItem -LiteralPath $stage -Directory | Select-Object -First 1
    if ($null -eq $inner -or -not (Test-Path -LiteralPath (Join-Path $inner.FullName 'node.exe'))) {
      throw '解压后的 Node.js 目录不完整。'
    }
    $target = Join-Path $runtimeRoot 'node'
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    Move-Item -LiteralPath $inner.FullName -Destination $target
    $installed = Read-NodeInfo (Join-Path $target 'node.exe')
    if ($null -eq $installed -or $installed.Major -lt $MinimumMajor) { throw 'Node.js 安装后的版本自检未通过。' }
    Write-Host "  已安装便携版 Node.js v$($installed.Version) 到 runtime\node。" -ForegroundColor Green
    return $installed
  } finally {
    if (Test-Path -LiteralPath $tempZip) { Remove-Item -LiteralPath $tempZip -Force -ErrorAction SilentlyContinue }
    if (-not [string]::IsNullOrWhiteSpace($stage) -and (Test-Path -LiteralPath $stage)) {
      Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
}

function Invoke-Main {
  Write-Section '未名河谷 · 课堂版 运行环境自检'
  Write-Host "  包目录: $Root"

  $node = Find-UsableNode
  if ($null -eq $node) {
    if ($NoDownload) { throw "没有找到 Node.js $MinimumMajor 或更高版本（已指定不下载）。" }
    Write-Host ''
    Write-Host "  本机没找到可用的 Node.js $MinimumMajor+，将自动拉取公开的官方/镜像版本。" -ForegroundColor Yellow
    $node = Install-PortableNode
  }
  if ($null -eq $node) { throw 'Node.js 自检失败。' }

  try {
    & $node.Path -e "require('node:sqlite')" 2>$null | Out-Null
    $sqliteOk = ($LASTEXITCODE -eq 0)
  } catch {
    $sqliteOk = $false
  }
  if (-not $sqliteOk) { throw "Node.js v$($node.Version) 可以运行，但内置的 node:sqlite 不可用。" }

  $required = @(
    'package.json',
    'dist\src\server\index.js',
    'dist\web\index.html',
    'dist\web\assets',
    'data\knowledge\skills.json',
    'src\core\simulation.ts',
    'tools\classroom\launch.mjs',
    'README.md'
  )
  $missing = @()
  foreach ($relative in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $Root $relative))) { $missing += $relative }
  }
  if ($missing.Count -gt 0) { throw ("课堂包不完整，缺少：" + ($missing -join '、')) }

  Write-Host ''
  Write-Host "[OK] Node.js v$($node.Version)（$($node.Arch)）" -ForegroundColor Green
  Write-Host "     位置：$($node.Path)"
  Write-Host '[OK] 内置 node:sqlite 可用' -ForegroundColor Green
  Write-Host '[OK] 程序本体、前端构建产物、知识数据齐全' -ForegroundColor Green

  if ($Mode -eq 'Check') {
    Write-Host ''
    Write-Host '自检通过。现在可以双击「2-启动课堂展示.cmd」开始演示。' -ForegroundColor Green
    Write-Host '（若想从全新世界开始，双击「3-全新开始.cmd」。）'
    return
  }

  Write-Host ''
  if ($Mode -eq 'Stop') {
    Write-Host '正在通知后台课堂展示正常停机…' -ForegroundColor Green
    & $node.Path (Join-Path $Root 'tools\classroom\launch.mjs') '--stop'
  } elseif ($Mode -eq 'Fresh') {
    Write-Host '自检通过。正在启动全新世界…' -ForegroundColor Green
    & $node.Path (Join-Path $Root 'tools\classroom\launch.mjs') '--fresh'
  } else {
    Write-Host '自检通过。正在启动课堂演示…' -ForegroundColor Green
    & $node.Path (Join-Path $Root 'tools\classroom\launch.mjs')
  }
  if ($LASTEXITCODE -ne 0) { throw "启动器返回错误码 $LASTEXITCODE。" }
}

try {
  Invoke-Main
  exit 0
} catch {
  Write-Host ''
  Write-Host ("[自检/启动失败] " + $_.Exception.Message) -ForegroundColor Red
  Write-Host '可以把这一屏截图发给制作人排查。'
  exit 1
}
