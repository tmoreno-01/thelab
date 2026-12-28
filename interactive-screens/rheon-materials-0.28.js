// Shared simulation presets. The keys are stable in saved links and display embeds.
// Weight scales inertia relative to the scene's body masses. Wall bounce and
// body-to-body restitution control different contact responses.
export const materials = Object.freeze({
  original: Object.freeze({
    hardening: 0.92, buckling: 0.12, redistribution: 0.32, coupling: 0.82, intake: 0.42, exhaust: 0.48,
    label: 'Firm rubber', soft: .26, jelly: .78, bulk: .47, weight: 1.55,
    viscosity: .09, spin: .57, drag: .046, rebound: .93, release: .92,
    friction: .22, restitution: .115, wallBounce: .76
  }),
  alien: Object.freeze({
    hardening: 0.78, buckling: 0.32, redistribution: 0.48, coupling: 0.76, intake: 0.45, exhaust: 0.45,
    label: 'Soft silicone', soft: .73, jelly: .92, bulk: .46, weight: 1.45,
    viscosity: .18, spin: .52, drag: .072, rebound: .73, release: .75,
    friction: .30, restitution: .075, wallBounce: .56
  }),
  foam: Object.freeze({
    label: 'Memory foam',
    soft: 1.35, jelly: 0.96, bulk: 0.24, weight: 1.15, viscosity: 0.66, spin: 0.69,
    drag: 0.16, rebound: 0.22, release: 0.24, friction: 0.42, restitution: 0.015, wallBounce: 0.23,
    hardening: 0.35, buckling: 0.72, redistribution: 0.28, coupling: 0.44, intake: 0.25, exhaust: 0.29
  }),
  jelly: Object.freeze({
    hardening: 0.68, buckling: 0.56, redistribution: 0.66, coupling: 0.7, intake: 0.54, exhaust: 0.46,
    label: 'Elastic gel', soft: 2.20, jelly: 1.06, bulk: .42, weight: 1.40,
    viscosity: .19, spin: .34, drag: .082, rebound: .63, release: .62,
    friction: .19, restitution: .060, wallBounce: .53
  }),
  latex: Object.freeze({
    label: 'Balloon latex',
    soft: 2.45, jelly: 1.14, bulk: 0.47, weight: 0.85, viscosity: 0.075, spin: 0.26,
    drag: 0.048, rebound: 0.91, release: 0.88, friction: 0.085, restitution: 0.1, wallBounce: 0.78,
    hardening: 0.97, buckling: 0.44, redistribution: 0.94, coupling: 0.81, intake: 0.88, exhaust: 0.71
  }),
  ultra: Object.freeze({
    hardening: 0.61, buckling: 0.76, redistribution: 0.72, coupling: 0.68, intake: 0.55, exhaust: 0.5,
    label: 'Supple gel', soft: 2.75, jelly: 1.20, bulk: .437, weight: 1.30,
    viscosity: .14, spin: .25, drag: .072, rebound: .72, release: .73,
    friction: .11, restitution: .065, wallBounce: .59
  }),
  putty: Object.freeze({
    label: 'Heavy putty',
    soft: 3, jelly: 1.25, bulk: 0.39, weight: 1.9, viscosity: 0.54, spin: 0.58,
    drag: 0.18, rebound: 0.26, release: 0.32, friction: 0.39, restitution: 0.02, wallBounce: 0.26,
    hardening: 0.25, buckling: 0.87, redistribution: 0.55, coupling: 0.47, intake: 0.32, exhaust: 0.24
  }),
  classic: Object.freeze({
    hardening: 0.55, buckling: 0.93, redistribution: 0.82, coupling: 0.65, intake: 0.5, exhaust: 0.5,
    label: 'Classic jelly', soft: 3.30, jelly: 1.40, bulk: .45, weight: 1.30,
    viscosity: .08, spin: .13, drag: .06, rebound: .85, release: .82,
    friction: .015, restitution: .080, wallBounce: .64
  }),
  pudding: Object.freeze({
    label: 'Pudding',
    soft: 3.95, jelly: 1.40, bulk: 0.43, weight: 1.65, viscosity: 0.32, spin: 0.32,
    drag: 0.105, rebound: 0.53, release: 0.51, friction: 0.18, restitution: 0.045, wallBounce: 0.42,
    hardening: 0.29, buckling: 0.96, redistribution: 0.87, coupling: 0.51, intake: 0.42, exhaust: 0.36
  }),
  extreme: Object.freeze({
    label: 'Super squishy',
    soft: 4.5, jelly: 1.4, bulk: 0.46, weight: 1.35, viscosity: 0.055, spin: 0.11,
    drag: 0.05, rebound: 0.87, release: 0.86, friction: 0.02, restitution: 0.08, wallBounce: 0.66,
    hardening: 0.22, buckling: 1, redistribution: 0.95, coupling: 0.47, intake: 0.53, exhaust: 0.49
  })
});

export function populateMaterials(select, selected = new URL(select.ownerDocument.URL).searchParams.get('material')) {
  const option = (key, label) => {
    const el = select.ownerDocument.createElement('option');
    el.value = key;
    el.textContent = label;
    return el;
  };
  select.replaceChildren(option('custom', 'Custom'),
    ...Object.entries(materials).map(([key, p]) => option(key, p.label)));
  select.value = Object.hasOwn(materials, selected) ? selected : 'extreme';
}
