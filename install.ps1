# watch-video installer for Windows (PowerShell)
#
#   powershell -ExecutionPolicy Bypass -File .\install.ps1            install the skill + set the API key
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -KeyOnly   only change the API key
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipKey   only copy/update the skill
#
# The key is saved in %USERPROFILE%\.gemini-video\config.json — outside this repo,
# readable only by your Windows user. It never ends up on GitHub.

param(
    [switch]$KeyOnly,
    [switch]$SkipKey,
    [string]$Model = "",
    [string]$Lang = ""
)

$ErrorActionPreference = "Stop"
$repo       = Split-Path -Parent $MyInvocation.MyCommand.Path
$skillSrc   = Join-Path $repo "skills\watch-video"
$skillDst   = Join-Path $env:USERPROFILE ".claude\skills\watch-video"
$configDir  = Join-Path $env:USERPROFILE ".gemini-video"
$configPath = Join-Path $configDir "config.json"
$cli        = Join-Path $skillDst "scripts\watch-video.mjs"

Write-Host ""
Write-Host "=== watch-video: let Claude watch videos with Gemini ===" -ForegroundColor Cyan

# 1. Node 18+
try {
    $nodeVersion = (node --version) 2>$null
    if ([int]($nodeVersion.TrimStart("v").Split(".")[0]) -lt 18) { throw "old" }
    Write-Host "Node $nodeVersion OK"
} catch {
    Write-Host "Node.js 18 or newer is required: https://nodejs.org" -ForegroundColor Red
    exit 1
}

# 2. Copy the skill
if (-not $KeyOnly) {
    New-Item -ItemType Directory -Force (Split-Path $skillDst) | Out-Null
    if (Test-Path $skillDst) { Remove-Item -Recurse -Force $skillDst }
    Copy-Item -Recurse $skillSrc $skillDst
    Write-Host "Skill installed in $skillDst" -ForegroundColor Green
}
if (-not (Test-Path $cli)) { $cli = Join-Path $skillSrc "scripts\watch-video.mjs" }

# 3. API key and preferences
if (-not $SkipKey) {
    $config = [ordered]@{}
    if (Test-Path $configPath) {
        $existing = Get-Content $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($p in $existing.PSObject.Properties) { $config[$p.Name] = $p.Value }
    }

    Write-Host ""
    Write-Host "Get a free API key at: https://aistudio.google.com/apikey"
    if ($config.api_key) { Write-Host "(One is already saved. Press Enter to keep it.)" }
    $secure = Read-Host "Paste your Gemini API key (it won't be shown)" -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim() }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
    if ($plain) { $config.api_key = $plain }
    if (-not $config.api_key) {
        Write-Host "No key saved. Run the installer again when you have one." -ForegroundColor Yellow
        exit 1
    }

    if (-not $config.lang) { $config.lang = (Get-Culture).TwoLetterISOLanguageName }
    if ($Lang) { $config.lang = $Lang }
    else {
        $answer = Read-Host "Answer language (es, en, pt...) [$($config.lang)]"
        if ($answer) { $config.lang = $answer.Trim() }
    }
    if ($Model) { $config.model = $Model }
    if (-not $config.model) { $config.model = "gemini-4-hydrogen" }

    New-Item -ItemType Directory -Force $configDir | Out-Null
    # UTF-8 without BOM so Node reads it cleanly
    [IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
    try { icacls $configPath /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null } catch { }
    Write-Host "Saved to $configPath" -ForegroundColor Green
}

Write-Host ""
node $cli --doctor

Write-Host ""
Write-Host "Done. Open a NEW Claude Code session and ask: 'watch this video: C:\path\video.mp4'" -ForegroundColor Cyan
