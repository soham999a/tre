"""Read-only check for the free NSE/BSE archive.

Prints manifest coverage, normalized index counts and ZIP integrity. No network,
no writes, no broker access.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import zipfile
from pathlib import Path


def iso_from_epoch(value: int) -> str:
    return dt.datetime.fromtimestamp(value, dt.timezone.utc).date().isoformat()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default="data/exchange")
    parser.add_argument("--zip", default="data/exchange-raw.zip")
    parser.add_argument("--quick", action="store_true", help="skip full ZIP CRC check")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    zip_path = Path(args.zip).resolve()
    manifest_path = root / "manifest.json"
    normalized_path = root / "normalized" / "nse_indices.json"

    if not manifest_path.exists():
        raise SystemExit(f"MISSING {manifest_path}")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    print(f"manifest generatedAt: {manifest['generatedAt']}")
    print(f"range: {manifest['range']['start']} -> {manifest['range']['end']}")

    expected_files = 0
    available_records = sum(1 for record in manifest["records"] if record["status"] in ("ok", "cached"))
    for key, info in manifest["sources"].items():
        available = info["ok"] + info["cached"]
        expected_files += available
        print(
            f"{key:7s} files={available:5d} missing={info['missing']:4d} "
            f"stored={info['bytes'] / 1024 / 1024:8.1f} MB "
            f"range={info['first_ok']} -> {info['last_ok']}"
        )
    print(f"manifest records: {len(manifest['records'])} total, {available_records} available")

    if normalized_path.exists():
        normalized = json.loads(normalized_path.read_text(encoding="utf-8"))
        for key, rows in normalized["symbols"].items():
            print(f"normalized {key}: {len(rows)} sessions, {iso_from_epoch(rows[0][0])} -> {iso_from_epoch(rows[-1][0])}")
    else:
        print("normalized file MISSING")

    if not zip_path.exists():
        raise SystemExit(f"MISSING {zip_path}")
    with zipfile.ZipFile(zip_path, "r") as archive:
        names = archive.namelist()
        raw_entries = [name for name in names if name.startswith("raw/")]
        print(f"zip: {zip_path.name}, entries={len(names)}, raw_files={len(raw_entries)}, size={zip_path.stat().st_size / 1024 / 1024:.1f} MB")
        bad = None if args.quick else archive.testzip()
        print(f"zip CRC check: {'SKIPPED' if args.quick else ('PASS' if bad is None else f'FAIL at {bad}')}")

    ok = len(raw_entries) == expected_files and available_records == expected_files and (args.quick or bad is None)
    print(f"OVERALL: {'PASS' if ok else 'FAIL'}")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
