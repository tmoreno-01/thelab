#!/usr/bin/env python3
"""Serialize trusted, ready lab PRs and verify branch-based Pages publication."""
import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

REPO = os.environ["GITHUB_REPOSITORY"]
TOKEN = os.environ["GH_TOKEN"]
API = os.environ.get("GITHUB_API_URL", "https://api.github.com")
ROOT = f"/repos/{REPO}"
LABEL = "lab-ready"
PREFIX = "lab-queue/"
POLL_SECONDS = 15
BUILD_TIMEOUT = 900

class APIError(RuntimeError):
    def __init__(self, status, message):
        super().__init__(f"GitHub API {status}: {message}")
        self.status = status

def api(method, path, data=None):
    req = urllib.request.Request(
        API + path,
        data=None if data is None else json.dumps(data).encode(),
        headers={"Authorization": f"Bearer {TOKEN}",
                 "Accept": "application/vnd.github+json",
                 "Content-Type": "application/json",
                 "X-GitHub-Api-Version": "2022-11-28"},
        method=method)
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            raw = response.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        raise APIError(exc.code, exc.read().decode(errors="replace")) from None

def log(message):
    print(message, flush=True)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf8") as f:
            f.write(message.replace("\n", " ") + "\n\n")

def ensure_label():
    try:
        api("GET", ROOT + "/labels/" + LABEL)
    except APIError as exc:
        if exc.status != 404:
            raise
        try:
            api("POST", ROOT + "/labels", {
                "name": LABEL, "color": "0e8a16",
                "description": "Complete lab experiment; publish through the serial queue"})
        except APIError as err:
            if err.status != 422:
                raise
            api("GET", ROOT + "/labels/" + LABEL)

def ready_prs():
    results = []
    page = 1
    while True:
        chunk = api("GET", ROOT + f"/pulls?state=open&base=main&sort=created&direction=asc&per_page=100&page={page}")
        for p in chunk:
            if eligible(p):
                results.append(p["number"])
        if len(chunk) < 100:
            break
        page += 1
    return sorted(results)

def eligible(p):
    head = p.get("head", {})
    return (p.get("state") == "open" and not p.get("draft")
            and p.get("base", {}).get("ref") == "main"
            and (head.get("repo") or {}).get("full_name", "").lower() == REPO.lower()
            and head.get("ref", "").startswith(PREFIX)
            and p.get("author_association") in ("OWNER", "MEMBER", "COLLABORATOR")
            and LABEL in {x["name"] for x in p.get("labels", [])})

def main_sha():
    return api("GET", ROOT + "/git/ref/heads/main")["object"]["sha"]

def pages_info():
    site = api("GET", ROOT + "/pages")
    if site.get("build_type") != "legacy" or site.get("source", {}).get("branch") != "main":
        raise RuntimeError("The serial queue currently requires Pages: Deploy from a branch / main. No PR was merged. Check Settings > Pages.")
    return site

def latest_build():
    try:
        return api("GET", ROOT + "/pages/builds/latest")
    except APIError as exc:
        if exc.status == 404:
            return {}
        raise

def verify_build(sha):
    """Wait for the intended main commit; request an explicit build if needed."""
    requested = False
    end = time.monotonic() + BUILD_TIMEOUT
    while time.monotonic() < end:
        if main_sha() != sha:
            raise RuntimeError("Main changed outside the queue. Stop; rerun after the other writer finishes.")
        b = latest_build()
        status = b.get("status")
        if b.get("commit") == sha and status == "built":
            log(f"Pages build verified: {sha[:12]}")
            return
        if b.get("commit") == sha and status == "errored" and requested:
            raise RuntimeError(f"Pages build failed for {sha[:12]}; inspect Pages build logs.")
        if not requested and status not in ("queued", "building"):
            api("POST", ROOT + "/pages/builds")
            requested = True
            log(f"Requested Pages build for {sha[:12]}")
        time.sleep(POLL_SECONDS)
    raise RuntimeError(f"Pages did not confirm {sha[:12]} within the build timeout; queue paused. No further PR was merged.")

def defer_pr(number, reason):
    log(f"PR #{number} returned for attention: {reason}")
    api("POST", ROOT + f"/issues/{number}/comments", {
        "body": "Lab publish queue: " + reason + "\n\nThe branch and all commits remain intact. Resolve the issue, then re-add the `lab-ready` label to requeue."})
    try:
        api("DELETE", ROOT + f"/issues/{number}/labels/{LABEL}")
    except APIError as exc:
        if exc.status != 404:
            raise

def changed_paths(number):
    result = []
    for page in range(1, 31):
        chunk = api("GET", ROOT + f"/pulls/{number}/files?per_page=100&page={page}")
        for f in chunk:
            result.append(f["filename"])
            if f.get("previous_filename"):
                result.append(f["previous_filename"])
        if len(chunk) < 100:
            return result
    raise RuntimeError("PR file list exceeds the validation limit; review manually.")

def protected_path(path):
    return path.startswith(".github/") or path in {
        "AGENTS.md", "LAB_PUBLISHING.md", "LAB_VERSIONING.md",
        "scripts/lab-publish-queue.py"}

def run():
    ensure_label()
    queue = ready_prs()
    site = pages_info()
    log("Pages source confirmed: main " + site.get("source", {}).get("path", "/"))
    if not queue:
        log("No ready lab pull requests; checking current deployment for recovery.")
        verify_build(main_sha())
        return
    # Merge compatible ready changes first; only the final batch needs deployment.
    current = main_sha()
    log("Ready publication requests: " + ", ".join(f"#{number}" for number in queue))
    merged_numbers = []
    for number in queue:
        p = api("GET", ROOT + f"/pulls/{number}")
        if not eligible(p):
            continue
        if any(protected_path(path) for path in changed_paths(number)):
            defer_pr(number, "This PR changes repository infrastructure; publish that separately after review.")
            continue
        for _ in range(12):
            if p.get("mergeable") is not None:
                break
            time.sleep(3)
            p = api("GET", ROOT + f"/pulls/{number}")
        if not eligible(p):
            continue
        if p.get("mergeable") is not True:
            defer_pr(number, "GitHub could not confirm a clean merge. Update from latest main and check conflicts.")
            continue
        if main_sha() != current:
            raise RuntimeError("Main changed outside the queue; no further merge attempted.")
        head = p["head"]["sha"]
        try:
            merged = api("PUT", ROOT + f"/pulls/{number}/merge", {
                "sha": head, "merge_method": "merge",
                "commit_title": f"Lab publish #{number}: {p['title'][:150]}"})
        except APIError as exc:
            if exc.status in (405, 409, 422):
                defer_pr(number, "GitHub rejected the merge (conflict, changed head or branch rule). Check the PR and requeue.")
                continue
            raise
        if not merged.get("merged"):
            defer_pr(number, "GitHub reported that the merge did not complete.")
            continue
        current = merged["sha"]
        merged_numbers.append(number)
        log(f"Merged PR #{number}: {current[:12]}; added to deployment batch.")
    # Even if every PR was deferred, verify current main for recovery.
    log("Verifying one Pages deployment for the batch: " + (", ".join(f"#{n}" for n in merged_numbers) or "current main"))
    verify_build(current)
    for number in merged_numbers:
        log(f"PR #{number} published in verified batch {current[:12]}.")
    log("Queue batch complete.")

if __name__ == "__main__":
    try:
        run()
    except Exception as exc:
        log(f"Queue stopped: {exc}")
        raise
