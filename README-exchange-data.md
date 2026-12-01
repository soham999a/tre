# Free NSE/BSE data — what is what and how it works

Plain-language note for the offline research workbench. This is about **public, free, end-of-day exchange files** only. There is **no broker login, no order API, no live feed, and no buy/sell** anywhere in this extraction.

## One-line summary

We downloaded the freely available daily NSE/BSE files into raw form, kept a `manifest.json` that says exactly which file came from where, and made a small normalized NIFTY/BANK NIFTY candle file that can be used for historical testing.

## What was extracted

| Folder key inside manifest | What it is | What is inside | Coverage in this run |
| --- | --- | --- | --- |
| `nse_eq` | NSE cash-market stocks | Daily OHLC, volume, turnover; delivery columns from 2020 onward | 2016-11-28 → 2026-11-27 (old ZIP before 2020, `sec_bhavdata_full` from 2020) |
| `nse_idx` | NSE index close summary | Daily OHLC for all listed indices, including Nifty 50 and Nifty Bank | 2016-11-28 → 2026-11-27 |
| `nse_fo` | NSE F&O bhavcopy | Per-contract futures/options row: strike, expiry, option type, settle/close, volume, open interest, change in OI | 2016-11-28 → 2026-11-27 (old archive before 2024, UDiFF ZIP from 2024) |
| `bse_cm` | BSE cash-market bhavcopy | Daily OHLC, volume, trades for BSE stocks | 2016-11-28 → 2026-11-27 (old ZIP until 2024-07-07, UDiFF CSV from 2024-07-08) |
| `bse_fo` | BSE derivatives bhavcopy | Futures/options contract rows with strike, expiry, close, volume, OI | 2024-07-08 → 2026-11-27 |

Holidays and non-trading days are recorded as `missing`; they are not errors. Weekends are skipped by the fetcher.

### Extraction snapshot (this run)

| Source | Files kept | Missing weekdays | Available range | Stored size |
| --- | ---: | ---: | --- | ---: |
| `nse_eq` | 2,554 | 56 | 2016-11-28 → 2026-11-27 | 219 MB |
| `nse_idx` | 2,460 | 150 | 2016-11-28 → 2026-11-27 | 10 MB |
| `nse_fo` | 2,383 | 227 | 2016-11-28 → 2026-11-27 | 1,620 MB |
| `bse_cm` | 2,470 | 140 | 2016-11-28 → 2026-11-27 | 331 MB |
| `bse_fo` | 591 | 34 | 2024-07-08 → 2026-11-27 | 18 MB |

Total: **10,458 raw files** in a single verified ZIP of about **2.2 GB**. The final manifest pass labels almost everything `cached` because the files were already downloaded during earlier passes; `ok + cached` is the number of files actually available. Normalized NIFTY 50 and BANK NIFTY each contain **2,459 sessions** from 2016-11-28 to 2026-11-27.

## Where the files are

- `data/exchange/manifest.json` — the catalogue. For every source/day it records the original URL, file path, status (`ok`, `cached`, `missing`), original byte size, stored byte size and SHA-256.
- `data/exchange/normalized/nse_indices.json` — ready-to-use daily OHLCV arrays for `NIFTY 50` and `BANK NIFTY`, taken from the official NSE index files.
- `data/exchange-raw.zip` — all raw source files in one ZIP. CSV payloads are gzip-wrapped and ZIP payloads are kept exactly as downloaded. This keeps the cloud-synced workspace small while preserving the original bytes.
- `public/data/exchange-summary.json` — small browser-readable summary used by the website's **Data archive** page.

Raw file naming is `raw/<source>/<year>/<month>/<YYYY-MM-DD>.csv.gz` or `.zip`. A `.csv.gz` file is the exact exchange CSV inside a gzip container; decompress it before parsing.

## How the extraction works

1. The fetcher loops over weekdays from the start date to the end date.
2. For each source it tries known **official public URL patterns** in priority order.
3. A response is accepted only if it is a real CSV/ZIP payload, not a BSE homepage HTML page returned with HTTP 200.
4. CSV bytes are gzip-wrapped; ZIP bytes are saved verbatim.
5. Every accepted file gets a manifest record with URL, size and hash.
6. NSE index rows are parsed into the normalized NIFTY/BANK NIFTY candle file.
7. The packaging script puts all raw files into one ZIP and copies the two small summary files into `data/exchange/`.

Check on the website: open `http://127.0.0.1:3000`, click **Data archive** in the Research sidebar. It shows source counts, coverage, normalized session counts and ZIP verification.

Command-line check (read-only, no network):

```bash
python scripts/check-exchange-data.py
```

Add `--quick` if you only want the counts and want to skip the full ZIP CRC check.

Rerun or refresh with:

```bash
python scripts/fetch-exchange-data.py --start-date 2016-11-28 --end-date 2026-11-27 --outdir <local-temp-dir> --workers 48
python scripts/package-exchange-data.py --src <local-temp-dir> --zip data/exchange-raw.zip --summary-dir data/exchange
```

Already-downloaded files are skipped as `cached`. After packaging this run, the local temp files were deleted to save disk, so a rerun starts fresh unless you first extract `data/exchange-raw.zip` back into `<local-temp-dir>`. Delete a specific dated file if you want to refetch only that day.

## Why some data is missing

- **NSE F&O changed format in 2024.** The old `content/historical/DERIVATIVES/.../foDDMMMyyyy bhav.csv.zip` archive works before 2024 and also through 2024-07-05. NSE discontinued it w.e.f. 2024-07-08 (Circular 62424) and moved to `content/fo/BhavCopy_NSE_FO_0_0_0_YYYYMMDD_F_0000.csv.zip`. The fetcher uses the new UDiFF ZIP from 2024-01-01 onward, so there is no gap.
- **NSE equity delivery columns start in 2020.** Older `EQUITIES` ZIPs have OHLCV but not the newer delivery fields.
- **BSE UDiFF starts 2024-07-08.** Older BSE files are available only in the old ZIP format, and old BSE F&O is not covered here.
- **Index files are summary files.** `ind_close_all` is daily index OHLC, not option-chain or tick data.

## What this data can and cannot do

Can do:
- historical walk-forward tests on official index candles,
- stock cash-market research on daily OHLCV,
- F&O end-of-day research using strike/expiry/OI for the covered periods,
- rebuild the app's candle dataset from an official source instead of Yahoo.

Cannot do:
- intraday or tick replay,
- historical option-chain snapshots, bid/ask, IV surface or live premiums,
- verify simulated fills or liquidity,
- place orders or connect to a broker.

## Boundaries

Public exchange files are research/educational inputs, not a certified live feed. Paid vendors (TrueData, GlobalDataFeeds, TickData, Refinitiv, Bloomberg, etc.) and broker APIs are deliberately **not** used in this step. They can be considered later only as a separate data-licensing decision; Zerodha/Kite order APIs stay outside this offline workbench.
