# Lab publication queue

**All experiment changes must be submitted to this queue.** Development can happen simultaneously in multiple chats; publishing cannot.

## Submit an experiment

1. Fetch current main; create a unique same-repository branch such as lab-queue/pigment-weather-v08-<suffix>.
2. Commit the entire experiment update on that branch (including source archives, playable versions, buttons and homepage updates). Do not edit main from an experiment chat.
3. Open a non-draft pull request from this branch into main. Review the diff and run relevant checks.
4. Apply the lab-ready label. If it is unavailable, run the Lab publish queue workflow manually once to initialise it. The label is the publication request; don't apply it to incomplete work.
5. Add an exact `/lab-publish` comment to the PR to wake the worker immediately (trusted contributor only). The label is still the only publication request; a scheduled scan every five minutes also picks up labelled PRs. Check the PR and Actions run. Only say "published" when its Pages build has been verified.

The queue scans open, non-draft, labelled PRs from trusted contributors, only from the same repository and the lab-queue/ prefix. It processes ready PRs in ascending PR-number order (oldest-created first), sequentially merges every compatible ready PR in the snapshot, automatically reconciles exact independent homepage tile replacements and defers genuine conflicts without blocking unrelated PRs, then requests and verifies one Pages build for the final batch commit. It does not wait for a separate deployment between merges. Requests arriving during a batch remain queued for the next worker. Pending PRs persist even if an Actions run is cancelled. Scheduled runs and manual dispatch recover pending work. The shared Actions concurrency group is lab-publication, with one active worker and at most one pending wake-up; no active worker is cancelled. Replacing pending wake-ups cannot lose publication requests because the labelled PRs are the durable queue. The worker runs from the trusted main branch, using a scheduled scan, a trusted PR comment, manual dispatch or a queue-infrastructure push. The pull_request_target wake-up was removed after repeated pre-job startup failures. Queue entries are not deleted if a workflow is interrupted.

## Status and recovery

- Queue: https://github.com/tmoreno-01/thelab/pulls?q=is%3Apr+is%3Aopen+label%3Alab-ready
- Worker: https://github.com/tmoreno-01/thelab/actions/workflows/lab-publish-queue.yml
- Pages: https://github.com/tmoreno-01/thelab/settings/pages

If a PR has a homepage-only conflict, the worker can merge exact independent tile changes onto the PR branch without modifying other experiments. Genuine conflicts or protected infrastructure changes are deferred with a comment and the lab-ready label removed. After automatic reconciliation, the worker waits for GitHub to report the exact updated head as mergeable. Transient merge rejections (405, 409, 422) are retried with bounded backoff; unsettled or rejected requests retain the lab-ready label for the next scan. A branch already containing main is not treated as a content conflict. Pages verification polls every five seconds. Genuine overlapping changes still require manual reconciliation. The PR, branch and commits remain intact. Resolve the problem and re-add the label. A failed Pages build or unexpected direct change to main stops that worker run; pending PRs remain ready and merged PRs remain in main. The next run can merge other ready PRs before verifying the resulting main commit; when no PRs are ready it verifies current main to recover interrupted deployments. If a build never succeeds, fix the build rather than bypassing the queue.

## Repository configuration

The worker supports Pages configured as **Deploy from a branch / main**. It checks this configuration before merging and requests a Pages build explicitly via the API, since merges performed with GITHUB_TOKEN do not automatically trigger normal push-based Pages builds. It verifies the Pages build commit, not browser rendering or a complete visual smoke test. If Pages is configured for a custom Actions deployment instead, the worker stops and needs an adapted deployment step.

The workflow uses the default GitHub Actions token with repository contents, pull requests, issues and Pages write permissions. It does not execute PR code or check out PR branches. Only trusted same-repository PRs can enter; workflow and queue-policy changes must be reviewed separately.

**Important:** AGENTS.md is the repository-wide convention, not branch protection. GitHub's branch/ruleset settings must be configured separately by the owner to prohibit direct pushes to main (including any agent/app bypasses), while allowing the trusted queue to merge PRs. Existing chats that ignore the policy may still bypass the queue until then. Do not enable a protection rule that also blocks the queue's merge token without arranging a compatible bypass or required checks.

For an infrastructure change, work from fresh main and coordinate separately from the experiment queue. Never force-push main. Do not delete earlier playable versions.

No external paid service is required.
