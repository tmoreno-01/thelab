param(
    [string]$ComfyRoot = "",
    [string]$ApiUrl = "http://127.0.0.1:8188"
)
$ErrorActionPreference = "Continue"

function Test-PathFile([string]$Path) {
    return (Test-Path -LiteralPath $Path -PathType Leaf)
}
function Get-ModelMatches([string]$Root, [string[]]$Patterns) {
    $found = @()
    if (-not (Test-Path -LiteralPath $Root)) { return $found }
    $folders = @("diffusion_models","text_encoders","vae","checkpoints","unet","clip")
    foreach ($folder in $folders) {
        $dir = Join-Path $Root $folder
        if (Test-Path -LiteralPath $dir) {
            foreach ($pattern in $Patterns) {
                $found += Get-ChildItem -LiteralPath $dir -File -Filter $pattern -ErrorAction SilentlyContinue |
                    Select-Object -ExpandProperty FullName
            }
        }
    }
    return @($found | Sort-Object -Unique)
}

$roots = @()
if ($ComfyRoot) { $roots += $ComfyRoot }
$roots += @(
    "Z:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI",
    "$env:USERPROFILE\ComfyUI",
    "$env:USERPROFILE\Documents\ComfyUI",
    "C:\ComfyUI","D:\ComfyUI","E:\ComfyUI"
)
try {
    $processes = Get-CimInstance Win32_Process -ErrorAction Stop |
        Where-Object { $_.Name -match "^python(w)?\.exe$" -and $_.CommandLine -match "ComfyUI.*main\.py" }
    foreach ($p in $processes) {
        if ($p.CommandLine -match '([A-Za-z]:\\[^"]*ComfyUI[^"]*)\\main\.py') {
            $roots += $Matches[1]
        }
    }
} catch {}

$root = $null
foreach ($candidate in ($roots | Where-Object { $_ } | Select-Object -Unique)) {
    if ((Test-PathFile (Join-Path $candidate "main.py")) -or (Test-Path (Join-Path $candidate "models"))) {
        $root = $candidate
        break
    }
}
$apiOnline = $false
$systemStats = $null
$objectInfo = $null
try {
    $systemStats = Invoke-RestMethod -Uri "$ApiUrl/system_stats" -TimeoutSec 8
    $apiOnline = $true
} catch {}
if ($apiOnline) {
    try { $objectInfo = Invoke-RestMethod -Uri "$ApiUrl/object_info" -TimeoutSec 20 } catch {}
}
$nodeNames = @()
if ($objectInfo) { $nodeNames = @($objectInfo.PSObject.Properties.Name) }

$gpu = @()
try { $gpu = @( & nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader 2>$null ) } catch {}

$modelRoot = if ($root) { Join-Path $root "models" } else { $null }
$editModels = @()
$motionModels = @()
$analysisNodes = @()
$customRoot = if ($root) { Join-Path $root "custom_nodes" } else { $null }

if ($modelRoot) {
    $editModels = Get-ModelMatches $modelRoot @(
        "flux-2-klein-base-4b-fp8.safetensors",
        "qwen_3_4b.safetensors",
        "full_encoder_small_decoder.safetensors"
    )
    $motionModels = Get-ModelMatches $modelRoot @(
        "*wan*2.2*i2v*high*","*wan*2.2*i2v*low*","*wan*vae*","*umt5*"
    )
}
if ($customRoot -and (Test-Path $customRoot)) {
    $analysisNodes = @(Get-ChildItem -LiteralPath $customRoot -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match "Florence|Segment.?Anything|SAM2|GroundingDINO" } |
        Select-Object -ExpandProperty Name)
}

$requiredNodes = @("LoadImage","SaveImage","UNETLoader","CLIPLoader","VAELoader","VAEEncode","ReferenceLatent","KSamplerSelect","Flux2Scheduler","CFGGuider","SamplerCustomAdvanced")
$missingNodes = @($requiredNodes | Where-Object { $_ -notin $nodeNames })

$report = [ordered]@{
    generated_at = (Get-Date).ToString("o")
    comfy_root = $root
    api_url = $ApiUrl
    api_online = $apiOnline
    gpu = $gpu
    comfy_version = if ($systemStats -and $systemStats.system) { $systemStats.system.comfyui_version } else { $null }
    available_node_count = $nodeNames.Count
    required_edit_nodes_found = @($requiredNodes | Where-Object { $_ -in $nodeNames })
    required_edit_nodes_missing = $missingNodes
    edit_model_files_found = $editModels
    motion_model_files_found = $motionModels
    analysis_custom_nodes_found = $analysisNodes
    notes = @(
        "This is a read-only inventory. It does not install packages or change ComfyUI.",
        "Send this JSON report back so the controller can target the exact ComfyUI build."
    )
}
$outPath = Join-Path $PSScriptRoot "never-twice-preflight.json"
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $outPath -Encoding UTF8
Write-Host ""
Write-Host "NEVER TWICE / PREFLIGHT" -ForegroundColor Cyan
Write-Host "ComfyUI root : $root"
Write-Host "API online   : $apiOnline"
Write-Host "GPU          : $($gpu -join '; ')"
Write-Host "Edit models  : $($editModels.Count) / 3 found"
Write-Host "Wan models   : $($motionModels.Count) matching files"
Write-Host "Analysis nodes: $($analysisNodes -join ', ')"
Write-Host "Report       : $outPath" -ForegroundColor Green
Write-Host ""
if (-not $root) { Write-Warning "ComfyUI folder not auto-detected. Run again with -ComfyRoot 'FULL\PATH\TO\ComfyUI'." }
if (-not $apiOnline) { Write-Warning "ComfyUI API is offline. Start ComfyUI and rerun to inspect available nodes." }
