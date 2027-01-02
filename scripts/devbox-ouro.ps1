#requires -Version 5
<#
.SYNOPSIS
  Wires the Controller's agent backend (MODAL_LLM_URL) to a Namespace devbox
  running Ouro-2.6B-Thinking on llama-server.

.DESCRIPTION
  1. Creates the devbox if missing (macOS 'm' by default - the proven CPU
     winner; pass -Platform linux -Size m for the cheaper EPYC burst box).
  2. Uploads + runs devbox-ouro-bootstrap.sh (builds llama.cpp ouro-arch,
     downloads ~3.2GB of GGUFs - first run takes ~20-30 min, then it's cached
     on the devbox's persistent disk forever).
  3. Registers ~/ouro-llm/serve.sh as a devbox service - auto-starts on every
     boot, including after the plan's max-duration shutdown. This is what
     makes scale-to-zero serving work: disk persists, service restarts.
  4. Opens `devbox port-forward` so llama-server's OpenAI-compatible API is
     reachable at http://localhost:8080/v1/chat/completions.

  No .env changes needed - the code defaults already target this setup
  (MODAL_LLM_URL=localhost:8080, JSON turn format, 8192 max tokens, 900s
  timeout, temp 0.6). Only set MODAL_LLM_URL if you forward a different port.

.EXAMPLE
  .\scripts\devbox-ouro.ps1                      # macOS m, devbox "ouro-llm"
  .\scripts\devbox-ouro.ps1 -Platform linux -Size m -Devbox ouro-linux
#>
param(
  [string]$Devbox = "ouro-llm",
  [string]$Platform = "macos",
  [string]$Image = "sequoia",
  [string]$Size = "m",
  [string]$Site = "",                # e.g. "zrh" (Zurich had linux capacity)
  [int]$LocalPort = 8080,
  [switch]$SkipCreate,
  [switch]$SkipBootstrap
)
$ErrorActionPreference = "Stop"

$DevboxCli = "$env:LOCALAPPDATA\Programs\devbox\devbox.exe"
if (-not (Test-Path $DevboxCli)) { $DevboxCli = "devbox" }
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Bootstrap = Join-Path $PSScriptRoot "devbox-ouro-bootstrap.sh"

if (-not (Test-Path $Bootstrap)) { throw "Missing $Bootstrap" }

# --- 1. create devbox if needed ------------------------------------------------
if (-not $SkipCreate) {
  $existing = (& $DevboxCli list 2>$null | Out-String)
  if ($existing -notmatch [regex]::Escape($Devbox)) {
    Write-Host "[ouro] creating devbox '$Devbox' ($Platform/$Size)..."
    $createArgs = @("create", "--name", $Devbox, "--platform", $Platform,
                    "--image", $Image, "--size", $Size, "--persistent", "--no_checkout",
                    "--purpose", "Ouro LLM serving for Controller")
    if ($Site) { $createArgs += @("--site", $Site) }
    & $DevboxCli @createArgs
    if ($LASTEXITCODE -ne 0) { throw "devbox create failed ($LASTEXITCODE)" }
  } else {
    Write-Host "[ouro] devbox '$Devbox' already exists"
  }
}

# --- 2. bootstrap (build + model download; no-op when cached) ------------------
if (-not $SkipBootstrap) {
  Write-Host "[ouro] uploading + running remote bootstrap (first run ~20-30 min)..."
  & $DevboxCli upload $Devbox $Bootstrap "ouro-llm-bootstrap.sh" --mkdir --force | Out-Null
  & $DevboxCli exec $Devbox -- bash ouro-llm-bootstrap.sh
  if ($LASTEXITCODE -ne 0) { throw "remote bootstrap failed ($LASTEXITCODE)" }
}

# --- 3. daemon -------------------------------------------------------------------
# The bootstrap installs a launchd (macOS) / systemd (linux) unit that runs
# serve.sh at boot with KeepAlive/Restart=always - survives devbox restarts.
# (`devbox service create` is interactive-only and hangs without a TTY.)

# --- 4. port-forward (skip if one's already up) ---------------------------------
$alreadyUp = $false
try { Invoke-RestMethod "http://localhost:$LocalPort/health" -TimeoutSec 3 | Out-Null; $alreadyUp = $true } catch { }
if (-not $alreadyUp) {
  Write-Host "[ouro] opening port-forward localhost:$LocalPort -> devbox:8080 ..."
  $pf = Start-Process -FilePath $DevboxCli `
    -ArgumentList @("port-forward", $Devbox, "--ports", "${LocalPort}:8080") `
    -PassThru -WindowStyle Hidden
} else {
  Write-Host "[ouro] port-forward already live on localhost:$LocalPort"
}

# --- 5. credentials + public URL --------------------------------------------------
$apiKey = $null
try {
  $apiKey = (& $DevboxCli exec $Devbox -- sh -c 'cat /Volumes/devbox/workspace/ouro-llm/api-key 2>/dev/null || cat "$HOME/workspaces/ouro-llm/api-key"' 2>$null | Out-String).Trim()
  if (-not $apiKey) { $apiKey = $null }
} catch { }
$authHeaders = @{}
if ($apiKey) { $authHeaders = @{ Authorization = "Bearer $apiKey" } }

$deadline = (Get-Date).AddMinutes(10)
$healthy = $false
while ((Get-Date) -lt $deadline) {
  try {
    Invoke-RestMethod "http://localhost:$LocalPort/health" -Headers $authHeaders -TimeoutSec 5 | Out-Null
    $healthy = $true; break
  } catch { Start-Sleep 5 }
}
if (-not $healthy) {
  Write-Warning "llama-server not healthy yet - first model load can take a minute. Check: devbox service logs $Devbox ouro-llm"
} else {
  Write-Host "[ouro] llama-server is healthy"
}

# Cloudflare quick tunnel gives a public https://*.trycloudflare.com URL -
# no account needed. NOTE: the URL changes every time cloudflared restarts
# (each devbox reboot). For a stable URL you'd need a named tunnel (CF account)
# or Tailscale Funnel (if your network can reach it).
$tunnelUrl = $null
try {
  $t = (& $DevboxCli exec $Devbox -- sh -c 'cat /Volumes/devbox/workspace/ouro-llm/tunnel-url.txt 2>/dev/null' 2>$null | Out-String).Trim()
  if ($t -match "^https://") { $tunnelUrl = $t }
} catch { }

# --- 7. done ---------------------------------------------------------------------
Write-Host ""
if ($tunnelUrl) {
  Write-Host "Public endpoint (Cloudflare quick tunnel):" -ForegroundColor Green
  Write-Host "  $tunnelUrl   (changes on each devbox restart)"
} else {
  Write-Host "No tunnel URL yet - cloudflared may still be connecting." -ForegroundColor Yellow
  Write-Host "  Check: devbox exec $Devbox -- cat /Volumes/devbox/workspace/ouro-llm/cloudflared.log"
}
Write-Host ""
Write-Host "For Render dashboard env vars:" -ForegroundColor Green
if ($tunnelUrl) { Write-Host "  MODAL_LLM_URL=$tunnelUrl/v1/chat/completions" }
else { Write-Host "  MODAL_LLM_URL=https://<tunnel>.trycloudflare.com/v1/chat/completions" }
if ($apiKey) { Write-Host "  MODAL_LLM_API_KEY=$apiKey" }
else { Write-Host "  MODAL_LLM_API_KEY=<contents of ~/ouro-llm/api-key on the devbox>" }
Write-Host ""
Write-Host "For local dev (npm run dev): keep the port-forward alive -"
Write-Host "  defaults already target http://localhost:$LocalPort (set MODAL_LLM_API_KEY in .env too)."
Write-Host "Devbox auto-stops when idle; next request: service restarts + model reload (~1 min)."
