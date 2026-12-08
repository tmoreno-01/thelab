from pathlib import Path
import json, shutil

root = Path("batch-output")
shards = Path("shard-results")
root.mkdir(exist_ok=True)
shards.mkdir(exist_ok=True)
all_manifest = []
all_sources = []
all_logs = []

for folder in sorted(p for p in shards.iterdir() if p.is_dir()):
    for image in folder.glob("*.png"):
        shutil.copy2(image, root / image.name)
    for name, target in [
        ("manifest.json", all_manifest),
        ("sources.json", all_sources),
        ("log.json", all_logs),
    ]:
        f = folder / name
        if f.exists():
            try:
                data = json.loads(f.read_text())
                if isinstance(data, list):
                    target.extend(data)
            except Exception as exc:
                all_logs.append(f"Could not parse {f}: {exc}")

(root / "manifest.json").write_text(json.dumps(all_manifest, indent=2))
(root / "sources.json").write_text(json.dumps(all_sources, indent=2))
(root / "log.json").write_text(json.dumps(all_logs, indent=2))
print(f"Combined {len(all_manifest)} rendered stills and {len(all_sources)} source records")
