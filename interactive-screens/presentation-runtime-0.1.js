// Each artwork owns its renderer, camera and simulation. Use its existing
// display controls rather than starting a second animation or tracking loop.
const active = new WeakMap();
const controls = {
  'critical-mass':    ['renderQuality', 'standard', 'high'],
  'pressure-field':   ['renderQuality', 'standard', 'high'],
  'flock':            ['furRender', 'fast', 'fine'],
  'unbound':          ['quality', 'performance', 'high'],
  'chromatic-reef':   ['renderScale', 'low', 'high'],
  'soft-contact':     ['renderMode', 'performance', 'realistic'],
  'nobody-lives-forever': ['pixelDensity', '0.5', '1']
};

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
  const key = doc.body.dataset.artwork || doc.location.pathname.split('/').find(k => Object.hasOwn(controls, k));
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
  const state = {control, responsive, detail, native:control?.value, dispose};
  active.set(frame, state);
  function dispose() {
    if (active.get(frame) !== state) return;
    active.delete(frame);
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
  if (!control?.isConnected || !['native', 'responsive', 'detail'].includes(profile)) return false;
  const value = state[profile];
  if (control.options && !Array.from(control.options).some(o => o.value === value)) return false;
  if (control.value === value) return true;
  control.value = value;
  const type = control.type === 'range' ? 'input' : 'change';
  const Event = control.ownerDocument.defaultView.Event;
  control.dispatchEvent(new Event(type, {bubbles:true}));
  return control.value === value;
}
