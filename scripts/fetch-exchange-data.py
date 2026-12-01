"""Download free official NSE/BSE end-of-day archives for research use.

Sources:
  NSE equity bhavcopy (old EQUITIES ZIP through 2019, sec_bhavdata_full from 2020)
  NSE index close summary (ind_close_all)
  NSE F&O bhavcopy (old archive before 2024, UDiFF ZIP from 2024)
  BSE cash-market bhavcopy (old ZIP + new UDiFF CM)
  BSE derivatives bhavcopy (new UDiFF FO, from 2024-07-08)

Public, unauthenticated exchange files only. No broker credentials, no orders,
no live feed. CSV payloads are stored as gzip containers; ZIP payloads are kept
verbatim. A manifest records source URL, byte sizes and SHA-256 for each file.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import sys
import threading
import time
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36"
HEADERS = {"User-Agent": UA, "Accept": "*/*"}
MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
_thread_local = threading.local()


def get_session() -> requests.Session:
    """Reuse one keep-alive session per worker thread."""
    session = getattr(_thread_local, "session", None)
    if session is None:
        session = requests.Session()
        session.headers.update(HEADERS)
        _thread_local.session = session
    return session
NEW_NSE_EQ_FROM = dt.date(2020, 1, 1)

SOURCES = {
    "nse_eq": {
        "label": "NSE equity bhavcopy (old ZIP + delivery CSV)",
        "license": "NSE public bhavcopy; research/educational use only.",
        "from": dt.date(2016, 1, 1),
        "to": None,
    },
    "nse_idx": {
        "label": "NSE index daily close summary",
        "license": "NSE public index archive; research/educational use only.",
        "from": dt.date(2016, 1, 1),
        "to": None,
    },
    "nse_fo": {
        "label": "NSE F&O bhavcopy (old archive + UDiFF ZIP from 2024)",
        "license": "NSE public derivatives bhavcopy; research/educational use only.",
        "from": dt.date(2016, 1, 1),
        "to": None,
    },
    "bse_cm": {
        "label": "BSE cash-market bhavcopy (old ZIP + UDiFF CM)",
        "license": "BSE public bhavcopy; research/educational use only.",
        "from": dt.date(2016, 1, 1),
        "to": None,
    },
    "bse_fo": {
        "label": "BSE derivatives bhavcopy (UDiFF FO, from 2024-07-08)",
        "license": "BSE public derivatives bhavcopy; research/educational use only.",
        "from": dt.date(2024, 7, 8),
        "to": None,
    },
}


def date_range(start: dt.date, end: dt.date):
    current = start
    while current <= end:
        yield current
        current += dt.timedelta(days=1)


def candidates(source: str, day: dt.date) -> list[tuple[str, str]]:
    """Return (url, saved-extension) pairs in priority order."""
    ddmmyyyy = day.strftime("%d%m%Y")
    ddmmyy = day.strftime("%d%m%y")
    yyyymmdd = day.strftime("%Y%m%d")
    mon = MONTHS[day.month - 1]
    ddmmmyyyy = day.strftime(f"%d{mon}%Y")
    if source == "nse_eq":
        if day < NEW_NSE_EQ_FROM:
            return [(f"https://nsearchives.nseindia.com/content/historical/EQUITIES/{day.year}/{mon}/cm{ddmmmyyyy}bhav.csv.zip", ".zip")]
        return [(f"https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_{ddmmyyyy}.csv", ".csv.gz")]
    if source == "nse_idx":
        return [(f"https://nsearchives.nseindia.com/content/indices/ind_close_all_{ddmmyyyy}.csv", ".csv.gz")]
    if source == "nse_fo":
        if day >= dt.date(2024, 1, 1):
            return [(f"https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_{yyyymmdd}_F_0000.csv.zip", ".zip")]
        return [(f"https://nsearchives.nseindia.com/content/historical/DERIVATIVES/{day.year}/{mon}/fo{ddmmmyyyy}bhav.csv.zip", ".zip")]
    if source == "bse_cm":
        old_zip = (f"https://www.bseindia.com/download/BhavCopy/Equity/EQ{ddmmyy}_CSV.ZIP", ".zip")
        new_csv = (f"https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_{yyyymmdd}_F_0000.csv", ".csv.gz")
        return [old_zip] if day < dt.date(2024, 7, 8) else [new_csv, old_zip]
    if source == "bse_fo":
        return [(f"https://www.bseindia.com/download/BhavCopy/Derivative/BhavCopy_BSE_FO_0_0_0_{yyyymmdd}_F_0000.csv", ".csv.gz")]
    raise ValueError(source)


def valid_payload(content: bytes, ctype: str) -> bool:
    if not content or len(content) < 80:
        return False
    if "html" in ctype.lower():
        return False
    head = content[:80].lstrip().lower()
    return not head.startswith(b"<!doctype") and not head.startswith(b"<html")


def save_payload(dest: Path, content: bytes, ext: str) -> tuple[Path, int]:
    """Write exact source bytes. CSVs are gzip-wrapped; ZIPs stay verbatim."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    if ext == ".zip":
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                if not any(name.lower().endswith(".csv") for name in archive.namelist()):
                    return dest, 0
        except zipfile.BadZipFile:
            return dest, 0
        dest.write_bytes(content)
        return dest, len(content)
    if ext == ".csv.gz":
        packed = gzip.compress(content, compresslevel=6)
        dest.write_bytes(packed)
        return dest, len(content)
    raise ValueError(ext)


def fetch_one(source: str, day: dt.date, outdir: Path) -> dict:
    base = outdir / "raw" / source / str(day.year) / f"{day.month:02d}" / day.isoformat()
    record = {
        "source": source,
        "date": day.isoformat(),
        "path": None,
        "status": "missing",
        "bytes": 0,
        "sourceBytes": 0,
        "sha256": None,
        "url": None,
    }
    for cached in (base.with_suffix(".csv.gz"), base.with_suffix(".zip"), base.with_suffix(".csv")):
        if cached.exists() and cached.stat().st_size > 80:
            digest = hashlib.sha256(cached.read_bytes()).hexdigest()
            record.update(
                path=str(cached).replace("\\", "/"),
                status="cached",
                bytes=cached.stat().st_size,
                sourceBytes=cached.stat().st_size,
                sha256=digest,
                url="cached",
            )
            return record

    session = get_session()
    referer = "https://www.nseindia.com/" if source.startswith("nse_") else "https://www.bseindia.com/"
    for url, ext in candidates(source, day):
        for attempt in range(4):
            try:
                response = session.get(url, headers={"Referer": referer}, timeout=25)
                ctype = response.headers.get("Content-Type", "")
                if response.status_code == 200 and valid_payload(response.content, ctype):
                    dest = base.with_suffix(ext)
                    saved, source_bytes = save_payload(dest, response.content, ext)
                    if source_bytes == 0:
                        break
                    digest = hashlib.sha256(saved.read_bytes()).hexdigest()
                    record.update(
                        path=str(saved).replace("\\", "/"),
                        status="ok",
                        bytes=saved.stat().st_size,
                        sourceBytes=source_bytes,
                        sha256=digest,
                        url=url,
                    )
                    return record
                if response.status_code == 404:
                    break
                if response.status_code not in (403, 429, 500, 502, 503, 504):
                    break
            except Exception:
                pass
            if attempt < 3:
                time.sleep((attempt + 1) * 1.5)
        time.sleep(0.05)
    return record


def open_csv(path: Path):
    if path.suffix == ".gz":
        return gzip.open(path, "rt", encoding="utf-8", errors="ignore", newline="")
    return path.open("r", encoding="utf-8", errors="ignore", newline="")


def parse_nse_index_rows(outdir: Path) -> dict[str, list[list[float]]]:
    parsed: dict[str, list[list[float]]] = {"NIFTY 50": [], "BANK NIFTY": []}
    name_map = {"Nifty 50": "NIFTY 50", "Nifty Bank": "BANK NIFTY"}
    paths = sorted(p for p in (outdir / "raw" / "nse_idx").glob("*/*/*") if p.name.endswith((".csv", ".csv.gz")))
    for path in paths:
        try:
            with open_csv(path) as handle:
                reader = csv.DictReader(handle)
                for row in reader:
                    key = name_map.get((row.get("Index Name") or "").strip())
                    if not key:
                        continue
                    date_text = (row.get("Index Date") or "").strip()
                    fields = [row.get(k) for k in ("Open Index Value", "High Index Value", "Low Index Value", "Closing Index Value")]
                    try:
                        day = dt.datetime.strptime(date_text, "%d-%m-%Y").date()
                        o, h, l, c = (float(v) for v in fields)
                    except (TypeError, ValueError):
                        continue
                    epoch = int(dt.datetime(day.year, day.month, day.day, tzinfo=dt.timezone.utc).timestamp())
                    try:
                        volume = float(str(row.get("Volume") or "0").replace(",", ""))
                    except ValueError:
                        volume = 0.0
                    parsed[key].append([epoch, o, h, l, c, volume])
        except Exception:
            continue
    for key in parsed:
        parsed[key] = sorted({row[0]: row for row in parsed[key]}.values(), key=lambda r: r[0])
    return parsed


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--start-date", default="2016-11-28")
    parser.add_argument("--end-date", default=dt.date.today().isoformat())
    parser.add_argument("--outdir", default="data/exchange")
    parser.add_argument("--sources", default=",".join(SOURCES))
    parser.add_argument("--workers", type=int, default=12)
    args = parser.parse_args()

    start = dt.date.fromisoformat(args.start_date)
    end = dt.date.fromisoformat(args.end_date)
    sources = [s.strip() for s in args.sources.split(",") if s.strip() in SOURCES]
    outdir = Path(args.outdir).resolve()
    outdir.mkdir(parents=True, exist_ok=True)

    jobs = []
    for source in sources:
        window_start = max(start, SOURCES[source]["from"])
        window_end = min(end, SOURCES[source]["to"] or end)
        if window_start > window_end:
            continue
        jobs.extend((source, day) for day in date_range(window_start, window_end) if day.weekday() < 5)

    print(f"fetching {len(jobs)} source/day jobs into {outdir}", flush=True)
    records: list[dict] = []
    completed = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(fetch_one, s, d, outdir): (s, d) for s, d in jobs}
        for future in as_completed(futures):
            records.append(future.result())
            completed += 1
            if completed % 250 == 0:
                print(f"progress {completed}/{len(jobs)}", flush=True)

    by_source: dict[str, dict[str, object]] = {}
    for source in sources:
        subset = [r for r in records if r["source"] == source]
        counts = Counter(r["status"] for r in subset)
        by_source[source] = {
            "label": SOURCES[source]["label"],
            "license": SOURCES[source]["license"],
            "ok": counts.get("ok", 0),
            "cached": counts.get("cached", 0),
            "missing": counts.get("missing", 0),
            "bytes": sum(r["bytes"] for r in subset),
            "sourceBytes": sum(r["sourceBytes"] for r in subset),
            "first_ok": min((r["date"] for r in subset if r["status"] in ("ok", "cached")), default=None),
            "last_ok": max((r["date"] for r in subset if r["status"] in ("ok", "cached")), default=None),
        }

    manifest = {
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "range": {"start": start.isoformat(), "end": end.isoformat()},
        "note": "Free official exchange files only. No broker credentials, no live feed, no orders. CSV payloads are gzip-wrapped; ZIP payloads are kept verbatim. sourceBytes is the original download size.",
        "sources": by_source,
        "records": records,
    }
    (outdir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    indices = parse_nse_index_rows(outdir)
    normalized = {
        "source": "NSE index daily close archive (official public CSV)",
        "fetchedAt": manifest["generatedAt"],
        "note": "Daily OHLCV derived verbatim from NSE ind_close_all files. Research/educational use only; not live data.",
        "symbols": indices,
    }
    norm_dir = outdir / "normalized"
    norm_dir.mkdir(parents=True, exist_ok=True)
    (norm_dir / "nse_indices.json").write_text(json.dumps(normalized, indent=2), encoding="utf-8")

    for source in sources:
        info = by_source[source]
        print(
            f"{source}: ok={info['ok']} cached={info['cached']} missing={info['missing']} "
            f"bytes={info['bytes']} sourceBytes={info['sourceBytes']} range={info['first_ok']}..{info['last_ok']}",
            flush=True,
        )
    for key, rows in indices.items():
        print(f"normalized {key}: {len(rows)} sessions", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
