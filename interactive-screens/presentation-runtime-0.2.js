// Each artwork owns its renderer, camera and simulation. Use its existing
// display controls rather than starting a second animation or tracking loop.
const active = new WeakMap();
const controls = {
  'swell':    ['renderQuality', 'standard', 'high'],
  'breathing-room':   ['renderQuality', 'standard', 'high'],
  'soft-orbit':            ['furRender', 'fast', 'fine'],
  'loose-leaves':          ['quality', 'performance', 'high'],
  'coral-current':   ['renderScale', 'low', 'high'],
  'velvet-tides':     ['renderMode', 'performance', 'realistic'],
  'aftergrid': ['pixelDensity', '0.5', '1']
};

const aliases = new Map(Object.entries({
  "flock": "soft-orbit",
  "critical-mass": "swell",
  "pressure-field": "breathing-room",
  "unbound": "loose-leaves",
  "chromatic-reef": "coral-current",
  "soft-contact": "velvet-tides",
  "nobody-lives-forever": "aftergrid"
}));
export const canonicalWork = key => aliases.get(key) || key;

export function prepareFrame(frame) {
  // Only the selected work should fetch dependencies and allocate GPU buffers.
  frame.loading = 'eager';
  frame.style.display = 'block';
  frame.style.width = '100%';
}

export function attachRuntime(frame) {
  active.get(frame)?.dispose();
  const doc = frame.contentDocument;
  if (!doc?.body) return () => {};
  const key = doc.location.pathname.split('/').find(k => Object.hasOwn(controls, k)) || canonicalWork(doc.body.dataset.artwork);
  const [id, responsive, detail] = controls[key] || [];
  const control = id && doc.getElementById(id);
  // Keep offscreen history and control grids out of the paint path. The
  // simulation and tracking preview stay in normal layout at every size.
  const css = doc.createElement('style');
  css.textContent = `
    @supports (content-visibility:auto) and (contain-intrinsic-size:auto 1px) {
      .versions { content-visibility:auto; contain-intrinsic-size:auto 620px }
      .control-group { content-visibility:auto; contain-intrinsic-size:auto 210px }
    }
    #stage canvas:not(#landmarks) { touch-action:none; user-select:none; -webkit-user-select:none }
    button, select, input[type=range] { touch-action:manipulation }
  `;
  doc.head.append(css);
  // Keep adaptive rendering active where supported. Other installations
  // use their performance profile. Avoid starting a second animation loop.
  const native = control?.value;
  const exhibition = ['auto','adaptive'].includes(native) ? native : responsive;
  const state = {control, responsive, detail, native, exhibition, dispose};
  // Most works already gate their frame loop on stage visibility. Coral
  // has a native pause switch, so only undo pauses the host initiated.
  const stage = doc.getElementById('stage');
  const toggle = doc.getElementById('pause');
  let watch, suspended = false;
  if (key === 'coral-current' && stage && toggle) {
    watch = new frame.contentWindow.IntersectionObserver(([entry]) => {
      if (!frame.isConnected || !toggle.isConnected || toggle.disabled) return;
      const visible = entry.isIntersecting || doc.fullscreenElement || stage.classList.contains('expanded');
      if (!visible && toggle.textContent.trim() === 'Pause') {
        toggle.click();
        suspended = toggle.textContent.trim() === 'Play';
      } else if (visible && suspended) {
        suspended = false;
        if (toggle.textContent.trim() === 'Play') toggle.click();
      }
    });
    watch.observe(stage);
  }
  active.set(frame, state);
  function dispose() {
    if (active.get(frame) !== state) return;
    active.delete(frame);
    watch?.disconnect();
    css.remove();
    // Release the outgoing camera before the next work tries to acquire it.
    // Never pause capture on a material change or fullscreen transition.
    for (const video of doc.querySelectorAll('video')) {
      const source = video.srcObject;
      if (!source?.getTracks) continue;
      for (const track of source.getTracks()) track.stop();
      video.srcObject = null;
    }
  }
  return dispose;
}

export function setQuality(frame, profile) {
  const state = active.get(frame);
  const control = state?.control;
  if (!control?.isConnected || !['exhibition', 'native', 'responsive', 'detail'].includes(profile)) return false;
  const value = state[profile];
  if (control.options && !Array.from(control.options).some(o => o.value === value)) return false;
  if (control.value === value) return true;
  control.value = value;
  const type = control.type === 'range' ? 'input' : 'change';
  const Event = control.ownerDocument.defaultView.Event;
  control.dispatchEvent(new Event(type, {bubbles:true}));
  return control.value === value;
}
