# RESET 068–070 — Adaptive

Preserves 065–067 (source blob fc616e55091fe530623d4e8d6dfb2e899e0dacc8). No Cargo source or media introduced. General research inspiration, not copied implementation:

- Gross & Blasius, Adaptive coevolutionary networks: a review (2008), https://doi.org/10.1098/rsif.2007.1229 — feedback between network dynamics and link strengths.
- Stigmergy, collective actions, and animal social spacing (2013), https://pmc.ncbi.nlm.nih.gov/articles/PMC3801015/ — persistent local traces influence later movement.
- Threshold release and local transfer in self-organized criticality, https://doi.org/10.1007/s11214-015-0155-x — informs the earlier queue and recovery layer; RESET is not claimed to be a critical system.

A small population of travelling ribbons navigates four-connected material cells, with exclusive head occupancy. Each region has 32 learned action values: eight movement policies in four local contexts. Successful moves, novel destinations and actual border crossings reinforce the selected policy; blockage and revisiting penalize it. Values decay slowly. Exploration remains active. Successful routes strengthen port preferences. The state is seed-local, session-local, and not a neural network or subjective aesthetic evaluator.

Each ribbon retains its incoming direction through a border, then adopts the host's learned style. Learned preferences can modify one regional lane's movement grammar and tempo. Movement decisions persist in short phrases, avoiding random per-pixel jitter. A bounded second plane of the existing route texture drives narrow feedback lanes; no additional fragment sampler unit. Protected cores, anchors, quiet sections and native motifs remain. Each profile limits its active ribbon footprint to 4%, 5.6% or 7% of the cell lattice. GPU feedback remains frame-rate dependent; CPU fallback approximates earlier behaviours and does not reproduce the new pixel feedback.

Validation: twelve layouts, browser GPU checks, adaptive policy counters, crossings, local changes, conserved earlier particle population, route budgets, screenshots, 120 seconds of accelerated simulation and gallery navigation. These are technical tests, not proof of aesthetic quality, true life or legal clearance.
