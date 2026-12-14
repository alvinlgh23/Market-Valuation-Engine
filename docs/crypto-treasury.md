# Crypto holdings on the company page (owner-approved 2026-12-04)

Source idea: the owner's side project `Crypto_Treasury_Company/` (NAV, mNAV for MSTR, BMNR, MARA…). We keep its
arithmetic and drop everything else. Do not import or copy that folder; it stays outside the app (see .dockerignore).

## What the owner sees (numbers below are illustrative)

On any company that holds bitcoin or ether (by stored evidence), the company page gets a section
**"Crypto on the balance sheet"**:

```
Crypto on the balance sheet
815,061 BTC · as of 2026-11-30 · Strategy 8-K filed 2026-12-01            [source]
Worth $42.2B at BTC $51,794 (Dec 3 close)

Market cap $29.2B = 0.69× the crypto alone
After cash $2.5B, debt $6.8B and preferred $X.XB (10-Q, Sep 30): 0.77× net crypto value
Per share: crypto $103.96 · net crypto $93.43 · price $72.00

Not counted: staking income, future purchases, the operating business, tax.
```

- One line per fact, each with its own date and source. Nothing combined into a score.
- When crypto is under 50% of market cap (e.g. COIN), show only the first two lines plus
  "Crypto is 6% of market cap" — the company is valued on its business, not its coins.
- When crypto is 50% or more, add one line under the Valuation Read: "Most of this company's value is its crypto;
  the cash-flow valuation above does not capture it — see Crypto on the balance sheet."
- If the holdings evidence is older than 120 days, say so in amber: "Holdings last reported 2026-06-30 — may be out of date."
- No crypto evidence → no section. Never guess holdings.

## Not in scope (from the side project — dropped on purpose)

signal / UNDERVALUED / FAIR, `final_score`, `valuation_score`, "VERY ATTRACTIVE", confidence, position sizing,
`trade_enabled`, staking-yield assumptions, `operating_drag`, the hard-coded holdings table.

## Data

1. **Holdings, automatic (quarterly):** SEC companyfacts, already fetched by `engine/data_sources/sec_company.py`.
   Look for crypto unit-count concepts (check the live MSTR, MARA, COIN companyfacts first — likely names start with
   `CryptoAsset`, e.g. a number-of-units concept and fair-value concepts; the unit may be BTC/ETH or `pure`). Record
   what you found in this doc. If no unit-count concept exists for an issuer, skip the automatic path for it.
   These become evidence with `extraction_method: "sec_xbrl"`, `verification_status: "MACHINE_EXTRACTED"`.
2. **Holdings, curated (newer, e.g. weekly 8-Ks):** entries in `data/operational_evidence.json` using the existing
   schema, `metric: "btc_held"` or `"eth_held"`, `unit: "BTC"`/`"ETH"`, `source_type: "issuer_8k"`. Add **one** real,
   checkable MSTR entry only if you can verify it from the SEC filing text via `engine/data_sources/sec_filings.py`;
   otherwise add none and leave a note — never type in a number you have not read from a filing.
   The newest observation_date wins between 1 and 2.
3. **Cash, debt, preferred liquidation preference, shares outstanding:** from companyfacts (reuse `_select_debt`,
   `_instant_fact_at_end` etc.), each with its period end date. If preferred is missing, say "preferred: not found"
   and compute without it, labelled.
4. **Coin prices:** daily close of `BTC-USD` / `ETH-USD` through the existing market-history source
   (`engine/data_sources/market_history.py`), with the close date.
5. **Share price:** the same price the company page already uses.

### Concepts found in live SEC companyfacts (inspected 2026-12-04)

| Issuer | Holdings | Cash / debt / preferred / shares |
|---|---|---|
| MSTR | `us-gaap:CryptoAssetNumberOfUnits`, unit `Bitcoin` (847,666 at 2026-09-30, 10-Q filed 2026-11-02). Also `CryptoAssetFairValue` (USD), `CryptoAssetCost` (USD). | cash `CashAndCashEquivalentsAtCarryingValue`; debt `LongTermDebt` (= `LongTermDebtCurrent` + `LongTermDebtNoncurrent`); preferred `TemporaryEquityLiquidationPreference` (the preferred sits in temporary equity; `PreferredStockSharesOutstanding` is 0); shares: no outstanding-shares concept; weighted-average basic (`WeightedAverageNumberOfSharesOutstandingBasic`) is used, not diluted, because diluted counts the convertible notes that are already subtracted as debt. |
| MARA | No unit-count concept. `CryptoAssetFairValue` (USD, 2,843,785,000 at 2026-09-30), `CryptoAssetFairValueCurrent/Noncurrent`, `CryptoAssetCost`. | cash `CashAndCashEquivalentsAtCarryingValue`; debt `LongTermDebt`; `PreferredStockSharesOutstanding` = 0; shares `CommonStockSharesOutstanding`. |
| COIN | No unit-count concept. `CryptoAssetFairValue` (USD, 2,224,811,000 at 2026-09-30), `CryptoAssetFairValueRestricted`. (`srt:SafeguardingAssetPlatformOperatorCryptoAsset` is customer custody, not used.) | cash `CashAndCashEquivalentsAtCarryingValue`; debt `LongTermDebt`; no preferred fact dated 2026-09-30 (so "preferred: not found"); shares `CommonStockSharesOutstanding`. |

Decision: where no unit count exists (MARA, COIN) the automatic path does not produce a coin count. Instead the section shows the
filing's own dollar fair value of crypto assets ("Crypto assets held, fair value as reported", dated to the period end), with no coin
price line. Nothing is estimated. A preferred figure is only used when it carries the same period end as the cash figure.

**Corrections after review (2026-12-14, Devin review of PR #35):**
- The dollar figure comes only from the balance-sheet lines `CryptoAssetFairValueCurrent` + `CryptoAssetFairValueNoncurrent` of
  one date (the same number tagged as both lines counts once). The plain `CryptoAssetFairValue` concept is never used: Robinhood
  tags $37.9B of customer custody crypto with it. MARA therefore shows its $1.23B balance-sheet line, not the $2.84B disclosure.
- A balance-sheet value dated after a coin count supersedes the count (Bit Digital: 2022 BTC count vs. September 2026 10-Q).
- A machine-read count that is outside 1/3–3x of the balance-sheet value of its own date is not shown, and nothing is guessed
  (CleanSpark's 1,719 BTC collateral receivable arrives as 1,719,000 units).
- Debt is read only at the balance-sheet date: a total, else current + noncurrent lines, including notes- and loans-payable
  concepts (Nakamoto: $104.9M current + $60.0M long-term notes, not a March 2025 $64,370). One line alone is labelled as partial.

**Curated MSTR entry added:** `MSTR-2026-11-29-BTC-HELD`, 852,500 BTC as of 2026-11-29, read from the BTC Update table of the
Strategy Inc Form 8-K filed 2026-11-30 (accession 0001193125-26-480940) through `sec_filings.fetch_filing_text`.

## Engine

- New `engine/crypto_holdings.py`: `build_crypto_holdings(ticker, facts, evidence, prices, share_price) -> dict | None`.
  Pure function, no network; a thin collector gathers inputs. Output keys (all values with `as_of` + `source`):
  `holdings[] {asset, units, as_of, source_title, source_url, verification_status}`, `coin_price`, `crypto_value`,
  `market_cap`, `crypto_to_market_cap`, `cash`, `debt`, `preferred`, `net_crypto_value`, `price_to_crypto`,
  `price_to_net_crypto`, `per_share {crypto, net_crypto, price}`, `treasury_type: bool` (crypto ≥ 50% of market cap),
  `stale: bool`, `not_counted: [...]`, `missing: [...]`.
- Attach to the company payload as `crypto_holdings` in `engine/company_research.py` (next to `operational_research`).
  Never fail the company page if this fails: catch, log, omit.
- Plain words: follow `engine/plain_words.py` style. No buy/sell words.

## Frontend

- New `frontend/components/company/CryptoHoldings.tsx`, rendered in `CompanyResearchPage.tsx` right after the
  Valuation Read section, only when `company.raw.crypto_holdings` exists. Type it in the existing research types.
- Every number has its date next to it; each source is a link. Amber stale note. Match the existing
  snapshot-block styles; no new colours.
- Valuation Read gets the one extra line when `treasury_type`.

## Checklist

- [x] Inspect live companyfacts for MSTR, MARA, COIN; write the concept names found into this doc.
- [x] `engine/crypto_holdings.py` + collector; unit tests in `tests/test_crypto_holdings.py` with fixtures:
      treasury company, operating company with small holdings, no holdings, stale holdings, missing preferred,
      curated 8-K newer than XBRL.
- [x] Optional: one verified MSTR curated entry (only if read from the filing).
- [x] Hook into `company_research.py`, failure-safe.
- [x] `CryptoHoldings.tsx` + Valuation Read line + types.
- [x] `pytest` green; `npm run build -- --webpack` green; existing frontend tests green.
- [ ] Run it for MSTR, COIN and NVDA (no section) locally and paste the payload excerpts in the PR description.

Note: 5 `test_macro_world.py` tests and 9 `test_macro_experience.py` tests fail in this worktree (`No module named 'src'`, the nested Compass project); they do not touch this feature. The browser smoke `smoke:companies` needs a running server and was not run.
