# nsh 0.12 的 Windows 发布宿主只从 exe 旁加载 nsh/。这里先生成正式字节码，
# 再用 src/main.rs 把字节码和项目的原生模块链接进同一个可执行文件。
param(
  [switch]$Fast,
  [switch]$Open
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:LOCALAPPDATA\nsh\bin;$env:PATH"

# QuickJS 字节码只应由同版运行时加载。版本不匹配时在生成 bundle 前失败。
$meta = cargo metadata --no-deps --format-version 1 --locked | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'cargo metadata 失败' }
$app = $meta.packages | Where-Object name -eq 'cvtmouse'
$cli = nsh --version
if ($LASTEXITCODE -ne 0 -or $cli -notmatch '^nsh (\d+\.\d+\.\d+)(?: |$)') { throw "nsh 版本无效 $cli" }
$version = $Matches[1]
foreach ($name in 'nsh-core', 'nsh-base', 'nsh-platform-windows') {
  $dep = $app.dependencies | Where-Object name -eq $name
  if ($dep.req -ne "=$version") { throw "$cli 与 $name $($dep.req) 不匹配" }
}
if ($app.version -ne (Get-Content nsh.json -Raw | ConvertFrom-Json).version) { throw '应用版本不一致' }

$sw = [Diagnostics.Stopwatch]::StartNew()
$bundle = '.nsh/standalone'
nsh build --release --out $bundle
if ($LASTEXITCODE -ne 0) { throw "nsh build 失败（exit $LASTEXITCODE）" }
if ((Get-Item "$bundle/bundle.nshc").Length -eq 0) { throw '缺少界面字节码' }
if ((Test-Path "$bundle/assets") -and (Get-ChildItem "$bundle/assets" -Recurse -File)) {
  throw '发现未内嵌的界面资源，请先处理后再发布'
}

# 默认直接使用 Cargo.toml 的 [profile.release]。
if ($Fast) {
  $env:CARGO_PROFILE_RELEASE_OPT_LEVEL = 's'
  $env:CARGO_PROFILE_RELEASE_LTO = 'thin'
}
cargo build --release --locked --features standalone --bin CvtMouse
if ($LASTEXITCODE -ne 0) { throw "cargo build 失败（exit $LASTEXITCODE）" }

$dir = '.nsh/out/CvtMouse'
$exe = "$dir/CvtMouse.exe"
$zip = '.nsh/out/CvtMouse.zip'
New-Item -ItemType Directory -Force $dir | Out-Null
Copy-Item (Join-Path $meta.target_directory 'release/CvtMouse.exe') $exe -Force
$info = Get-Item $exe
if ($info.VersionInfo.FileVersion -ne $app.version) { throw 'exe 版本资源与 Cargo.toml 不一致' }
Compress-Archive -Path $exe -DestinationPath $zip -Force
"CvtMouse $($app.version) / $cli / $([int]$sw.Elapsed.TotalSeconds)s"
"$exe  $($info.Length) B"
"$zip  $((Get-Item $zip).Length) B"
if ($Open) { Start-Process explorer.exe (Resolve-Path $dir).Path }
