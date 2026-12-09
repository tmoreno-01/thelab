# Never Twice — implementation plan

**Working title:** Never Twice  
**Build target:** v.03 production prototype (the current v.02 interface remains preserved)  
**Machine:** Windows desktop, RTX 3090 FE (24 GB VRAM)  
**Production principle:** one image, a living temporal field, recursively rewritten local regions, and a visible record of machine attention.

---

## 1. Artistic direction

Never Twice should combine two different ideas without copying either project.

### What the references actually contribute

**Eastern Promises (2023)** is a moving-image series trained on more than 8,000 nineteenth-century European Orientalist paintings. The artist describes eleven moving-image works generated from that model, with object recognition, classification, clustering and data-analysis visualisations. This is the reference for the image having a continuous generative life and for the data language inhabiting the image.

**VISIONS (2024–25)** began with a painting, selected local regions, described them, replaced them, then analysed the changed image again. Its early rule was: change something inside a square, pause, then move elsewhere. The final production system used Florence, CLIP, MiniCPM and SAM for perception/segmentation, FLUX.1 Fill for local generation, Python for orchestration, and TouchDesigner for presentation. Its final browser artworks played pre-generated patches and state data rather than running the production models on every viewer click.

These are related but technically distinct works. Never Twice should borrow the *questions* they raise, not their imagery, dataset, interface or exact workflow.

### Our direction

**A photograph or painting that slowly acquires a different memory of itself.**

The composition stays recognisable for a long time. The image has a quiet, almost continuous movement — a slight shift in light, fabric, foliage, smoke, water or painted texture — while a second process keeps selecting and rewriting individual details.

Some regions are unusually volatile and are revisited several times. Other regions act as anchors and resist change. A replacement can introduce a new object, which can then become the source of another misreading. The work gradually drifts away from the source without turning into a generic full-frame morph.

The three clocks are:

1. **Living field:** very subtle continuous motion across the image.
2. **Mutation clock:** one selected region changes, settles, and is sometimes revisited.
3. **Attention clock:** a square/contour scan moves, pauses, labels the region and reveals the system's interpretation.

The data marks must come from real processing and saved state. No decorative fake detections or made-up confidence numbers.

---

## 2. Production architecture

Keep the production system separate from the Lab player. The local Windows machine generates the artwork; the Lab page plays the finished video and reads its manifest.

~~~text
SOURCE IMAGE
    |
    +-- PERCEPTION
    |     Florence-2: dense captions, phrase grounding, region proposals
    |     SAM 2.1: object/part masks
    |     CLIP: text/image comparison and semantic displacement
    |     optional DINOv2: visual-feature similarity and drift checks
    |
    +-- REGION GRAPH
    |     objects, subparts, masks, context windows
    |     parent/child and spatial relationships
    |     mutation count, lineage, anchor/volatile weights
    |
    +-- MUTATION SCHEDULER
    |     chooses one region
    |     chooses a replacement concept
    |     decides whether to revisit or follow a newly revealed region
    |
    +-- LOCAL EDIT WORKER
    |     ComfyUI + FLUX.2 Klein 4B
    |     edit a context crop
    |     composite only the expanded edit mask back into the image
    |
    +-- RE-READ + QUALITY GATE
    |     analyse the altered region again
    |     update the region graph and lineage
    |     reject bad edits / retry
    |
    +-- MOTION PLATE
    |     Wan 2.2 I2V: one low-motion, locked-camera base plate
    |     optical-flow tracking moves masks/patches with the subtle motion
    |
    +-- RENDER + MANIFEST
          image states, patches, scan path, actual measurements
          MP4 + stills + JSON manifest
                    |
                    v
              NEVER TWICE LAB PLAYER
~~~

### Separation of responsibilities

- **Python controller:** orchestration, state, selection, quality checks, file management and ComfyUI API calls.
- **ComfyUI:** executes the image-edit model and the Wan motion workflow.
- **Analysis environment:** Florence-2, SAM2 and CLIP; run sequentially and unload models before generation where possible.
- **Compositor:** blends generated patches into the source and tracks them through the low-motion plate.
- **Lab page:** visualises the real manifest and plays the finished artwork. It does not pretend to run AI inference in the browser.

This avoids one enormous ComfyUI graph and makes the system debuggable.

---

## 3. Model choices

### Region perception

| Role | First choice | Why |
|---|---|---|
| Dense visual reading | Florence-2 Large | Describes local content and can ground phrases to image regions |
| Masks | SAM 2.1 Small | Turns candidate regions into usable silhouettes |
| Semantic comparison | CLIP ViT-L/14 | Compares crops with descriptions and measures semantic displacement |
| Optional feature check | DINOv2 | Helps detect whether the overall visual structure is drifting |

Do not use COCO-SSD as the main intelligence. It has a small fixed object vocabulary and is not suited to painterly, ambiguous or partially formed details.

GroundingDINO is a possible later addition if Florence phrase grounding does not find enough useful regions. Do not install it in the first pass unless the preflight or first tests show a real need.

### Local image editing

**Default: FLUX.2 Klein 4B Base (FP8).**

- Official ComfyUI workflow uses flux-2-klein-base-4b-fp8.safetensors, qwen_3_4b.safetensors and full_encoder_small_decoder.safetensors.
- The model is small enough to be a sensible first target for the RTX 3090.
- The FLUX.2 Klein 4B weights are Apache 2.0, a better default for a studio project that may later be published or commercialised.
- This is instruction-based image editing, not native masked inpainting. We will give it a larger context crop, then paste only the allowed edit area back into the full image. The crop gives the model context; the mask controls what survives.

**Benchmark option, not the default: FLUX.1 Fill dev.** It is closer to the reference's local inpainting worker and has a dedicated fill workflow, but its model licence is non-commercial. Do not build the studio's default pipeline around it unless the licence is separately resolved.

### Motion

Use the user's existing **Wan 2.2 I2V 14B** for one restrained motion plate. This is not the mutation engine. It supplies the subtle movement that makes the image feel alive.

- Locked camera; no zoom, pan or reframing.
- Low motion: small atmospheric and material movement only.
- No intended semantic replacement in this pass.
- Optical flow tracks the edit regions and generated patches across the plate.
- If the motion plate changes faces, object identity or composition too much, reject it and fall back to the static plate plus subtle procedural movement.

Do not use RIFE as the first solution to mutation transitions. It can be tested later, but the scan/reveal and hold timing should establish the artwork's rhythm first.

---

## 4. Original LifeAfterLogic behaviour

### A. Volatility map

Each region gets an artist-controlled volatility weight. The scheduler is allowed to revisit some regions repeatedly.

Initial weighting:

- held objects / distinct props: high
- small background objects and accessories: medium-high
- clothing and nearby materials: medium
- architecture and distant scenery: low-medium
- face and hands: protected by default
- pose and main silhouette: strong anchors

The user can override the weights. A region may mutate 2–4 times in a short test. Newly created objects can enter the candidate pool.

### B. Semantic inheritance

A replacement is not simply a random new object. It inherits one or more traits from the old region:

- silhouette
- material
- colour
- function
- nearby context
- a deliberately incorrect machine interpretation

Examples: a ceramic vessel becomes a small electronic device but retains its curved profile; a flower becomes a sensor-like structure while retaining petal geometry; a window becomes a screen while retaining the architecture around it.

### C. Residual memory

The previous form can leave a faint material or shape trace in the new one. This should be a controllable generation instruction and a brief visual afterimage during the reveal, not a permanent ghost overlay on every object.

### D. Contagion

A changed region slightly increases the chance that nearby regions will be selected. The system can spread through connected details without indiscriminately rewriting the whole frame.

### E. Branching memory

Store each successful mutation as a node in a graph. The first exported film follows one authored path through that graph; later versions can expose alternative paths and let viewers choose a region to revisit.

---

## 5. Real data language

The visual layer should be made from actual values:

- region contour and mask
- context rectangle and retained edit rectangle
- Florence caption / grounded phrase
- SAM mask score or proposal metadata where available
- CLIP similarity between the crop and candidate descriptions
- semantic displacement between before/after crops
- actual pixel-change map
- palette-cluster changes
- mutation count and region lineage
- optical-flow vectors from the motion plate
- accepted/rejected generation and retry history

Separate measured values from artist-authored controls. For example, anachronism_bias is a control, not a measured scientific score. semantic_displacement can be measured using image/text embeddings and must be labelled as a model-derived similarity measure, not objective truth.

Visual language:
- moving square scan cells and sparse crosshair marks
- fine region contours, not heavy bounding boxes
- tiny IDs, short labels and coordinates
- a restrained patch/lineage graph
- a cumulative change field
- small colour-cluster diagrams
- occasional crop/patch previews
- brief pauses after a replacement so the viewer can register the difference

Avoid a generic dashboard squeezed beside the image. The image should remain dominant; data should appear to belong to the artwork.

---

## 6. First production settings

The first useful test is not 100 mutations. It is one source image and a short, inspectable sequence.

| Parameter | First target |
|---|---:|
| Source image | 1 archival photograph or painting |
| Working long edge | 1024 px |
| Mutation events | 10–12 |
| Regions changed at once | 1 |
| Repeat visits | 2–4 on selected volatile regions |
| Typical edit area | 2–15% of image |
| Context crop | about 1.8–2.2× the edit rectangle |
| Feather | 24–40 px at working resolution |
| Motion plate | 81 frames, 16 fps, 480×832 portrait or matching source ratio |
| Film duration | about 25–40 seconds |
| Camera | locked |
| First motion level | very subtle; calibrate from test renders |

These are starting targets, not promises about Wan or the editor's exact output. The first test should compare a static plate against one Wan motion plate.

---

## 7. Quality gates

A generated replacement is not automatically accepted.

1. **Outside-mask preservation:** pixels outside the feathered composite region must remain unchanged.
2. **Anchor protection:** faces, hands and pose structure are protected unless the run config explicitly allows them.
3. **Context fit:** the new patch must inherit lighting, grain, perspective and palette from the context crop.
4. **Semantic change:** CLIP/image-text comparison should confirm that the edit moved toward the intended concept. Keep the raw scores in the manifest.
5. **Visual drift:** compare global DINOv2 features and image structure to detect when the whole composition is changing too quickly.
6. **Retry:** if a patch fails, retry with a revised prompt or crop; do not silently accept a poor edit.
7. **Manual review:** preserve rejected attempts separately so we can see why the system failed.

The first controller should favour a good edit over speed. A bad patch repeated ten times is not a successful system.

---

## 8. Output structure

~~~text
never_twice/
  input/
    source.png
  runs/
    run_001/
      source/
      motion/
        base_plate.mp4
        flow/
      frames/
        state_000.png
        state_001.png
      regions/
        region_0001/
          mask.png
          context_before.png
          generated_crop.png
          retained_patch.png
      atlas/
        masks.png
        mutations.png
      metadata/
        run_config.json
        regions.json
        transitions.json
        run_manifest.json
      render/
        never_twice_run_001.mp4
        preview.mp4
        contact_sheet.webp
~~~

Save the source, every accepted patch, the before/after crop, mask, prompt, seed, model identifier and QA result. Do not store only a flattened MP4.

---

## 9. Build milestones

### M0 — environment preflight (now)
- Detect ComfyUI root and API.
- Record GPU, VRAM, installed models and available core nodes.
- Check whether the existing Wan 2.2 I2V models are present.
- Download only the selected FLUX.2 Klein dependencies if missing.

### M1 — one local mutation
- Load one source photograph.
- Generate region proposals and masks.
- Choose one region.
- Edit a context crop.
- Composite only the expanded mask.
- Save source, mask, patch, before/after and manifest.
- Success means the object changes convincingly and the rest of the photograph remains intact.

### M2 — recursive sequence
- Re-read the changed image.
- Add newly revealed objects to the region graph.
- Run 10–12 mutations with a volatility map and selected repeated regions.
- Reject/retry weak edits.

### M3 — living image and scan performance
- Generate a subtle Wan 2.2 motion plate.
- Track regions and patches with optical flow.
- Build the attention scan, timed pauses, patch reveals, data readouts and sound.
- Compare static and subtle-motion versions.

### M4 — Lab player
- Load MP4 and manifest.
- Show real region labels, masks, prompts, patch lineage and measured drift.
- Add source/current comparison, mutation timeline and version history.
- Keep the original v.01 and v.02 playable archives intact.

---

## 10. What is automated, and what still needs one user action

**Automated by the planned controller:** image analysis, candidate ranking, region selection, concept selection, ComfyUI calls, patch compositing, retries, region re-analysis, lineage, manifest, MP4 render and contact sheet.

**One-time user action:** run the preflight script (or connect the desktop through a managed host agent) so we can inspect the actual ComfyUI install. No desktop host is currently connected to this chat, so I cannot safely install files or launch ComfyUI on the PC directly.

The preflight and model downloader are provided alongside this plan. Once the report comes back, the next deliverable is the actual controller and its ComfyUI worker workflow, tailored to the installed ComfyUI version rather than guessed node names.

---

## References

- https://orkhan.art/catalog/collections/visions/casestudy
- https://www.orkhan.art/catalog/collections/eastern-promises
- https://comfy.org/hub/workflows/flux-2-klein-4b-image-edit-cc078724f871/
- https://huggingface.co/black-forest-labs/FLUX.2-klein-4B
