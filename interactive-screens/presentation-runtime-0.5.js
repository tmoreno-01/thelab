// Drive native renderer controls. Keep exactly one active stage and tracking loop.
// Native quality values in order: Low / Default / High / Super High.
// Lights: studio, soft, contrast, edge light, low key. The pixel work uses its
// phosphor palette equivalents. Each scene retains its additional native looks.
const profiles = ['low','default','high','super'];
const gels = ['renderQuality',['standard','standard','high','high'],['1','0','2','4','5']];
const controls = {
  'stretched-personalities': ['renderQuality',profiles,['studio','soft','contrast','edge','low']],
  'chain-reaction': gels,
  'pressure-field': gels,
  'ruffled': ['furRender',['fast','adaptive','fine','fine'],['7','1','2','3','6']],
  'unbound': ['quality',['performance','auto','high','ultra'],['studio','soft','contrast','rim','low']],
  'tidal-bloom': ['renderScale',['low','auto','high','high'],['overhead','balanced','dramatic','side','cool']],
  'against-the-grain': ['renderMode',['performance','performance','realistic','realistic'],['studio','overcast','contrast','rim','side']],
  'signal-drift': ['pixelDensity',['0.4','0.65','1','2'],['0','1','2','5','4']]
};
const aliases = new Map(Object.entries({
  'restless-matter':'stretched-personalities', flock:'ruffled', 'soft-orbit':'ruffled',
  'critical-mass':'chain-reaction', swell:'chain-reaction',
  'breathing-room':'pressure-field', 'loose-leaves':'unbound',
  'chromatic-reef':'tidal-bloom', 'coral-current':'tidal-bloom',
  'soft-contact':'against-the-grain', 'velvet-tides':'against-the-grain',
  'nobody-lives-forever':'signal-drift', aftergrid:'signal-drift'
}));
export const canonicalWork = key => aliases.get(key) || key;
const active = new WeakMap();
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
  const [id, values, lights] = controls[key] || [];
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
  const state = {control, values, lights, dispose, defaultValue:control?.value};
  // Most works already gate their frame loop on stage visibility. Coral
  // has a native pause switch, so only undo pauses the host initiated.
  const stage = doc.getElementById('stage');
  const toggle = doc.getElementById('pause');
  let watch, suspended = false;
  if (key === 'tidal-bloom' && stage && toggle) {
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

function apply(control, value) {
  if (!control?.isConnected || !value) return false;
  if (control.options && !Array.from(control.options).some(o => o.value === value)) return false;
  if (control.value === value) return true;
  control.value = value;
  const Event = control.ownerDocument.defaultView.Event;
  control.dispatchEvent(new Event('input', {bubbles:true}));
  if (control.type !== 'range') control.dispatchEvent(new Event('change', {bubbles:true}));
  return control.value === value;
}

export function setQuality(frame, profile) {
  const state = active.get(frame);
  const i = profiles.indexOf(profile);
  if (!state || i < 0) return false;
  const win = frame.contentWindow;
  const changed = (win.labRenderQuality || 'default') !== profile;
  win.labRenderQuality = profile;
  const applied = apply(state.control, profile==='default'?state.defaultValue:state.values?.[i]);
  // A pair of presets can share a shader and differ in pixel budget alone.
  if (changed) win.dispatchEvent(new win.Event('resize'));
  return applied;
}

export function connectLighting(frame, menu, onSelect) {
  const native = frame.contentDocument.querySelector('select#lighting');
  const values = active.get(frame)?.lights;
  if (!native || !values) return null;
  const names = ['studio','soft','contrast','edge','low'];
  const initial = native.value;
  const mapped = new Map([['default',initial], ...names.map((name,i)=>[name,values[i]])]);
  // Keep access to extra native presets without changing the common ordering.
  const extra = document.createElement('optgroup');
  extra.label = 'Artwork lighting';
  menu.querySelector('optgroup')?.remove();
  for (const option of native.options) {
    if (values.includes(option.value)) continue;
    const id = 'native-' + option.value;
    mapped.set(id,option.value);
    extra.append(new Option(option.text,id));
  }
  if (extra.children.length) menu.append(extra);
  let changing = false;
  function select(mode) {
    menu.value = mapped.has(mode) ? mode : 'default';
    changing = true;
    try { apply(native, mapped.get(menu.value)); }
    finally { changing = false; }
  }
  menu.onchange = () => { select(menu.value); onSelect(menu.value); };
  native.addEventListener('change', () => {
    if (changing || !native.isConnected || !frame.isConnected) return;
    menu.value = Array.from(mapped).find(([,value]) => value === native.value)?.[0] || 'default';
    onSelect(menu.value);
  });
  return select;
}
