#!/usr/bin/env bash
set -euo pipefail
src="${1:?render directory required}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cp "$src"/{film.mp4,manifest.json,contact.jpg,poster.jpg,rushes.jpg,cuts.jpg,cast.jpg} "$tmp/"
python - "$tmp" <<'PY'
import json,sys
from pathlib import Path
p=Path(sys.argv[1]);m=json.loads((p/'manifest.json').read_text())
assert m['duration']==15 and m['width']==1920 and m['height']==1080, m
assert (p/'film.mp4').stat().st_size==m['bytes']
for f in ('contact.jpg','poster.jpg'): assert (p/f).stat().st_size>1000
PY
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
for attempt in 1 2 3 4 5; do
  git fetch origin main
  git reset --hard origin/main
  mkdir -p negative-city/v15/rendered
  cp "$tmp"/{film.mp4,manifest.json,contact.jpg,poster.jpg,rushes.jpg,cuts.jpg,cast.jpg} negative-city/v15/rendered/
  git add negative-city/v15/rendered/
  if git diff --cached --quiet; then echo 'Film already published'; exit 0; fi
  git commit -m "Publish completed Negative City v.15 film"
  if git push origin HEAD:main; then exit 0; fi
  echo "Concurrent update; retrying on latest main (attempt $attempt)"
  sleep 2
done
exit 1
