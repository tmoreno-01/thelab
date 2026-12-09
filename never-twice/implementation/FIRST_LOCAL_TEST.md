# First local edit test

This is a deliberately small manual test before the recursive controller is built.

## 1. Prepare the models

From the implementation folder, run the optional downloader:

~~~powershell
.\scripts\nt-download-edit-models.ps1
~~~

It installs these model files in the ComfyUI model folders:
- diffusion_models/flux-2-klein-base-4b-fp8.safetensors
- text_encoders/qwen_3_4b.safetensors
- vae/full_encoder_small_decoder.safetensors

The model is Apache 2.0. The downloader uses an isolated Python environment and leaves the ComfyUI environment alone.

## 2. Open the workflow

Open workflows/nt_flux2_klein_4b_local_edit.json in ComfyUI.

- In Load Image, choose a crop from your source photograph.
- The crop should include the target object and enough surrounding context to match light, grain and perspective.
- Keep the crop around 768–1024 pixels on its long edge for the first test.
- In the Image Edit subgraph, replace the sample prompt with the object replacement you want.
- Queue the workflow.

## 3. What to judge

Do not judge this as the finished artwork. This is only the local edit worker.

Check:
1. Does the replacement look like it belongs in the photograph?
2. Does it respect the person's grip, scale and perspective?
3. Does it preserve the surrounding photographic texture?
4. Does the model make unwanted changes elsewhere in the crop?

The future controller will paste only the selected edit mask back into the full image, so the model is allowed to reinterpret the wider context crop but those extra changes will not be retained.

## 4. Do not do yet

- Do not render a long sequence.
- Do not use Wan I2V on the edited image yet.
- Do not install Florence/SAM custom nodes before the preflight report.
- Do not tune the Lab overlay around a poor edit.

First we need one genuinely convincing local replacement.
