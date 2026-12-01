#!/usr/bin/env python3
"""Build a compact offline F&O replay file from the bundled official NSE UDiFF archives.

Only daily settlement prices are used. This is not an intraday option chain, not a
broker feed and not an execution record. Research/educational use only.
"""

from __future__ import annotations

import csv
import io
import json
import statistics
import zipfile
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "data" / "exchange-raw.zip"
OUTPUT = ROOT / "public" / "data" / "fo-daily.json"
START = "2024-10-01"
SYMBOLS = ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "NIFTYNXT50")
STRATEGIES = ("Short straddle", "Iron condor", "Bull put spread", "Directional future")


def number(value: str | None) -> float:
    try:
        return float(str(value or "0").replace(",", ""))
    except ValueError:
        return 0.0


def settlement(row: dict[str, str]) -> float:
    return number(row.get("SttlmPric")) or number(row.get("ClsPric"))


def parse_old(row: dict[str, str]) -> dict[str, object] | None:
    # Old bhavcopy files predate UDiFF and do not carry a reliable lot-size field.
    return None


def parse_udiff(row: dict[str, str]) -> dict[str, object] | None:
    symbol = row.get("TckrSymb", "").strip()
    if symbol not in SYMBOLS:
        return None
    kind = row.get("FinInstrmTp", "").strip()
    if kind not in ("IDO", "IDF"):
        return None
    expiry = row.get("XpryDt", "").strip()
    if not expiry or expiry < START:
        return None
    lot = int(number(row.get("NewBrdLotQty")))
    if lot <= 0:
        return None
    return {
        "symbol": symbol,
        "kind": kind,
        "expiry": expiry,
        "strike": int(round(number(row.get("StrkPric")))),
        "option": row.get("OptnTp", "").strip(),
        "settle": settlement(row),
        "close": number(row.get("ClsPric")),
        "high": number(row.get("HghPric")),
        "low": number(row.get("LwPric")),
        "spot": number(row.get("UndrlygPric")),
        "oi": int(number(row.get("OpnIntrst"))),
        "volume": int(number(row.get("TtlTradgVol"))),
        "lot": lot,
    }


def read_day(payload: bytes) -> dict[str, dict[str, object]]:
    inner = zipfile.ZipFile(io.BytesIO(payload))
    name = inner.namelist()[0]
    with inner.open(name) as handle:
        reader = csv.DictReader(io.TextIOWrapper(handle, encoding="utf-8", errors="replace"))
        fields = reader.fieldnames or []
        parsed = parse_udiff if "TradDt" in fields else parse_old
        out: dict[str, dict[str, object]] = {symbol: {} for symbol in SYMBOLS}
        for row in reader:
            item = parsed(row)
            if not item:
                continue
            symbol = item["symbol"]
            if item["kind"] == "IDF":
                out[symbol].setdefault("futures", []).append(item)
            else:
                key = f"{item['expiry']}|{item['strike']}|{item['option']}"
                out[symbol][key] = item
    return out


def build_symbol_chain(day: dict[str, object], date: str, previous_spot: float | None) -> dict[str, object] | None:
    expiries: set[str] = set()
    for key in day:
        if key != "futures" and "|" in key:
            expiries.add(key.split("|", 1)[0])
    future_by_expiry = {item["expiry"]: item for item in day.get("futures", [])}
    candidates = []
    for expiry in sorted(expiries):
        if expiry <= date:
            continue
        strikes: dict[int, dict[str, dict[str, object]]] = defaultdict(dict)
        volume = 0
        for key, item in day.items():
            if key == "futures" or not key.startswith(f"{expiry}|"):
                continue
            _, strike_text, option = key.split("|")
            if option not in ("CE", "PE") or item["settle"] <= 0:
                continue
            strikes[int(strike_text)][option] = item
            volume += item["volume"]
        usable = sorted(s for s, legs in strikes.items() if "CE" in legs and "PE" in legs)
        if len(usable) >= 12 and volume > 0:
            candidates.append((expiry, strikes, usable, volume))
    if not candidates:
        return None
    expiry, strikes, usable, _ = candidates[0]
    spots = [item["spot"] for item in strikes[usable[0]].values() if item["spot"] > 0]
    spot = statistics.median(spots) if spots else 0.0
    if spot <= 0:
        return None
    steps = [b - a for a, b in zip(usable, usable[1:]) if b > a]
    step = int(round(statistics.median(steps))) if steps else 0
    if step <= 0:
        return None
    lots = {item["lot"] for item in strikes[usable[0]].values()}
    lot = max(lots) if lots else 0
    future = future_by_expiry.get(expiry)
    if future is None:
        later = [item for item_date, item in future_by_expiry.items() if item_date > date]
        future = min(later, key=lambda item: item["expiry"]) if later else None
    return {
        "spot": round(spot, 2),
        "prevSpot": round(previous_spot if previous_spot and previous_spot > 0 else spot, 2),
        "expiry": expiry,
        "step": step,
        "lot": lot,
        "strikes": strikes,
        "usable": usable,
        "future": future,
    }


def make_leg(chain: dict[str, object], strike_index: int, option: str, side: str) -> dict[str, object] | None:
    usable = chain["usable"]
    if strike_index < 0 or strike_index >= len(usable):
        return None
    strike = usable[strike_index]
    item = chain["strikes"][strike].get(option)
    if not item or item["settle"] <= 0:
        return None
    return {
        "side": side,
        "option": option,
        "strike": strike,
        "premium": round(item["settle"], 2),
        "oi": item["oi"],
        "volume": item["volume"],
    }


def close_leg(chain: dict[str, object], leg: dict[str, object]) -> float | None:
    item = chain["strikes"].get(leg["strike"], {}).get(leg["option"])
    return round(item["settle"], 2) if item and item["settle"] > 0 else None


def strategy_result(name: str, legs: list[dict[str, object]], exit_chain: dict[str, object], lot: int, max_loss_points: float | None) -> dict[str, object] | None:
    exits = [close_leg(exit_chain, leg) for leg in legs]
    if any(value is None for value in exits):
        return None
    signed = []
    for leg, exit_premium in zip(legs, exits):
        direction = 1 if leg["side"] == "BUY" else -1
        signed.append(round(direction * (exit_premium - leg["premium"]) * lot, 2))
        leg["exitPremium"] = exit_premium
    gross = round(sum(signed), 2)
    credit = round(sum(-leg["premium"] if leg["side"] == "SELL" else leg["premium"] for leg in legs), 2)
    entry_notional = round(sum(leg["premium"] * lot for leg in legs), 2)
    max_loss = None if max_loss_points is None else round(max(float(max_loss_points) * lot - max(credit, 0) * lot, 0), 2)
    return {
        "grossPnlPerLot": gross,
        "entry": round(credit if name != "Directional future" else legs[0]["premium"], 2),
        "exit": round(-credit - gross / lot if name != "Directional future" else exits[0], 2),
        "credit": credit,
        "entryNotional": entry_notional,
        "maxLossPerLot": max_loss,
        "legs": legs,
    }


def build_strategies(chain: dict[str, object], exit_chain: dict[str, object]) -> dict[str, object]:
    usable = chain["usable"]
    middle = min(range(len(usable)), key=lambda i: abs(usable[i] - chain["spot"]))
    step = chain["step"]
    lot = chain["lot"]
    result: dict[str, object] = {}

    straddle = [make_leg(chain, middle, "CE", "SELL"), make_leg(chain, middle, "PE", "SELL")]
    if all(straddle):
        built = strategy_result("Short straddle", straddle, exit_chain, lot, None)
        if built:
            result["Short straddle"] = built

    condor = [
        make_leg(chain, middle + 2, "CE", "SELL"),
        make_leg(chain, middle + 4, "CE", "BUY"),
        make_leg(chain, middle - 2, "PE", "SELL"),
        make_leg(chain, middle - 4, "PE", "BUY"),
    ]
    if all(condor):
        built = strategy_result("Iron condor", condor, exit_chain, lot, step * 2)
        if built:
            result["Iron condor"] = built

    bull_put = [make_leg(chain, middle - 2, "PE", "SELL"), make_leg(chain, middle - 4, "PE", "BUY")]
    if all(bull_put):
        built = strategy_result("Bull put spread", bull_put, exit_chain, lot, step * 2)
        if built:
            result["Bull put spread"] = built

    future = chain.get("future")
    exit_future = exit_chain.get("future")
    if future and exit_future and future["settle"] > 0 and exit_future["settle"] > 0:
        direction = "LONG" if chain["spot"] >= chain["prevSpot"] else "SHORT"
        entry = round(future["settle"], 2)
        exit_value = round(exit_future["settle"], 2)
        sign = 1 if direction == "LONG" else -1
        result["Directional future"] = {
            "grossPnlPerLot": round((exit_value - entry) * sign * lot, 2),
            "entry": entry,
            "exit": exit_value,
            "credit": 0.0,
            "entryNotional": round(entry * lot, 2),
            "maxLossPerLot": round(max(future["high"] - future["low"], 0) * lot, 2),
            "direction": direction,
            "legs": [{
                "side": "BUY" if direction == "LONG" else "SELL",
                "option": "FUT",
                "strike": 0,
                "premium": entry,
                "exitPremium": exit_value,
                "oi": future["oi"],
                "volume": future["volume"],
            }],
        }
    return result


def main() -> None:
    with zipfile.ZipFile(ARCHIVE) as outer:
        entries = sorted(
            name for name in outer.namelist()
            if name.startswith("raw/nse_fo/") and Path(name).stem >= START and name.endswith(".zip")
        )
        snapshots: list[tuple[str, dict[str, dict[str, object]]]] = []
        previous_spot: dict[str, float] = {}
        for index, entry in enumerate(entries, 1):
            date = Path(entry).stem
            day = read_day(outer.read(entry))
            for symbol, raw in day.items():
                chain = build_symbol_chain(raw, date, previous_spot.get(symbol))
                if chain:
                    previous_spot[symbol] = chain["spot"]
                    day[symbol] = chain
                else:
                    day[symbol] = {}
            snapshots.append((date, day))
            if index % 100 == 0:
                print(f"read {index}/{len(entries)} sessions", flush=True)

    chains: dict[tuple[str, str], dict[str, object]] = {
        (date, symbol): day[symbol]
        for date, day in snapshots
        for symbol in SYMBOLS
        if day.get(symbol)
    }
    out_days: dict[str, dict[str, object]] = {}
    for index in range(len(snapshots) - 1):
        date, day = snapshots[index]
        next_date, next_day = snapshots[index + 1]
        symbols_out: dict[str, object] = {}
        for symbol in SYMBOLS:
            chain = chains.get((date, symbol))
            exit_chain = chains.get((next_date, symbol))
            if not chain or not exit_chain or chain["expiry"] != exit_chain["expiry"]:
                continue
            strategies = build_strategies(chain, exit_chain)
            if not strategies:
                continue
            symbols_out[symbol] = {
                "spot": chain["spot"],
                "prevSpot": chain["prevSpot"],
                "expiry": chain["expiry"],
                "step": chain["step"],
                "lot": chain["lot"],
                "exitDate": next_date,
                "strategies": strategies,
            }
        if symbols_out:
            out_days[date] = symbols_out

    payload = {
        "source": "NSE official derivatives bhavcopy (UDiFF), bundled exchange-raw.zip",
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
        "note": "Daily official settlement prices only. Entry is the selected session settlement; exit is the next session settlement for the same contract. No intraday chain, broker quote, margin validation or order routing.",
        "range": {"first": min(out_days), "last": max(out_days)},
        "symbols": list(SYMBOLS),
        "strategies": list(STRATEGIES),
        "days": out_days,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUTPUT} ({OUTPUT.stat().st_size / 1024 / 1024:.1f} MB, {len(out_days)} days)")


if __name__ == "__main__":
    main()
