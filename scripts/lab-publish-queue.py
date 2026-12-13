#!/usr/bin/env python3
"""Serialize trusted, ready lab PRs and verify branch-based Pages publication."""
import base64
import json
import re
import sys
import urllib.parse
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
POLL_SECONDS = 5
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


def apply_tile_patch(home, patch):
    """Only exact replacements of independent, single-line project tiles."""
    changes = []
    removed = []
    added = []
    for line in (patch or "").splitlines():
        if line.startswith("@@"):
            continue
        if line.startswith("-"):
            removed.append(line[1:])
        elif line.startswith("+"):
            added.append(line[1:])
    if not removed or len(removed) != len(added) or len(removed) > 20:
        return None
    tile = re.compile(r'^\s*<a class="project-tile" href="([^"]+)"[^>]*>.*</a>\s*')
    old_by_path = {}
    new_by_path = {}
    for line, target in [(x, old_by_path) for x in removed] + [(x, new_by_path) for x in added]:
        m = tile.fullmatch(line)
        if not m or m.group(1) in target:
            return None
        target[m.group(1)] = line
    if old_by_path.keys() != new_by_path.keys():
        return None
    for key, old in old_by_path.items():
        new = new_by_path[key]
        if home.count(old) == 1 and old != new:
            changes.append((old, new))
        elif home.count(new) != 1:
            return None
    for old, new in changes:
        home = home.replace(old, new, 1)
    return home

def tree_entries(commit_sha):
    obj = api("GET", ROOT + "/git/commits/" + commit_sha)
    tree_sha = obj["tree"]["sha"]
    tree = api("GET", ROOT + "/git/trees/" + tree_sha + "?recursive=1")
    if tree.get("truncated"):
        return None, None
    return tree_sha, {e["path"]: e for e in tree["tree"] if e.get("type") != "tree"}

def reconcile_homepage(number, p, current, paths):
    """Resolve only disjoint tile edits. Never execute code from the PR."""
    head = p["head"]["sha"]
    if not eligible(p) or main_sha() != current or "index.html" not in paths:
        return False
    if len(paths) != len(set(paths)) or len(paths) > 299 or any(protected_path(x) for x in paths):
        return False
    ahead = api("GET", ROOT + "/compare/" + current + "..." + head)
    behind = api("GET", ROOT + "/compare/" + head + "..." + current)
    files = ahead.get("files", [])
    theirs = {x["filename"]: x for x in behind.get("files", [])}
    if (len(files) >= 300 or len(theirs) >= 300 or
            {x["filename"] for x in files} != set(paths) or
            ahead.get("merge_base_commit", {}).get("sha") != behind.get("merge_base_commit", {}).get("sha")):
        return False
    for f in files:
        name = f["filename"]
        if f.get("status") not in ("added", "modified") or f.get("previous_filename"):
            return False
        if name != "index.html" and name in theirs and f.get("sha") != theirs[name].get("sha"):
            return False
    home_change = next((f for f in files if f["filename"] == "index.html"), None)
    if not home_change or home_change.get("status") != "modified":
        return False
    root, main_tree = tree_entries(current)
    _, head_tree = tree_entries(head)
    if main_tree is None or head_tree is None:
        return False
    if main_tree.get("index.html", {}).get("mode") != "100644" or head_tree.get("index.html", {}).get("mode") != "100644":
        return False
    home_blob = api("GET", ROOT + "/git/blobs/" + main_tree["index.html"]["sha"])
    if home_blob.get("encoding") != "base64":
        return False
    home = base64.b64decode(home_blob["content"]).decode("utf-8")
    resolved = apply_tile_patch(home, home_change.get("patch"))
    if resolved is None:
        return False
    entries = []
    for f in files:
        path = f["filename"]
        if path == "index.html":
            continue
        item = head_tree.get(path, {})
        if item.get("type") != "blob" or item.get("mode") not in ("100644", "100755") or item.get("sha") != f.get("sha"):
            return False
        if path in main_tree and main_tree[path].get("mode") != item["mode"]:
            return False
        entries.append({"path": path, "mode": item["mode"], "type": "blob", "sha": item["sha"]})
    home_sha = api("POST", ROOT + "/git/blobs", {"content": resolved, "encoding": "utf-8"})["sha"]
    entries.append({"path": "index.html", "mode": "100644", "type": "blob", "sha": home_sha})
    tree = api("POST", ROOT + "/git/trees", {"base_tree": root, "tree": entries})["sha"]
    new = api("POST", ROOT + "/git/commits", {"message": "Queue: reconcile independent Lab homepage tiles", "tree": tree, "parents": [head, current]})["sha"]
    fresh = api("GET", ROOT + f"/pulls/{number}")
    if not eligible(fresh) or fresh["head"]["sha"] != head or main_sha() != current:
        return False
    api("PATCH", ROOT + "/git/refs/heads/" + urllib.parse.quote(p["head"]["ref"], safe="/"), {"sha": new, "force": False})
    log(f"PR #{number}: automatically reconciled independent homepage tile edits.")
    return new

def refreshed_pr(number, expected_head=None, after_reconcile=False):
    """GitHub may return stale false mergeability immediately after a ref update."""
    for attempt in range(12):
        p = api("GET", ROOT + f"/pulls/{number}")
        if not eligible(p):
            return p
        if expected_head is None or p["head"]["sha"] == expected_head:
            if p.get("mergeable") is True:
                return p
            if p.get("mergeable") is False and not after_reconcile:
                return p
        if attempt < 11:
            time.sleep(2)
    return p


def merge_ready(number, p, current):
    """Retry transient stale merge results without losing a durable queue entry."""
    head = p["head"]["sha"]
    for attempt in range(4):
        if main_sha() != current:
            raise RuntimeError("Main changed outside the queue; no further merge attempted.")
        if not eligible(p) or p["head"]["sha"] != head:
            log(f"PR #{number}: changed or no longer eligible; retain any ready label.")
            return None
        try:
            merged = api("PUT", ROOT + f"/pulls/{number}/merge", {
                "sha": head, "merge_method": "merge",
                "commit_title": f"Lab publish #{number}: {p['title'][:150]}"})
            if merged.get("merged"):
                return merged
            log(f"PR #{number}: merge not completed; keep ready for retry.")
        except APIError as exc:
            if exc.status not in (405, 409, 422):
                raise
            log(f"PR #{number}: merge returned {exc.status}; checking fresh state.")
        if attempt < 3:
            time.sleep(2 ** (attempt + 1))
            p = refreshed_pr(number, expected_head=head, after_reconcile=True)
            if not eligible(p) or p["head"]["sha"] != head:
                return None
            if p.get("mergeable") is not True:
                log(f"PR #{number}: mergeability not confirmed; keep ready for next scan.")
                return None
    log(f"PR #{number}: bounded retries exhausted; keep ready for next scan.")
    return None

def self_test():
    a = '  <a class="project-tile" href="a/"><div>V.01</div></a>'
    b = '  <a class="project-tile" href="b/"><div>V.01</div></a>'
    aa = a.replace("V.01", "V.02")
    bb = b.replace("V.01", "V.03")
    patch = "@@ -1 +1 @@\n-" + a + "\n+" + aa
    assert apply_tile_patch(a + "\n" + bb, patch) == aa + "\n" + bb
    assert apply_tile_patch(aa + "\n" + bb, patch) == aa + "\n" + bb
    assert apply_tile_patch(a.replace("V.01", "V.99"), patch) is None
    assert apply_tile_patch(a + "\n" + a, patch) is None
    assert apply_tile_patch(a, "@@ -1 +1 @@\n-" + a + "\n+" + bb) is None
    assert apply_tile_patch(a, "@@ -1 +1 @@\n-other\n+bad") is None
    print("Homepage reconciliation tests passed")
    # Mock stale GitHub state and a transient merge rejection. No network writes.
    global api, main_sha
    real_api, real_main, real_sleep = api, main_sha, time.sleep
    sample = {"number": 1, "state": "open", "draft": False,
              "base": {"ref": "main"}, "head": {"ref": PREFIX + "test", "sha": "new", "repo": {"full_name": REPO}},
              "author_association": "OWNER", "labels": [{"name": LABEL}], "title": "test"}
    pending = dict(sample, mergeable=False)
    fresh = dict(sample, mergeable=True)
    snapshots = [dict(pending, head=dict(sample["head"], sha="old")), pending, fresh]
    attempts = []
    def mock_api(method, path, data=None):
        if method == "GET":
            return snapshots.pop(0) if snapshots else fresh
        if method == "PUT":
            attempts.append(data["sha"])
            if len(attempts) == 1:
                raise APIError(409, "stale mergeability")
            return {"merged": True, "sha": "merged"}
        raise AssertionError("unexpected mock API call")
    try:
        api, main_sha, time.sleep = mock_api, lambda: "base", lambda _: None
        assert refreshed_pr(1, "new", True) == fresh
        assert merge_ready(1, fresh, "base")["sha"] == "merged"
        assert attempts == ["new", "new"]
        snapshots[:] = [pending] * 12
        assert refreshed_pr(1, "new", True)["mergeable"] is False
    finally:
        api, main_sha, time.sleep = real_api, real_main, real_sleep
    print("Queue retry tests passed")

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
        checked_head = p["head"]["sha"]
        paths = changed_paths(number)
        if any(protected_path(path) for path in paths):
            defer_pr(number, "This PR changes repository infrastructure; publish that separately after review.")
            continue
        p = refreshed_pr(number, expected_head=checked_head)
        if not eligible(p) or p["head"]["sha"] != checked_head:
            log(f"PR #{number}: changed during validation; keep ready for next scan.")
            continue
        if p.get("mergeable") is False:
            try:
                new_head = reconcile_homepage(number, p, current, paths)
                if new_head:
                    p = refreshed_pr(number, expected_head=new_head, after_reconcile=True)
                    if p["head"]["sha"] != new_head or p.get("mergeable") is not True:
                        log(f"PR #{number}: reconciled branch is still settling; keep ready for retry.")
                        continue
            except (APIError, ValueError, KeyError, UnicodeError) as exc:
                log(f"PR #{number}: conservative reconciliation skipped: {exc}; keep ready for retry.")
                continue
        if not eligible(p):
            continue
        if p.get("mergeable") is None:
            log(f"PR #{number}: GitHub is still calculating mergeability; keep ready for next scan.")
            continue
        if p.get("mergeable") is not True:
            # A branch that already contains main cannot have a content merge
            # conflict. GitHub may still be recalculating, or a branch rule applies.
            relation = api("GET", ROOT + "/compare/" + current + "..." + p["head"]["sha"])
            if relation.get("behind_by") == 0:
                log(f"PR #{number}: branch already contains main; retain ready label and retry later.")
                continue
            defer_pr(number, "Genuine overlapping changes remain. Reconcile on the experiment branch, then requeue.")
            continue
        merged = merge_ready(number, p, current)
        if not merged:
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
        if "--self-test" in sys.argv:
            self_test()
        else:
            run()
    except Exception as exc:
        log(f"Queue stopped: {exc}")
        raise
