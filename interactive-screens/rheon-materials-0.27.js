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
  jelly: Object.freeze({
    hardening: 0.68, buckling: 0.56, redistribution: 0.66, coupling: 0.7, intake: 0.54, exhaust: 0.46,
    label: 'Elastic gel', soft: 2.20, jelly: 1.06, bulk: .42, weight: 1.40,
    viscosity: .19, spin: .34, drag: .082, rebound: .63, release: .62,
    friction: .19, restitution: .060, wallBounce: .53
  }),
  ultra: Object.freeze({
    hardening: 0.61, buckling: 0.76, redistribution: 0.72, coupling: 0.68, intake: 0.55, exhaust: 0.5,
    label: 'Supple gel', soft: 2.75, jelly: 1.20, bulk: .437, weight: 1.30,
    viscosity: .14, spin: .25, drag: .072, rebound: .72, release: .73,
    friction: .11, restitution: .065, wallBounce: .59
  }),
  extreme: Object.freeze({
    hardening: 0.55, buckling: 0.93, redistribution: 0.82, coupling: 0.65, intake: 0.5, exhaust: 0.5,
    label: 'Super squishy', soft: 3.30, jelly: 1.40, bulk: .45, weight: 1.30,
    viscosity: .08, spin: .13, drag: .06, rebound: .85, release: .82,
    friction: .015, restitution: .080, wallBounce: .64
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
