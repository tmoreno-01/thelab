"""Build the Lab's activity manifest from experiment-specific Git history."""
import json
import subprocess
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent


def local_path(url):
    parsed = urlsplit(url)
    if parsed.scheme or parsed.netloc or parsed.path.startswith("/"):
        return None
    path = PurePosixPath(parsed.path)
    if not parsed.path or ".." in path.parts or str(path) == ".":
        return None
    return str(path)


class Tiles(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tiles = {}
        self.current = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a":
            self.current = None
            if "project-tile" in attrs.get("class", "").split():
                href = local_path(attrs.get("href", ""))
                if href:
                    self.current = self.tiles.setdefault(href, {href})
                    for item in attrs.get("data-activity-paths", "").split():
                        path = local_path(item)
                        if path:
                            self.current.add(path)
        elif tag == "img" and self.current is not None:
            path = local_path(attrs.get("src", ""))
            if path:
                self.current.add(path)

    def handle_endtag(self, tag):
        if tag == "a":
            self.current = None


parser = Tiles()
parser.feed((ROOT / "index.html").read_text(encoding="utf-8"))
activity = {}
for href, paths in sorted(parser.tiles.items()):
    stamp = subprocess.check_output(
        ["git", "log", "-1", "--format=%ct", "HEAD", "--", *sorted(paths)],
        cwd=ROOT, text=True
    ).strip()
    if stamp:
        activity[href] = int(stamp)
(ROOT / "lab-activity.json").write_text(
    json.dumps(activity, indent=2, sort_keys=True) + "\n", encoding="utf-8"
)
