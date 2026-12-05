# LifeAfterLogic Lab — Versioning Standard

This is a standing rule for every experiment published in the LifeAfterLogic Lab.

## Non-negotiable rule

**Never overwrite or discard an earlier experiment build.** Every meaningful iteration must be preserved and remain accessible from that experiment's own page.

## Publication rule

All completed versions must be submitted through the serial PR queue described in [LAB_PUBLISHING.md](LAB_PUBLISHING.md) and [AGENTS.md](AGENTS.md). Never push experiment changes directly to main.

## Required workflow

1. The first published iteration is `v.01`.
2. Before changing an existing build, preserve its exact source in that experiment's `versions/v.XX/source.html` (or the equivalent source files for multi-file projects).
3. Keep a playable archive at `versions/v.XX/`. Adjust only relative asset paths needed to make the archived copy run from its versioned URL; keep the exact original source separately.
4. Increment the version for each meaningful revision: `v.02`, `v.03`, and so on.
5. Add a prominent, visible **version switcher made of clickable buttons at the very bottom of every experiment page**. Include a button for every preserved playable version, make the current version unmistakable, and ensure each button opens that exact playable build. Repeat the switcher on archived version pages so visitors can move between versions from anywhere. Plain text links or a history list alone do not satisfy this requirement.
6. Add a short note for each archived version explaining what it contains and any known issues.
7. Check every version button from the current page and every archived page on desktop and mobile.
8. Do not call a build finished until the current page, playable archives, and bottom version switchers are committed and checked.

## Scope

This applies to all LifeAfterLogic Lab experiments: existing projects when they are next revised, and every new project from its first published version. Keep the history on the experiment page itself, not only in Git commit history.

## Current example

`stochastic-ink/` follows this structure: v.01, v.02 and v.03 are preserved as playable archives, with v.04 and v.05 preserved as playable archives and v.06 as the current WebGL2 curl-noise fluid particle-advection iteration.
