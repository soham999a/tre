"""Package a fetched exchange archive into one ZIP plus a small summary folder.

The fetcher writes thousands of already-compressed raw files. Keeping them as a
single ZIP avoids slow cloud-sync folders while preserving the exact bytes.

Usage:
  python scripts/package-exchange-data.py --src <fetch-outdir> --zip data/exchange-raw.zip --summary-dir data/exchange
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import shutil
import zipfile
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--src", required=True)
    parser.add_argument("--zip", required=True)
    parser.add_argument("--summary-dir", default="data/exchange")
    parser.add_argument("--web-summary", default="public/data/exchange-summary.json")
    parser.add_argument("--delete-source", action="store_true")
    args = parser.parse_args()

    src = Path(args.src).resolve()
    zip_path = Path(args.zip).resolve()
    summary_dir = Path(args.summary_dir).resolve()
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    summary_dir.mkdir(parents=True, exist_ok=True)

    entries: list[tuple[Path, str]] = []
    for path in sorted(src.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(src).as_posix()
        entries.append((path, rel))

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as archive:
        for path, rel in entries:
            archive.write(path, rel)

    with zipfile.ZipFile(zip_path, "r") as archive:
        names = archive.namelist()
        bad = archive.testzip()
    if bad:
        raise SystemExit(f"ZIP verification failed at {bad}")

    for filename in ("manifest.json", "normalized/nse_indices.json"):
        source = src / filename
        if source.exists():
            target = summary_dir / filename
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)

    manifest = json.loads((src / "manifest.json").read_text(encoding="utf-8"))
    raw_entries = [name for name in names if name.startswith("raw/")]
    sources = []
    for key, info in manifest["sources"].items():
        sources.append({
            "key": key,
            "label": info["label"],
            "files": info["ok"] + info["cached"],
            "missing": info["missing"],
            "bytes": info["bytes"],
            "first": info["first_ok"],
            "last": info["last_ok"],
        })

    normalized_path = src / "normalized" / "nse_indices.json"
    normalized = {}
    if normalized_path.exists():
        payload = json.loads(normalized_path.read_text(encoding="utf-8"))
        for key, rows in payload["symbols"].items():
            if not rows:
                continue
            first = dt.datetime.fromtimestamp(rows[0][0], dt.timezone.utc).date().isoformat()
            last = dt.datetime.fromtimestamp(rows[-1][0], dt.timezone.utc).date().isoformat()
            normalized[key] = {"sessions": len(rows), "first": first, "last": last}

    web_summary = {
        "generatedAt": manifest["generatedAt"],
        "range": manifest["range"],
        "sources": sources,
        "totals": {
            "files": sum(item["files"] for item in sources),
            "missing": sum(item["missing"] for item in sources),
            "bytes": sum(item["bytes"] for item in sources),
        },
        "normalized": normalized,
        "archive": {
            "file": zip_path.name,
            "entries": len(names),
            "rawFiles": len(raw_entries),
            "bytes": zip_path.stat().st_size,
            "verified": bad is None,
        },
        "note": "Free official NSE/BSE end-of-day files. Offline research only; no live feed, broker access or orders.",
    }
    web_path = Path(args.web_summary).resolve()
    web_path.parent.mkdir(parents=True, exist_ok=True)
    web_path.write_text(json.dumps(web_summary, indent=2), encoding="utf-8")

    if args.delete_source:
        for path, _ in entries:
            path.unlink(missing_ok=True)

    print(f"packaged {len(entries)} files into {zip_path} ({zip_path.stat().st_size} bytes)")
    print(f"summary copied to {summary_dir}")
    print(f"web summary written to {web_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
