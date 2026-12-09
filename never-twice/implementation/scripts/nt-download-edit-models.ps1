param([string]$ComfyRoot = "")
$ErrorActionPreference = "Stop"

$roots = @()
if ($ComfyRoot) { $roots += $ComfyRoot }
$roots += @(
    "Z:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI",
    "$env:USERPROFILE\ComfyUI",
    "$env:USERPROFILE\Documents\ComfyUI",
    "C:\ComfyUI","D:\ComfyUI","E:\ComfyUI"
)
$root = $roots | Where-Object {
    $_ -and ((Test-Path (Join-Path $_ "main.py")) -or (Test-Path (Join-Path $_ "models")))
} | Select-Object -First 1
if (-not $root) { throw "ComfyUI root not found. Supply -ComfyRoot 'FULL\PATH\TO\ComfyUI'." }

$scriptDir = $PSScriptRoot
$venv = Join-Path $scriptDir ".venv"
$python = Join-Path $venv "Scripts\python.exe"
if (-not (Test-Path $python)) {
    $py = Get-Command py -ErrorAction SilentlyContinue
    if ($py) { & py -3 -m venv $venv }
    else {
        $systemPython = Get-Command python -ErrorAction SilentlyContinue
        if (-not $systemPython) { throw "Python 3 is required for the downloader. Install Python 3.10+ and rerun." }
        & python -m venv $venv
    }
}
& $python -m pip install --upgrade pip huggingface_hub

$downloadScript = @'
import os, shutil
from huggingface_hub import hf_hub_download

root = os.environ["NT_COMFY_ROOT"]
models = os.path.join(root, "models")
items = [
    ("black-forest-labs/FLUX.2-klein-base-4B-fp8",
     "flux-2-klein-base-4b-fp8.safetensors",
     os.path.join(models, "diffusion_models"),
     "flux-2-klein-base-4b-fp8.safetensors"),
    ("Comfy-Org/z_image_turbo",
     "split_files/text_encoders/qwen_3_4b.safetensors",
     os.path.join(models, "text_encoders"),
     "qwen_3_4b.safetensors"),
    ("black-forest-labs/FLUX.2-small-decoder",
     "full_encoder_small_decoder.safetensors",
     os.path.join(models, "vae"),
     "full_encoder_small_decoder.safetensors"),
]
for repo, filename, folder, name in items:
    os.makedirs(folder, exist_ok=True)
    target = os.path.join(folder, name)
    if os.path.isfile(target) and os.path.getsize(target) > 10_000_000:
        print(f"SKIP existing: {target}")
        continue
    print(f"DOWNLOAD {repo}/{filename}")
    local = hf_hub_download(repo_id=repo, filename=filename, local_dir=folder)
    if os.path.abspath(local) != os.path.abspath(target):
        os.makedirs(folder, exist_ok=True)
        if os.path.exists(target):
            os.remove(target)
        shutil.move(local, target)
    print(f"READY {target} ({os.path.getsize(target):,} bytes)")
print("All FLUX.2 Klein 4B files are in place.")
'@
$tempPy = Join-Path $scriptDir "_nt_download_models.py"
Set-Content -LiteralPath $tempPy -Value $downloadScript -Encoding UTF8
try {
    $env:NT_COMFY_ROOT = $root
    & $python $tempPy
    if ($LASTEXITCODE -ne 0) { throw "Model download failed with exit code $LASTEXITCODE." }
} finally {
    Remove-Item -LiteralPath $tempPy -Force -ErrorAction SilentlyContinue
}
Write-Host "Model download complete. Run nt-preflight.ps1 to verify." -ForegroundColor Green
