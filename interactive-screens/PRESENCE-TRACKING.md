# Aiming to Present / Presence tracking 1.2

Shared camera/model adapter for eight existing artworks. The host owns the camera and render loop. Choose Hands (up to 8), Full body (up to 6), Hands + body (6 hands and 6 poses), Presence (torso-only), Silhouette (sampled pose segmentation masks), or Motion (camera frame-difference zones) before starting tracking. Pose contacts are confidence-gated and assigned anonymous session-local slots, with native artwork mapping and stale-frame expiry. The preview overlays green skeletal landmarks. All video inference is local; model assets are fetched from public CDNs. No images are recorded or transmitted by this code.

Pose inference is rate-limited to roughly 10 Hz combined and 15 Hz body-only, with GPU-to-CPU fallback at model initialisation. Those rates and visitor counts are caps, not measured performance. Metric depth sensors, worker inference, projection calibration and physical venue testing are not implemented in 1.2. Silhouette mode uses sparse mask samples (not pixel-exact physics collisions); motion mode uses local frame differencing (not optical flow). Legacy hand model callbacks and artwork-specific gestures remain in place. Historic standalone versions are unchanged.

Manual QA: open each work, verify pointer baseline, enable each camera mode, check mirror, camera denial, stop/restart, switching works, fullscreen and two to six participants; verify simulation frame rate on target exhibition machine.

1.2: hand library only loads in hand/combined modes; stable hand IDs for Flock, Pressure Field and Critical Mass; deferred model disposal when startup is cancelled.

## Crowd 2.0

Choose Crowd and set 2–32 visitors (default 16). COCO-SSD detects people in each camera zone, assigns anonymous geometry-only slots and gives each visitor a core interaction. A single-person MediaPipe IMAGE pose model runs on selected crops within an adaptive inference budget; fresh wrists add contacts. Dual mode treats the first two distinct cameras as non-overlapping left/right zones, not calibrated spatial fusion. Overlapping coverage may count people twice. Synthetic mode generates animated visitor geometry through the same association and artwork mapping, without webcam or model inference. The capacity is a target, not a measured detector count. Actual webcam performance, metric depth, calibrated overlapping camera fusion, worker inference and RTMPose are not implemented or verified here.
