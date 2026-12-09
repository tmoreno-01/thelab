# Never Twice — implementation workspace

This folder contains the production plan and local setup helpers for the next Never Twice build. It is **not** a published experiment page and does not change the test or live LifeAfterLogic websites.

## Direction

A fixed source image becomes a subtly living image. A perception system repeatedly finds and reinterprets local regions. Some regions remain stable; others mutate several times. A scanning/data layer exposes the system's actual attention, decisions, uncertainty and history.

The intended hybrid is:
- **Eastern Promises:** the image has a generative, moving-image life.
- **VISIONS:** local regions are described, replaced, then analysed again.
- **Never Twice:** subtle ambient motion + recursive local mutations + a visible memory/attention system. The combination, mutation rules, pacing and visual language are our own.

## Files

- IMPLEMENTATION_PLAN.md — full architecture, model choices, artistic rules and milestones.
- config/default.json — initial run settings.
- scripts/nt-preflight.ps1 — safely inventories ComfyUI, GPU, model files and API nodes.
- scripts/nt-download-edit-models.ps1 — optional one-command download of the selected edit model and its dependencies.
- schemas/run_manifest.schema.json — format for recording real mutation history.
- workflows/nt_flux2_klein_4b_local_edit.json — first single-image edit worker workflow.
- FIRST_LOCAL_TEST.md — exact steps for the first manual patch test.

## First setup

1. Start ComfyUI normally. The default API address is http://127.0.0.1:8188.
2. Open PowerShell in this folder.
3. Run:

   ~~~powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\scripts\nt-preflight.ps1
   ~~~

4. Open never-twice-preflight.json and send it back here. It contains model names and paths, GPU information and available ComfyUI nodes; it does not contain passwords or tokens.
5. If the edit models are missing and you want to download them, run:

   ~~~powershell
   .\scripts\nt-download-edit-models.ps1
   ~~~

The downloader creates its own small Python environment inside scripts/.venv and downloads only the three files needed for the selected FLUX.2 Klein 4B workflow. It does not alter ComfyUI's Python environment.

## Important

The selected FLUX.2 Klein 4B model is an instruction-based image editor, not a native mask-inpainting model. Never Twice will use it on a context crop, then composite only the allowed edit mask back into the full image. This gives us strict control over which pixels are allowed to change.

We are deliberately not installing a pile of custom nodes yet. The first preflight tells us what your current ComfyUI already supports, so we can avoid breaking the existing setup.
