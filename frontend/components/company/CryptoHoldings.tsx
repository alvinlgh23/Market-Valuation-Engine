"use client";

import type { CryptoFact, CryptoHoldings as Holdings } from "../../lib/company-economics-types";

const usd = (n: number | null | undefined) => {
  if (n == null) return "n/a";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
};
const price = (n: number | null | undefined) => (n == null ? "n/a" : `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`);
const times = (n: number | null | undefined) => (n == null ? "n/a" : `${n.toFixed(2)}×`);
const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "date unknown");

function Src({ fact }: { fact: CryptoFact | null | undefined }) {
  if (!fact?.source_url) return null;
  return <> <a href={fact.source_url} target="_blank" rel="noreferrer">source</a></>;
}

export const CRYPTO_VALUATION_NOTE = "Most of this company's value is its crypto; the cash-flow valuation above does not capture it — see Crypto on the balance sheet.";

export function CryptoHoldings({ data }: { data: Holdings }) {
  const share = data.crypto_to_market_cap;
  const small = share != null && share < 0.5;
  const filed = (f: CryptoFact | null) => (f?.source ? f.source.replace(/^SEC /, "") : "source not found");

  return <section className="crypto-holdings snapshot-block" aria-label="Crypto on the balance sheet">
    <header><span>₿</span><strong>Crypto on the balance sheet</strong></header>

    {data.stale ? <p className="crypto-stale">Holdings last reported {day(data.holdings_newest_as_of)} — may be out of date.</p> : null}

    {data.holdings_basis === "units"
      ? data.holdings.map((h) => <p key={h.asset}>
        <b>{h.units.toLocaleString("en-US")} {h.asset}</b> · as of {day(h.as_of)} · {h.source_title ?? "source not stated"}
        {h.source_url ? <> <a href={h.source_url} target="_blank" rel="noreferrer">source</a></> : null}
        <small> {h.extraction_method === "sec_xbrl" ? "machine-read from SEC data" : "read from the filing text"}</small>
      </p>)
      : <p><b>Crypto assets held, fair value as reported {usd(data.crypto_value?.value)}</b> · as of {day(data.crypto_value?.as_of)} · {filed(data.crypto_value)}<Src fact={data.crypto_value} />
        <small> The filing gives a dollar value, not a count of coins.</small></p>}

    {data.holdings_basis !== "units" && data.holdings.length
      ? data.holdings.map((h) => <p key={h.asset} className="crypto-newer">
        Newer disclosure: <b>{h.units.toLocaleString("en-US")} {h.asset}</b> · as of {day(h.as_of)} · {h.source_title ?? "source not stated"}
        {h.source_url ? <> <a href={h.source_url} target="_blank" rel="noreferrer">source</a></> : null}
        <small> Not added to the value above, which is the full treasury on an earlier date.</small>
      </p>) : null}

    {data.holdings_basis === "units" ? (data.crypto_value
      ? <p>Worth <b>{usd(data.crypto_value.value)}</b> at {Object.entries(data.coin_price).map(([asset, q], i) => <span key={asset}>{i ? ", " : ""}{asset} {price(q.value)} ({day(q.as_of)} close)</span>)}</p>
      : <p>Value not shown: no coin price was available ({data.missing.filter((m) => m.endsWith("price")).join(", ")}).</p>) : null}

    {small ? null : data.market_cap && data.price_to_crypto != null
      ? <p>Market cap <b>{usd(data.market_cap.value)}</b> ({day(data.market_cap.as_of)} price × {data.shares?.basis ?? "shares"}, {day(data.shares?.as_of)}) = <b>{times(data.price_to_crypto)}</b> the crypto alone</p>
      : <p>Market cap not available, so the comparison with crypto is not shown.</p>}

    {small && share != null ? <p>Crypto is {(share * 100).toFixed(share < 0.1 ? 1 : 0)}% of market cap.</p> : null}

    {!small && data.net_crypto_value ? <>
      <p>
        After cash <b>{data.cash ? usd(data.cash.value) : "not found"}</b>{data.cash ? <> ({day(data.cash.as_of)}<Src fact={data.cash} />)</> : null},
        {" "}debt <b>{data.debt ? usd(data.debt.value) : "not found"}</b>{data.debt ? <> ({day(data.debt.as_of)}<Src fact={data.debt} />)</> : null}
        {" "}and preferred <b>{data.preferred ? usd(data.preferred.value) : "not found"}</b>{data.preferred ? <> ({day(data.preferred.as_of)}, {data.preferred.basis}<Src fact={data.preferred} />)</> : null}:
        {" "}<b>{times(data.price_to_net_crypto)}</b> net crypto value of {usd(data.net_crypto_value.value)}
      </p>
      {data.net_crypto_value.left_out?.length ? <p className="crypto-left-out">Computed without: {data.net_crypto_value.left_out.join(", ")} (not found in the filings).</p> : null}
      <p>Per share: crypto <b>{price(data.per_share.crypto)}</b> · net crypto <b>{price(data.per_share.net_crypto)}</b> · price <b>{price(data.per_share.price)}</b> ({day(data.per_share.as_of)} close; shares as of {day(data.per_share.shares_as_of)})</p>
    </> : null}

    <small>Not counted: {data.not_counted.join(", ")}.</small>
  </section>;
}
