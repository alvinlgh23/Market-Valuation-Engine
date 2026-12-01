"""Where the money went (owner-approved 2026-12-01).

A retail question like "money is rotating from chips to software - should I switch?" is answered with
facts only: which groups trailed the S&P 500, which beat it, and whether the group the story names
actually received anything. Fixed rules, no score, no recommendation.

Readings are price against the S&P 500 (the stored sector.<ETF>.rel_1m / rel_3m), so the words say
"beat / trailed the S&P 500", never that money was counted.

Rules
    out of a group    the group trailed the S&P 500 by LINE (2%) or more
    into a group      the group beat the S&P 500 by LINE or more
    A -> B            A out and B in                 -> INTO        "Out of chips into software."
                      A out and B not in             -> NOT_INTO    "Out of chips, not into software."
                      A not out                      -> NO_ROTATION "No rotation out of chips."
    where it went     the 11 S&P 500 sector ETFs (together they are the index): up to three that beat it
                      by LINE or more, and up to three that trailed it by LINE or more
"""

from __future__ import annotations

from typing import Any

from signal_history import SignalStore

LINE = 0.02
HORIZONS = (("rel_1m", "1 month"), ("rel_3m", "3 months"))
GROUP_NAMES = {"SMH": "Chips", "IGV": "Software", "CIBR": "Cybersecurity", "XLK": "Broad tech"}
SECTOR_NAMES = {"XLK": "Technology", "XLC": "Communication", "XLY": "Discretionary", "XLP": "Staples", "XLV": "Health care",
                "XLF": "Financials", "XLE": "Energy", "XLI": "Industrials", "XLB": "Materials", "XLU": "Utilities", "XLRE": "Real estate"}
PAIRS = (("SMH", "IGV"), ("SMH", "CIBR"))
GROUPS = ("SMH", "IGV", "CIBR", "XLK")


def name_of(etf: str) -> str:
    import Valuation_model as vm
    return GROUP_NAMES.get(etf) or SECTOR_NAMES.get(etf) or vm.SECTOR_ETFS.get(etf) or etf


def _pct(value: float) -> str:
    return f"{abs(value) * 100:.1f}%"


def _signed(value: float) -> str:
    return f"{'+' if value >= 0 else '−'}{abs(value) * 100:.1f}%"


def _against(name: str, value: float) -> str:
    return f"{name} {'beat' if value >= 0 else 'trailed'} the S&P 500 by {_pct(value)}"


def pair_reading(source: str, target: str, a: float | None, b: float | None) -> dict[str, Any]:
    """One horizon of A -> B. `a` and `b` are each group's return against the S&P 500."""
    a_name, b_name = name_of(source), name_of(target)
    if a is None or b is None:
        return {"state": "UNAVAILABLE", "sentence": f"No reading: {a_name if a is None else b_name} has no stored measurement."}
    if a > -LINE:
        return {"state": "NO_ROTATION", "sentence": f"No rotation out of {a_name.lower()}: {_against(a_name.lower(), a)}."}
    if b >= LINE:
        return {"state": "INTO", "sentence": f"Out of {a_name.lower()} into {b_name.lower()}. {_against(b_name, b)} while {a_name.lower()} trailed it by {_pct(a)}."}
    if b <= -LINE:
        detail = (f"{b_name} fell less than {a_name.lower()} ({_signed(b)} against {_signed(a)}) but still trailed the S&P 500." if b > a
                  else f"{b_name} trailed the S&P 500 by even more ({_signed(b)} against {_signed(a)}).")
    else:
        detail = f"{b_name} stayed within {LINE * 100:.0f}% of the S&P 500 ({_signed(b)}); {a_name.lower()} {_signed(a)}."
    return {"state": "NOT_INTO", "sentence": f"Out of {a_name.lower()}, not into {b_name.lower()}. {detail}"}


def where_it_went(values: dict[str, float | None], count: int = 3) -> dict[str, list[dict[str, Any]]]:
    """Among the 11 S&P 500 sectors: the groups that beat and trailed the index by LINE or more."""
    rows = [(etf, value) for etf, value in values.items() if etf in SECTOR_NAMES and value is not None]
    gained = sorted((row for row in rows if row[1] >= LINE), key=lambda row: -row[1])[:count]
    lost = sorted((row for row in rows if row[1] <= -LINE), key=lambda row: row[1])[:count]
    shape = lambda items: [{"etf": etf, "name": SECTOR_NAMES[etf], "value": value} for etf, value in items]   # noqa: E731
    return {"gained": shape(gained), "lost": shape(lost)}


def went_sentence(went: dict[str, list[dict[str, Any]]], horizon: str) -> str:
    gained = ", ".join(f"{row['name']} {_signed(row['value'])}" for row in went["gained"])
    if not gained:
        return f"Over {horizon}, no S&P 500 sector beat the index by {LINE * 100:.0f}% or more."
    return f"Over {horizon}, the sectors that beat the S&P 500 most: {gained}."


def stored_readings(store: SignalStore, etfs: list[str] | tuple[str, ...]) -> dict[str, dict[str, Any]]:
    output = {}
    for etf in etfs:
        output[etf] = {}
        for metric, _ in HORIZONS:
            row = store.latest(f"sector.{etf}.{metric}")
            output[etf][metric] = row["value"] if row and row.get("value") is not None else None
            output[etf][f"{metric}_date"] = row["observation_date"] if row else None
    return output


def build(store: SignalStore | None = None, group: str | None = None) -> dict[str, Any]:
    """The Markets-page reading; with `group` (a company's benchmark ETF), only the pairs that involve it."""
    store = store or SignalStore()
    etfs = list(dict.fromkeys([*GROUPS, *SECTOR_NAMES, *([group] if group else [])]))
    readings = stored_readings(store, etfs)
    dates = sorted({value for row in readings.values() for key, value in row.items() if key.endswith("_date") and value})
    pairs = [pair for pair in PAIRS if group is None or group in pair]
    horizons = []
    for metric, label in HORIZONS:
        values = {etf: row[metric] for etf, row in readings.items()}
        went = where_it_went(values)
        horizons.append({
            "metric": metric, "label": label,
            "pairs": [{"from": a, "to": b, "from_name": name_of(a), "to_name": name_of(b), **pair_reading(a, b, values.get(a), values.get(b))} for a, b in pairs],
            "went": went, "went_sentence": went_sentence(went, label),
        })
    shown = [etf for etf in ([group] if group and group not in GROUPS else []) + list(GROUPS)]
    return {
        "rule": f"Price against the S&P 500. Out of a group: it trailed the index by {LINE * 100:.0f}% or more; into a group: it beat it by "
                f"{LINE * 100:.0f}% or more. 'Where it went' looks only at the 11 S&P 500 sectors, which together make up the index.",
        "line": LINE, "as_of": dates[-1] if dates else None, "oldest": dates[0] if dates else None, "group": group,
        "groups": [{"etf": etf, "name": name_of(etf), **{key: readings[etf][key] for key in ("rel_1m", "rel_3m")}} for etf in shown],
        "horizons": horizons,
    }


if __name__ == "__main__":
    import json
    import sys
    print(json.dumps(build(group=sys.argv[1].upper() if len(sys.argv) > 1 else None), indent=2))
