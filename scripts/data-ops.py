#!/usr/bin/env python3
"""Local Data Ops status/rebuild runner.

This is intentionally local-only and read-mostly. It checks the bundled official
archive, checks the generated F&O replay file, optionally rebuilds it, and writes
a small status JSON for the app. It does not use broker credentials, place orders,
or call a live market feed.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "data" / "exchange-raw.zip"
MANIFEST = ROOT / "data" / "exchange" / "manifest.json"
FO_FILE = ROOT / "public" / "data" / "fo-daily.json"
STATUS_FILE = ROOT / "public" / "data" / "data-ops-status.json"
LOG_DIR = ROOT / "data" / "data-ops"
LOG_FILE = LOG_DIR / "last-run.log"
BUILD_FO = ROOT / "scripts" / "build-fo-daily.py"


def utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def previous_weekday(day: dt.date) -> dt.date:
    current = day - dt.timedelta(days=1)
    while current.weekday() >= 5:
        current -= dt.timedelta(days=1)
    return current


def weekdays_between(start: dt.date, end: dt.date) -> int:
    if end <= start:
        return 0
    count = 0
    current = start + dt.timedelta(days=1)
    while current <= end:
        if current.weekday() < 5:
            count += 1
        current += dt.timedelta(days=1)
    return count


def read_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def write_status(payload: dict) -> None:
    STATUS_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATUS_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    tmp.replace(STATUS_FILE)


def log(line: str) -> None:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with LOG_FILE.open("a", encoding="utf-8") as handle:
        handle.write(f"[{stamp}] {line}\n")


def archive_check() -> tuple[dict, dict]:
    step = {"name": "Archive check", "status": "fail", "detail": "", "durationMs": 0}
    info: dict = {"exists": False, "verified": False, "entries": 0, "rawFiles": 0, "bytes": 0, "range": None, "files": 0, "missing": 0}
    started = time.perf_counter()
    manifest = read_json(MANIFEST)
    if not ARCHIVE.exists():
        step["detail"] = f"Missing {ARCHIVE.name}"
        step["durationMs"] = round((time.perf_counter() - started) * 1000)
        return step, info
    info["exists"] = True
    info["bytes"] = ARCHIVE.stat().st_size
    if manifest:
        info["range"] = manifest.get("range")
        info["files"] = sum(int(v.get("ok", 0)) + int(v.get("cached", 0)) for v in manifest.get("sources", {}).values())
        info["missing"] = sum(int(v.get("missing", 0)) for v in manifest.get("sources", {}).values())
    try:
        with zipfile.ZipFile(ARCHIVE) as archive:
            names = archive.namelist()
            info["entries"] = len(names)
            info["rawFiles"] = sum(1 for name in names if name.startswith("raw/"))
            bad = archive.testzip()
            info["verified"] = bad is None
            step["status"] = "pass" if bad is None else "fail"
            step["detail"] = f"{info['rawFiles']:,} raw files, {info['bytes'] / 1024 / 1024:,.1f} MB, CRC {'PASS' if bad is None else f'FAIL at {bad}'}"
    except (OSError, zipfile.BadZipFile) as error:
        step["detail"] = f"ZIP unreadable: {error}"
    step["durationMs"] = round((time.perf_counter() - started) * 1000)
    return step, info


def fo_check() -> tuple[dict, dict]:
    step = {"name": "F&O replay file", "status": "warn", "detail": "", "durationMs": 0}
    info: dict = {"exists": False, "range": None, "days": 0, "symbols": [], "strategies": [], "bytes": 0}
    started = time.perf_counter()
    if not FO_FILE.exists():
        step["detail"] = "fo-daily.json missing; rebuild required."
        step["durationMs"] = round((time.perf_counter() - started) * 1000)
        return step, info
    info["exists"] = True
    info["bytes"] = FO_FILE.stat().st_size
    payload = read_json(FO_FILE)
    if not payload:
        step["status"] = "fail"
        step["detail"] = "fo-daily.json is not valid JSON."
    else:
        info["range"] = payload.get("range")
        info["days"] = len(payload.get("days", {}))
        info["symbols"] = payload.get("symbols", [])
        info["strategies"] = payload.get("strategies", [])
        step["status"] = "pass" if info["days"] > 0 else "fail"
        step["detail"] = f"{info['days']:,} days, {info['bytes'] / 1024 / 1024:,.1f} MB, {len(info['symbols'])} symbols"
    step["durationMs"] = round((time.perf_counter() - started) * 1000)
    return step, info


def run_rebuild() -> dict:
    step = {"name": "Rebuild F&O replay", "status": "fail", "detail": "", "durationMs": 0}
    if not BUILD_FO.exists():
        step["detail"] = "build-fo-daily.py missing."
        return step
    started = time.perf_counter()
    log("starting F&O rebuild")
    try:
        result = subprocess.run(
            [sys.executable, str(BUILD_FO)],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=900,
        )
        step["durationMs"] = round((time.perf_counter() - started) * 1000)
        step["status"] = "pass" if result.returncode == 0 else "fail"
        output = (result.stdout or "").strip().splitlines()
        errors = (result.stderr or "").strip().splitlines()
        step["detail"] = output[-1] if output else (errors[-1] if errors else "No output")
        log(f"F&O rebuild {step['status']}: {step['detail']}")
    except subprocess.TimeoutExpired:
        step["durationMs"] = round((time.perf_counter() - started) * 1000)
        step["detail"] = "Rebuild timed out after 900 seconds."
        log(step["detail"])
    except OSError as error:
        step["durationMs"] = round((time.perf_counter() - started) * 1000)
        step["detail"] = f"Could not start rebuild: {error}"
        log(step["detail"])
    return step


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--rebuild", action="store_true", help="Rebuild public/data/fo-daily.json from the archive.")
    parser.add_argument("--reason", default="manual", help="Why this run started.")
    args = parser.parse_args()

    LOG_DIR.mkdir(parents=True, exist_ok=True)
    started_at = utc_now()
    previous = read_json(STATUS_FILE) or {}
    write_status({
        "generatedAt": started_at,
        "state": "running",
        "lastRunAt": started_at,
        "lastSuccessAt": previous.get("lastSuccessAt"),
        "note": "Data Ops run in progress.",
        "steps": [{"name": "Starting", "status": "info", "detail": f"Reason: {args.reason}", "durationMs": 0}],
    })
    log(f"run started ({args.reason})")

    steps = []
    archive_step, archive_info = archive_check()
    steps.append(archive_step)
    fo_step, fo_info = fo_check()
    steps.append(fo_step)

    if args.rebuild:
        rebuild_step = run_rebuild()
        steps.append(rebuild_step)
        if rebuild_step["status"] == "pass":
            fo_step, fo_info = fo_check()
            steps[-1] = rebuild_step
            steps.append(fo_step)

    today = dt.date.today()
    expected = previous_weekday(today)
    latest_text = fo_info.get("range", {}).get("last") if fo_info.get("range") else None
    if not latest_text and archive_info.get("range"):
        latest_text = archive_info["range"].get("end")
    latest = dt.date.fromisoformat(latest_text) if latest_text else None
    days_behind = weekdays_between(latest, expected) if latest else 0
    stale = bool(latest is None or latest < expected)
    stale_step = {
        "name": "Stale-data guard",
        "status": "warn" if stale else "pass",
        "detail": (
            f"Latest replay date {latest.isoformat() if latest else 'unknown'} is behind expected weekday {expected.isoformat()} ({days_behind} weekday(s)). Replay is labelled stale; refresh the official archive."
            if stale else
            f"Latest replay date {latest.isoformat() if latest else 'unknown'} matches the expected weekday {expected.isoformat()}."
        ),
        "durationMs": 0,
    }
    steps.append(stale_step)

    failed = any(step["status"] == "fail" for step in steps)
    state = "failed" if failed else ("warn" if stale else "ok")
    status = {
        "generatedAt": utc_now(),
        "state": state,
        "lastRunAt": started_at,
        "lastSuccessAt": started_at if not failed else previous.get("lastSuccessAt"),
        "latestTradingDay": latest.isoformat() if latest else None,
        "expectedTradingDay": expected.isoformat(),
        "daysBehind": days_behind,
        "stale": stale,
        "archive": archive_info,
        "fo": fo_info,
        "steps": steps,
        "logFile": str(LOG_FILE.relative_to(ROOT)).replace("\\", "/"),
        "note": "Local official-data automation only. No broker, order, live feed or paid data. Daily settlement replay is research-only.",
    }
    write_status(status)
    log(f"run finished: {state}")
    print(json.dumps({"state": state, "latestTradingDay": status["latestTradingDay"], "expectedTradingDay": expected.isoformat(), "stale": stale}, indent=2))
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
