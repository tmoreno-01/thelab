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
    """Follow the latest main, even if a concurrent publisher advances it."""
    requested = {}
    end = time.monotonic() + BUILD_TIMEOUT
    while time.monotonic() < end:
        current = main_sha()
        if current != sha:
            log(f"Main advanced to {current[:12]}; verifying the newer deployment.")
            sha = current
        b = latest_build()
        status = b.get("status")
        if b.get("commit") == sha and status == "built" and main_sha() == sha:
            log(f"Pages build verified: {sha[:12]}")
            return sha
        now = time.monotonic()
        # Retry failed/missing builds, but never repeatedly cancel an active build.
        if status not in ("queued", "building") and now - requested.get(sha, -10000) >= 90:
            try:
                api("POST", ROOT + "/pages/builds")
                requested[sha] = now
                log(f"Requested Pages build for {sha[:12]}")
            except APIError as exc:
                if exc.status not in (409, 422, 429, 500, 502, 503, 504):
                    raise
                requested[sha] = now
                log(f"Pages request temporarily rejected: {exc}")
        time.sleep(POLL_SECONDS)
    raise RuntimeError(f"Pages not yet verified for {sha[:12]}; next scheduled scan will recover deployment.")

def defer_pr(number, reason):
    log(f"PR #{number} returned for attention: {reason}")
    api("POST", ROOT + f"/issues/{number}/comments", {
        "body": "Lab publish queue: " + reason + "\n\nThe branch and all commits remain intact. Resolve the issue, then re-add the `lab-ready` label to requeue."})
    try:
        api("DELETE", ROOT + f"/issues/{number}/labels/{LABEL}")
    except APIError as exc:
        if exc.status != 404:
            raise

def keep_ready(number, reason, head):
    """Keep the durable publication request, including for unresolved conflicts."""
    log(f"PR #{number} remains ready: {reason}")
    marker = f"<!-- lab-queue-retry:{head}:{reason} -->"
    comments = api("GET", ROOT + f"/issues/{number}/comments?per_page=100")
    if not any(marker in c.get("body", "") for c in comments):
        api("POST", ROOT + f"/issues/{number}/comments", {
            "body": f"Lab publish queue: {reason}\n\nThe publication request remains active. The worker will retry safely; a genuine overlapping edit needs reconciliation on the experiment branch. No need to re-add the label.\n{marker}"})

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

TILE = re.compile(r'<a\s+class="project-tile"\s+href="([^"]+)"[^>]*>[\s\S]*?</a>')

def merge_homepage(base, current, head):
    """Three-way exact tile merge, including multiline tiles, no unrelated edits."""
    def tiles(doc):
        matches = list(TILE.finditer(doc))
        result = {m.group(1): m.group(0) for m in matches}
        return result if len(result) == len(matches) else None
    old, new, live = tiles(base), tiles(head), tiles(current)
    if old is None or new is None or live is None or old.keys() != new.keys():
        return None
    # Verify the PR's homepage change consists solely of exact existing tiles.
    if TILE.sub(lambda m: old[m.group(1)], head) != base:
        return None
    for key, before in old.items():
        after = new[key]
        if before == after:
            continue
        if live.get(key) == after:
            continue
        if live.get(key) != before:
            return None
        current = current.replace(before, after, 1)
    return current

def reconcile_homepage(number, p, current, paths):
    """Three-way blob comparison; preserve every unrelated main change."""
    head = p["head"]["sha"]
    if not eligible(p) or main_sha() != current or "index.html" not in paths:
        return False
    if len(paths) != len(set(paths)) or len(paths) > 299 or any(protected_path(x) for x in paths):
        return False
    ahead = api("GET", ROOT + "/compare/" + current + "..." + head)
    files = ahead.get("files", [])
    base = ahead.get("merge_base_commit", {}).get("sha")
    if not base or len(files) >= 300 or {f["filename"] for f in files} != set(paths):
        return False
    root, main_tree = tree_entries(current)
    _, base_tree = tree_entries(base)
    _, head_tree = tree_entries(head)
    if any(t is None for t in (main_tree, base_tree, head_tree)):
        return False
    def signature(tree, path):
        item = tree.get(path, {})
        return (item.get("sha"), item.get("mode"), item.get("type"))
    entries = []
    for f in files:
        path = f["filename"]
        if f.get("status") not in ("added", "modified") or f.get("previous_filename"):
            return False
        if path == "index.html":
            continue
        old, live, new = (signature(t, path) for t in (base_tree, main_tree, head_tree))
        if live == new:
            continue
        if live != old or new[2] != "blob" or new[1] not in ("100644", "100755") or new[0] != f.get("sha"):
            return False
        entries.append({"path": path, "mode": new[1], "type": "blob", "sha": new[0]})
    def homepage(tree):
        item = tree.get("index.html", {})
        if item.get("mode") != "100644" or item.get("type") != "blob":
            raise ValueError("Homepage is not a regular file")
        blob = api("GET", ROOT + "/git/blobs/" + item["sha"])
        if blob.get("encoding") != "base64":
            raise ValueError("Unexpected homepage encoding")
        return base64.b64decode(blob["content"]).decode("utf-8")
    resolved = merge_homepage(homepage(base_tree), homepage(main_tree), homepage(head_tree))
    if resolved is None:
        return False
    home_sha = api("POST", ROOT + "/git/blobs", {"content": resolved, "encoding": "utf-8"})["sha"]
    entries.append({"path": "index.html", "mode": "100644", "type": "blob", "sha": home_sha})
    tree = api("POST", ROOT + "/git/trees", {"base_tree": root, "tree": entries})["sha"]
    new = api("POST", ROOT + "/git/commits", {"message": "Queue: reconcile independent Lab homepage tiles", "tree": tree, "parents": [head, current]})["sha"]
    fresh = api("GET", ROOT + f"/pulls/{number}")
    if not eligible(fresh) or fresh["head"]["sha"] != head or main_sha() != current:
        return False
    api("PATCH", ROOT + "/git/refs/heads/" + urllib.parse.quote(p["head"]["ref"], safe="/"), {"sha": new, "force": False})
    log(f"PR #{number}: automatically reconciled independent homepage tile edits.")
    return True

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
    multi = a.replace("<div>", "\n  <div>").replace("</a>", "\n</a>")
    multi_new = multi.replace("V.01", "V.02")
    assert merge_homepage(multi + "\n" + b, multi + "\n" + bb, multi_new + "\n" + b) == multi_new + "\n" + bb
    assert merge_homepage(a + "\n" + b, aa + "\n" + bb, aa + "\n" + b) == aa + "\n" + bb
    assert merge_homepage(a + "\n" + b, a.replace("V.01", "V.99") + "\n" + b, aa + "\n" + b) is None
    assert merge_homepage(a, a, aa + "\nother") is None
    assert merge_homepage(a + "\n" + a, a, aa) is None
    print("Homepage reconciliation tests passed")

def run():
    ensure_label()
    queue = ready_prs()
    site = pages_info()
    log("Pages source confirmed: main " + site.get("source", {}).get("path", "/"))
    log("Ready publication requests: " + ", ".join(f"#{number}" for number in queue))
    merged_numbers = []
    for number in queue:
        for attempt in range(4):
            p = api("GET", ROOT + f"/pulls/{number}")
            if not eligible(p):
                break
            paths = changed_paths(number)
            if any(protected_path(path) for path in paths):
                defer_pr(number, "This PR changes repository infrastructure; publish that separately after review.")
                break
            current = main_sha()
            for _ in range(10):
                if p.get("mergeable") is not None and p.get("base", {}).get("sha") == current:
                    break
                time.sleep(2)
                p = api("GET", ROOT + f"/pulls/{number}")
            if not eligible(p):
                break
            if main_sha() != current:
                continue
            if p.get("mergeable") is False:
                try:
                    if reconcile_homepage(number, p, current, paths):
                        time.sleep(3)
                        continue
                except (APIError, ValueError, KeyError, UnicodeError) as exc:
                    log(f"PR #{number}: reconciliation will retry: {exc}")
                if main_sha() != current:
                    continue
                keep_ready(number, "Overlapping changes require reconciliation or a later retry.", p["head"]["sha"])
                break
            if p.get("mergeable") is not True:
                log(f"PR #{number}: mergeability pending; retaining request.")
                continue
            head = p["head"]["sha"]
            if main_sha() != current:
                continue
            try:
                merged = api("PUT", ROOT + f"/pulls/{number}/merge", {
                    "sha": head, "merge_method": "merge",
                    "commit_title": f"Lab publish #{number}: {p['title'][:150]}"})
            except APIError as exc:
                if exc.status not in (403, 405, 409, 422, 429, 500, 502, 503, 504):
                    raise
                log(f"PR #{number}: merge attempt {attempt+1} rejected: {exc}")
                time.sleep(3 + attempt * 2)
                continue
            if merged.get("merged"):
                merged_numbers.append(number)
                log(f"Merged PR #{number}: {merged['sha'][:12]}; added to deployment batch.")
                break
            log(f"PR #{number}: merge not completed; retrying.")
            time.sleep(3)
        else:
            p = api("GET", ROOT + f"/pulls/{number}")
            if eligible(p):
                keep_ready(number, "Merge temporarily rejected or main changed during retries.", p["head"]["sha"])
    log("Verifying one Pages deployment for the batch: " + (", ".join(f"#{n}" for n in merged_numbers) or "current main"))
    verified = verify_build(main_sha())
    for number in merged_numbers:
        log(f"PR #{number} merged; latest main deployment verified at {verified[:12]}.")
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
