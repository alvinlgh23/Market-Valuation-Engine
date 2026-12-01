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
    baskets (mock v2) equal-weight baskets of the companies in each business group (business_groups.py),
                      against the S&P 500 over the same windows, with the same rules; plus one sentence
                      when the size-weighted ETF and the equal-weight basket differ by SIZE_GAP or more
"""

from __future__ import annotations

from typing import Any

from signal_history import SignalStore, observation

LINE = 0.02
HORIZONS = (("rel_1m", "1 month"), ("rel_3m", "3 months"))
GROUP_NAMES = {"SMH": "Chips", "IGV": "Software", "CIBR": "Cybersecurity", "XLK": "Broad tech"}
SECTOR_NAMES = {"XLK": "Technology", "XLC": "Communication", "XLY": "Discretionary", "XLP": "Staples", "XLV": "Health care",
                "XLF": "Financials", "XLE": "Energy", "XLI": "Industrials", "XLB": "Materials", "XLU": "Utilities", "XLRE": "Real estate"}
PAIRS = (("SMH", "IGV"), ("SMH", "CIBR"))
BASKET_PAIRS = (("SEMIS", "APP_SOFTWARE"), ("SEMIS", "AI_INFRA"), ("SEMIS", "CYBER"))
BASKET_ETF = {"SEMIS": "SMH", "APP_SOFTWARE": "IGV", "CYBER": "CIBR"}
BASKET_NAMES = {"SEMIS": "Chip companies", "APP_SOFTWARE": "Application-layer companies", "AI_INFRA": "AI infrastructure companies",
                "CYBER": "Cybersecurity companies"}
MIN_BASKET = 4
SIZE_GAP = 0.03
WINDOWS = {"rel_1m": 21, "rel_3m": 63}
GROUPS = ("SMH", "IGV", "CIBR", "XLK")


def name_of(etf: str) -> str:
    import Valuation_model as vm
    return GROUP_NAMES.get(etf) or SECTOR_NAMES.get(etf) or vm.SECTOR_ETFS.get(etf) or etf


def _pct(value: float) -> str:
    return f"{abs(value) * 100:.1f}%"


def _signed(value: float) -> str:
    return f"{'+' if value >= 0 else '−'}{abs(value) * 100:.1f}%"


def _low(name: str) -> str:
    """Lower-case a name inside a sentence, keeping acronyms such as AI."""
    return name if name[:2].isupper() else name[:1].lower() + name[1:]


def _against(name: str, value: float) -> str:
    return f"{name} {'beat' if value >= 0 else 'trailed'} the S&P 500 by {_pct(value)}"


def pair_reading(source: str, target: str, a: float | None, b: float | None, a_name: str | None = None, b_name: str | None = None) -> dict[str, Any]:
    """One horizon of A -> B. `a` and `b` are each group's return against the S&P 500."""
    a_name, b_name = a_name or name_of(source), b_name or name_of(target)
    if a is None or b is None:
        return {"state": "UNAVAILABLE", "sentence": f"No reading: {a_name if a is None else b_name} has no stored measurement."}
    if a > -LINE:
        return {"state": "NO_ROTATION", "sentence": f"No rotation out of {_low(a_name)}: {_against(_low(a_name), a)}."}
    if b >= LINE:
        return {"state": "INTO", "sentence": f"Out of {_low(a_name)} into {_low(b_name)}. {_against(b_name, b)} while {_low(a_name)} trailed it by {_pct(a)}."}
    if b <= -LINE:
        detail = (f"{b_name} fell less than {_low(a_name)} ({_signed(b)} against {_signed(a)}) but still trailed the S&P 500." if b > a
                  else f"{b_name} trailed the S&P 500 by even more ({_signed(b)} against {_signed(a)}).")
    else:
        detail = f"{b_name} stayed within {LINE * 100:.0f}% of the S&P 500 ({_signed(b)}); {_low(a_name)} {_signed(a)}."
    return {"state": "NOT_INTO", "sentence": f"Out of {_low(a_name)}, not into {_low(b_name)}. {detail}"}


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


def basket_relative(closes: dict[str, list[float]], spy: list[float], days: int) -> float | None:
    """Equal-weight basket return over the last `days` sessions minus the S&P 500's. Each list is closing prices on
    the same trading days, oldest first; a company without that much history is left out of the average."""
    if len(spy) <= days or not spy[-1 - days]:
        return None
    returns = [prices[-1] / prices[-1 - days] - 1 for prices in closes.values() if len(prices) > days and prices[-1 - days]]
    if len(returns) < MIN_BASKET:
        return None
    return sum(returns) / len(returns) - (spy[-1] / spy[-1 - days] - 1)


def refresh_baskets(store: SignalStore | None = None, frames: dict[str, Any] | None = None) -> dict[str, Any]:
    """Daily, with the market prices: each business group's equal-weight basket against the S&P 500."""
    import business_groups
    store = store or SignalStore()
    groups = {group: business_groups.members(group) for group in business_groups.GROUPS}
    groups = {group: names for group, names in groups.items() if len(names) >= MIN_BASKET}
    if not groups:
        return {"state": "SKIPPED", "reason": "no stored business groups", "written": 0}
    if frames is None:
        from sector_flow import download_ohlcv
        frames = download_ohlcv(sorted({name for names in groups.values() for name in names} | {"SPY"}), period="6mo")
    if "SPY" not in frames:
        return {"state": "FAILED", "error": "SPY unavailable", "written": 0}
    calendar = frames["SPY"].index
    day = str(calendar[-1].date())
    spy = [float(value) for value in frames["SPY"]["Close"].tolist()]
    batch = []
    for group, names in groups.items():
        closes = {name: [float(value) for value in frames[name]["Close"].reindex(calendar).ffill().dropna().tolist()] for name in names if name in frames}
        for metric, days in WINDOWS.items():
            value = basket_relative(closes, spy, days)
            if value is not None:
                batch.append(observation(f"basket.{group}.{metric}", day, value, source="equal-weight business-group basket (Yahoo daily closes)", source_state="LIVE"))
        batch.append(observation(f"basket.{group}.size", day, float(len(closes)), source="business_groups.json", source_state="LIVE"))
    return {"state": "COMPLETED", "written": store.append(batch), "last": day, "groups": len(groups)}


def basket_rows(store: SignalStore) -> list[dict[str, Any]]:
    import business_groups
    rows = []
    for group in business_groups.GROUPS:
        values = {metric: store.latest(f"basket.{group}.{metric}") for metric in (*WINDOWS, "size")}
        if not values["rel_1m"] and not values["rel_3m"]:
            continue
        rows.append({"group": group, "name": business_groups.group_name(group), "members": business_groups.members(group),
                     "size": int(values["size"]["value"]) if values["size"] and values["size"]["value"] is not None else None,
                     "as_of": (values["rel_1m"] or values["rel_3m"])["observation_date"],
                     **{metric: values[metric]["value"] if values[metric] else None for metric in WINDOWS}})
    return rows


def size_note(group: str, etf_value: float | None, basket_value: float | None, horizon: str) -> str | None:
    """When the size-weighted ETF and the equal-weight basket of the same group tell different stories."""
    import business_groups
    etf = BASKET_ETF.get(group)
    if etf is None or etf_value is None or basket_value is None or abs(etf_value - basket_value) < SIZE_GAP:
        return None
    which = "the largest companies held up better than the rest" if etf_value > basket_value else "the largest companies did worse than the rest"
    return (f"Over {horizon}, {etf} (weighted by size) {'beat' if etf_value >= 0 else 'trailed'} the S&P 500 by {_pct(etf_value)}; the equal-weight "
            f"{_low(business_groups.group_name(group))} basket {'beat' if basket_value >= 0 else 'trailed'} it by {_pct(basket_value)}: {which}.")


def stored_readings(store: SignalStore, etfs: list[str] | tuple[str, ...]) -> dict[str, dict[str, Any]]:
    output = {}
    for etf in etfs:
        output[etf] = {}
        for metric, _ in HORIZONS:
            row = store.latest(f"sector.{etf}.{metric}")
            output[etf][metric] = row["value"] if row and row.get("value") is not None else None
            output[etf][f"{metric}_date"] = row["observation_date"] if row else None
    return output


def build(store: SignalStore | None = None, group: str | None = None, business_group: str | None = None) -> dict[str, Any]:
    """The Markets-page reading; with `group` (a company's benchmark ETF) and `business_group`, only the pairs that
    involve them."""
    store = store or SignalStore()
    baskets = basket_rows(store)
    basket_values = {row["group"]: row for row in baskets}
    basket_pairs = [pair for pair in BASKET_PAIRS if (group is None and business_group is None) or business_group in pair]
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
            "basket_pairs": [{"from": a, "to": b, "from_name": BASKET_NAMES.get(a, name_of_group(a)), "to_name": BASKET_NAMES.get(b, name_of_group(b)),
                              **pair_reading(a, b, (basket_values.get(a) or {}).get(metric), (basket_values.get(b) or {}).get(metric),
                                             BASKET_NAMES.get(a, name_of_group(a)), BASKET_NAMES.get(b, name_of_group(b)))} for a, b in basket_pairs],
            "size_notes": [note for note in (size_note(key, values.get(BASKET_ETF[key]), (basket_values.get(key) or {}).get(metric), label)
                                             for key in BASKET_ETF if business_group in (None, key) and (group is None or business_group == key))
                           if note],
        })
    shown = [etf for etf in ([group] if group and group not in GROUPS else []) + list(GROUPS)]
    return {
        "rule": f"Price against the S&P 500. Out of a group: it trailed the index by {LINE * 100:.0f}% or more; into a group: it beat it by "
                f"{LINE * 100:.0f}% or more. 'Where it went' looks only at the 11 S&P 500 sectors, which together make up the index.",
        "line": LINE, "as_of": dates[-1] if dates else None, "oldest": dates[0] if dates else None, "group": group,
        "groups": [{"etf": etf, "name": name_of(etf), **{key: readings[etf][key] for key in ("rel_1m", "rel_3m")}} for etf in shown],
        "horizons": horizons,
        "baskets": [row for row in baskets if business_group is None and group is None or row["group"] == business_group],
        "basket_rule": f"Equal-weight baskets of the companies grouped by their business description (at least {MIN_BASKET}); "
                       "the groups and the sentences that define them are on each company's Market view.",
    }


def name_of_group(group: str) -> str:
    import business_groups
    return business_groups.group_name(group)


if __name__ == "__main__":
    import json
    import sys
    print(json.dumps(build(group=sys.argv[1].upper() if len(sys.argv) > 1 else None), indent=2))
