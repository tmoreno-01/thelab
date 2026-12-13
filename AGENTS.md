# LifeAfterLogic Lab — publishing policy

Every agent, chat and contributor working in this repository must follow this policy. Read LAB_VERSIONING.md before editing an experiment.

## One completed experiment per queue entry

- Do not push experiment changes straight to main. Work on a unique branch named lab-queue/<experiment>-<version>-<unique-suffix>, created from the latest main. Do not reuse another chat's branch.
- Commit the complete experiment, playable version archives, source snapshots, version navigation and any homepage tile changes on that branch. Read shared files from the current branch before editing; do not replace another experiment's tile.
- Open a pull request into main from the same repository. Keep unfinished work in draft. Once the complete change is ready, mark it ready for review and add the label lab-ready. This is the explicit request to publish that exact branch; do not merge it manually or push directly to main. The Lab publish queue workflow handles merging and GitHub Pages verification. After adding the label, add the exact PR comment `/lab-publish` to wake the worker immediately; the scheduled scan also picks up labelled PRs.
- Before reporting success, inspect the pull request's merge state and the associated workflow run. "Queued", "merged", and "deployed" are different states. Never claim a site is deployed if the build has not succeeded.
- Independent, exact homepage tile conflicts are handled automatically by the queue. For genuine conflicts, update the branch from current main, preserve concurrent edits and rerun relevant checks. The queue retains lab-ready and retries transient merge failures; do not remove the label unless publication is intentionally cancelled. Never force-push main. Never bypass a blocked deployment by pushing another incomplete change.
- Do not run multiple publication commands for one experiment. A single PR contains the complete change. Different experiments can be developed in parallel; the worker merges compatible ready PRs sequentially into a batch, then verifies one Pages deployment for the entire batch. Never use direct main pushes to speed up publication.

The queue requires a same-repository lab-queue/ branch and a non-draft PR labelled lab-ready. Repository infrastructure and workflows are administered separately. Existing chats that have not read these rules must be told to reload AGENTS.md. See LAB_PUBLISHING.md for the queue and recovery procedure.
