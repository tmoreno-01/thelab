# v.04 — Direct renderer recovery

Original capture first, then direct Gaussian deformation without the v.03 screen-space post-effect. Surface glow and CSS vignette replace post-processing. Manual original-splat bypass and conditional framebuffer-based blank detection (when a readable default framebuffer is available) provide recovery. Shader helper names prefixed to reduce collisions. Full PLY/browser GPU reproduction unavailable; no verified claim that the underlying regression is fixed.
