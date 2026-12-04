"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { loadCompanyCard } from "../../lib/company-card";
import { refreshLine, useDailyRefresh } from "../../lib/daily-refresh";
import { resetWatchlistLoaders, type SummaryRow } from "../../lib/watchlist-summary";
import { CompareTable } from "./CompareTable";
import { GapBar, gapMode } from "../ui/GapBar";
import { loadTodayHoldings, resetTodayHoldings } from "../../lib/today-client";
import type { TodayHolding, TodayPayload } from "../../lib/today-model";
import { BOARD_GROUPS, businessFacts, changedThisWeek, digestLine, groupBoard, priceAsk, rowFlag, type BoardKey } from "../../lib/watchlist-board";
import { factorBreakdown, type Attribution, type PriceReading } from "./PriceDrivers";

type Drivers = { ticker: string; reading: PriceReading; attribution: Attribution & { recent_move?: { latest_price?: number | null; since_window_end?: { stock_change: number; from: string; to: string } | null } | null }; archetype_source: string | null };
type WeightTier = "core" | "standard" | "watch";
type WatchlistMode = "overview" | "matrix";

const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CHF", "CNY", "HKD", "SGD", "AUD", "CAD", "KRW", "INR", "TWD"];

function savedCurrency() { try { return window.localStorage.getItem("chainstox.homeCurrency") || "USD"; } catch { return "USD"; } }
function savedWeights(): Record<string, WeightTier> {
  try {
    const raw = window.localStorage.getItem("chainstox.weights");
    return raw ? (JSON.parse(raw) as Record<string, WeightTier>) : {};
  } catch { return {}; }
}

function fmtMoney(val: number | null | undefined, currency = "USD") {
  if (typeof val !== "number" || !Number.isFinite(val)) return "—";
  const sym = currency === "USD" ? "$" : `${currency} `;
  return `${sym}${val >= 100 ? Math.round(val).toLocaleString("en-US") : val.toFixed(2)}`;
}

const usdMove = (usd: number | undefined) => (usd == null ? "—" : `${usd >= 0 ? "+" : "−"}${Math.abs(usd * 100).toFixed(1)}%`);

/** The one tag for what drove the 3-month move: the engine's own short wording, never a second vocabulary. */
function driverTag(drv: Drivers | undefined): { text: string; tone: "calm" | "watch" | "company" | "fundamentals" } {
  if (!drv?.reading) return { text: "Checking price drivers…", tone: "calm" };
  const kind = drv.reading.kind;
  const text = drv.reading.short ?? drv.reading.label;
  return { text, tone: kind === "fundamentals" ? "fundamentals" : kind === "company" ? "company" : kind === "watch" ? "watch" : "calm" };
}

export function WatchlistTable() {
  const [rows, setRows] = useState<SummaryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drivers, setDrivers] = useState<Record<string, Drivers> | null>(null);
  const [hydrating, setHydrating] = useState<Record<string, boolean>>({});
  const [weights, setWeights] = useState<Record<string, WeightTier>>(() => (typeof window === "undefined" ? {} : savedWeights()));
  const [mode, setMode] = useState<WatchlistMode>("overview");
  const router = useRouter();
  const [compareKey, setCompareKey] = useState(0);
  const [today, setToday] = useState<TodayPayload | null | undefined>(undefined);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);

  const fetchSummaryAndDrivers = useCallback(() => {
    fetch("/api/research?action=watchlist-summary", { cache: "no-store" })
      .then(async (response) => { const body = await response.json(); if (Array.isArray(body.rows)) setRows(body.rows as SummaryRow[]); })
      .catch(() => {});
    fetch("/api/research?action=watchlist-drivers", { cache: "no-store" })
      .then(async (response) => { const body = await response.json(); if (Array.isArray(body.rows)) setDrivers(Object.fromEntries((body.rows as Drivers[]).map((row) => [row.ticker, row]))); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    loadTodayHoldings().then((data) => { if (active) setToday(data); });
    return () => { active = false; };
  }, [compareKey]);

  const hydrateTicker = useCallback((ticker: string) => {
    setHydrating((prev) => ({ ...prev, [ticker]: true }));
    return loadCompanyCard(ticker)
      .then(() => { fetchSummaryAndDrivers(); resetTodayHoldings(); setCompareKey((k) => k + 1); })
      .finally(() => { setHydrating((prev) => { const copy = { ...prev }; delete copy[ticker]; return copy; }); });
  }, [fetchSummaryAndDrivers]);

  // P20 item 6: missing cards are built by the daily background refresh, not one by one from this page.
  const refresh = useDailyRefresh(useCallback(() => { fetchSummaryAndDrivers(); resetTodayHoldings(); setCompareKey((k) => k + 1); }, [fetchSummaryAndDrivers]));
  const refreshNote = refreshLine(refresh);
  const refreshing = refresh?.state === "RUNNING";

  /** Saves the list; false (rows restored, reason shown) when it was refused, e.g. a visitor (owner-only, 403). */
  const saveList = async (tickers: string[], previous: SummaryRow[]) => {
    try {
      const response = await fetch("/api/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "watchlist-set", tickers }) });
      const body = await response.json();
      if (!response.ok || body.status !== "OK") throw new Error(body.error ?? (body.errors ?? ["Couldn't save the list."]).join(" "));
      resetWatchlistLoaders();
      return true;
    } catch (failure) {
      setRows(previous); setToast({ text: failure instanceof Error ? failure.message : "Couldn't save the list." });
      return false;
    }
  };

  const removeTicker = (ticker: string) => {
    if (!rows) return;
    const previous = rows, index = rows.findIndex((row) => row.ticker === ticker);
    const next = rows.filter((row) => row.ticker !== ticker);
    setRows(next); void saveList(next.map((row) => row.ticker), previous);
    setToast({ text: `Removed ${ticker}`, undo: () => { const restored = [...next]; restored.splice(index, 0, previous[index]); setRows(restored); void saveList(restored.map((row) => row.ticker), next); } });
  };

  const addTicker = (ticker: string) => {
    if (!rows || rows.some((row) => row.ticker === ticker)) return;
    const previous = rows, next: SummaryRow[] = [...rows, { ticker, last_card: null, axes: {}, changed: [] }];
    setRows(next);
    void saveList(next.map((row) => row.ticker), previous).then((saved) => { if (saved) void hydrateTicker(ticker); });
    setToast({ text: `Added ${ticker} — reading filings & valuation in background…` });
  };

  const toggleStar = (ticker: string) => {
    setWeights((prev) => {
      const nextTier: WeightTier = prev[ticker] === "core" ? "standard" : "core";
      const updated = { ...prev, [ticker]: nextTier };
      try { window.localStorage.setItem("chainstox.weights", JSON.stringify(updated)); } catch { /* ignore */ }
      return updated;
    });
  };

  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 6000); return () => clearTimeout(timer); }, [toast]);

  const [currency, setCurrency] = useState(() => (typeof window === "undefined" ? "USD" : savedCurrency()));
  const [fx, setFx] = useState<Record<string, number | null> | null>(null);
  useEffect(() => {
    if (currency === "USD" || fx) return;
    let active = true;
    fetch("/api/research?action=fx-moves", { cache: "no-store" }).then(async (response) => { const body = await response.json(); if (active) setFx(body.fx?.home_per_usd_change ?? {}); }).catch(() => { if (active) setFx({}); });
    return () => { active = false; };
  }, [currency, fx]);

  const chooseCurrency = (value: string) => { setCurrency(value); try { window.localStorage.setItem("chainstox.homeCurrency", value); } catch { /* per-viewer convenience only */ } };
  const homeMove = (usd: number | undefined) => {
    if (usd == null) return "—";
    const usdText = `${usd >= 0 ? "+" : "−"}${Math.abs(usd * 100).toFixed(1)}%`;
    if (currency === "USD") return usdText;
    if (!fx) return "…";
    const change = fx[currency];
    if (change == null) return `${usdText} USD`;
    const home = (1 + usd) * (1 + change) - 1;
    return `${home >= 0 ? "+" : "−"}${Math.abs(home * 100).toFixed(1)}% ${currency}`;
  };

  useEffect(() => {
    let active = true;
    fetch("/api/research?action=watchlist-drivers", { cache: "no-store" })
      .then(async (response) => { const body = await response.json(); if (!active) return; if (Array.isArray(body.rows)) setDrivers(Object.fromEntries((body.rows as Drivers[]).map((row) => [row.ticker, row]))); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/research?action=watchlist-summary", { cache: "no-store" })
      .then(async (response) => { const body = await response.json(); if (!active) return; if (Array.isArray(body.rows)) setRows(body.rows as SummaryRow[]); else setError(body.error || "Watchlist unavailable."); })
      .catch((failure) => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, []);

  const holdingsByTicker = useMemo(() => new Map((today?.holdings ?? []).map((h) => [h.ticker, h])), [today]);
  const board = useMemo(() => {
    if (!rows || !today) return null;
    return groupBoard(today.holdings, rows.map((r) => r.ticker), (t) => weights[t] === "core");
  }, [rows, today, weights]);

  if (error) return <p className="watchlist-note">Watchlist unavailable: {error}</p>;
  if (!rows) return <p className="watchlist-note">Loading the watchlist…</p>;

  const hydratingCount = Object.keys(hydrating).length;

  const todayDate = new Date().toISOString().slice(0, 10);

  const renderOverviewRow = (row: SummaryRow) => {
    const starred = weights[row.ticker] === "core";
    const isHydrating = Boolean(hydrating[row.ticker]) || (refreshing && !row.valuation_detail);
    const h: TodayHolding | undefined = holdingsByTicker.get(row.ticker);
    const drv = drivers?.[row.ticker];
    const move3m = drv?.attribution?.windows?.["3M"]?.price_change;
    const recentBridge = drv?.attribution?.recent_move?.since_window_end;
    const price = row.valuation_detail?.price ?? row.latest_price ?? drv?.attribution?.recent_move?.latest_price ?? null;
    const currency = row.valuation_detail?.currency ?? "USD";
    const tag = driverTag(drv);
    const facts = h ? businessFacts(h.businessLine) : null;
    const ask = h?.compare ? priceAsk(h.compare) : null;
    const gap = h?.compare ? { ...h.compare, valuationState: h.compare.states.valuation } : null;
    const flag = h ? rowFlag(h, todayDate) : null;
    const changed = h ? changedThisWeek(h, todayDate) : false;

    return (
      <Link href={`/company/${row.ticker}`} className={`wl-clean-row${starred ? " is-starred" : ""}`} key={row.ticker}>
        <div className="wl-col-company">
          <button
            type="button"
            className={`wl-star${starred ? " active" : ""}`}
            aria-label={starred ? `Unpin ${row.ticker}` : `Pin ${row.ticker} to top`}
            title={starred ? "Core holding (click to unpin)" : "Pin as core holding"}
            onClick={(event) => { event.preventDefault(); event.stopPropagation(); toggleStar(row.ticker); }}
          >
            {starred ? "★" : "☆"}
          </button>
          <div className="wl-company-text">
            <div className="wl-company-id">
              <b>{row.ticker}</b>
              <span>{row.name || row.ticker}</span>
            </div>
            <strong className="wl-price-num">{price == null && isHydrating ? "Syncing…" : fmtMoney(price, currency)}</strong>
            {changed ? (
              <button type="button" className="wl-changed" onClick={(event) => { event.preventDefault(); event.stopPropagation(); router.push("/"); }}>
                <i aria-hidden="true" />Changed this week → Today
              </button>
            ) : null}
          </div>
        </div>

        <div className="wl-col-business">
          {h && facts ? <p title={h.businessLine ?? undefined}>{facts}</p> : <p className="wl-nocard">{isHydrating ? "Reading filings…" : "No stored reading yet"}</p>}
          {flag ? (
            <p className={`wl-flag ${flag.kind}`} title={flag.title}>{flag.kind === "ai" ? <><b>AI · from the filing</b> {flag.text}</> : flag.text}</p>
          ) : null}
        </div>

        <div className="wl-ask">
          {ask ? <p>{ask.text}</p> : <p className="wl-nocard">—</p>}
          {gap && (gapMode(gap) === "growth" || gapMode(gap) === "roe") ? <GapBar gap={gap} compact label={false} /> : null}
        </div>

        <div className="wl-col-driver" title={drv ? factorBreakdown(drv.attribution) : undefined}>
          <div className="wl-driver-top">
            <strong className={move3m == null ? "" : move3m >= 0 ? "up" : "down"}>{usdMove(move3m)}</strong>
            {recentBridge && Math.abs(recentBridge.stock_change) >= 0.03 ? (
              <small className={recentBridge.stock_change >= 0 ? "up" : "down"}>
                {recentBridge.stock_change >= 0 ? "+" : "−"}{Math.abs(recentBridge.stock_change * 100).toFixed(1)}% since Fri
              </small>
            ) : <small>3M total</small>}
          </div>
          <span className={`wl-noise-pill tone-${tag.tone}`}>{tag.text}</span>
        </div>

        <div className="wl-col-actions">
          <button
            type="button"
            className="wl-remove"
            aria-label={`Remove ${row.ticker} from the watchlist`}
            title={`Remove ${row.ticker}`}
            onClick={(event) => { event.preventDefault(); event.stopPropagation(); removeTicker(row.ticker); }}
          >
            ×
          </button>
        </div>
      </Link>
    );
  };

  const rowByTicker = new Map(rows.map((r) => [r.ticker, r]));
  const counts: Record<BoardKey, number> = board
    ? { BETTER: board.BETTER.length, MIXED: board.MIXED.length, WORSE: board.WORSE.length, UNKNOWN: board.UNKNOWN.length }
    : { BETTER: 0, MIXED: 0, WORSE: 0, UNKNOWN: 0 };

  return (
    <section className="watchlist-grid wl-redesigned" aria-label="Watchlist">
      <header className="wl-top-bar">
        <div className="wl-title-group">
          <h1 className="display-h">Watchlist</h1>
          <p className="wl-digest">
            {board ? digestLine(rows.length, counts) : today === null ? `${rows.length} ${rows.length === 1 ? "company" : "companies"} · stored cards unavailable` : `${rows.length} ${rows.length === 1 ? "company" : "companies"} · reading the stored cards…`}
            {hydratingCount > 0 ? <span className="wl-sync-inline"> · building {hydratingCount} {hydratingCount === 1 ? "card" : "cards"}…</span> : null}
          </p>
          {refreshNote ? <p className={`data-refresh tone-${refreshNote.tone}`} role="status"><i aria-hidden="true" />{refreshNote.text}</p> : null}
        </div>

        <div className="wl-toolbar">
          <TickerAdd existing={rows.map((row) => row.ticker)} onAdd={addTicker} />
          <div className="wl-mode-switch" role="tablist" aria-label="Watchlist view mode">
            <button type="button" role="tab" aria-selected={mode === "overview"} className={mode === "overview" ? "active" : ""} onClick={() => setMode("overview")}>Overview</button>
            <button type="button" role="tab" aria-selected={mode === "matrix"} className={mode === "matrix" ? "active" : ""} onClick={() => setMode("matrix")}>Compare</button>
          </div>
        </div>
      </header>

      {toast ? <div className="wl-toast" role="status">{toast.text}{toast.undo ? <button type="button" onClick={() => { toast.undo?.(); setToast(null); }}>Undo</button> : null}</div> : null}

      {!rows.length ? (
        <div className="wl-empty-starter">
          <p>Your watchlist is empty. Search above to add any stock, or start with a preset portfolio:</p>
          <div>
            <button type="button" onClick={() => { const preset = ["NVDA", "MSFT", "AAPL", "GOOGL", "AMZN", "META"]; setRows(preset.map((t) => ({ ticker: t, last_card: null, axes: {}, changed: [] }))); void saveList(preset, []); }}>US Tech Leaders</button>
            <button type="button" onClick={() => { const preset = ["COST", "V", "LLY", "JPM", "CAT", "WMT"]; setRows(preset.map((t) => ({ ticker: t, last_card: null, axes: {}, changed: [] }))); void saveList(preset, []); }}>Quality Compounders</button>
          </div>
        </div>
      ) : mode === "overview" ? (
        board ? (
          <div className="wl-sections">
            <div className="wl-clean-head" aria-hidden="true">
              <span>Company</span>
              <span>Business</span>
              <span>What the price asks</span>
              <span>Price, 3 months</span>
              <span />
            </div>
            {BOARD_GROUPS.map((group) => board[group.key].length ? (
              <section className="wl-group" aria-label={group.label} key={group.key}>
                <header className="wl-group-head">
                  <span className={`wl-group-dot ${group.key}`} />
                  <h2>{group.label}</h2>
                  <small>{board[group.key].length}</small>
                </header>
                <div className="wl-group-list">
                  {board[group.key].map((t) => rowByTicker.get(t)).filter((r): r is SummaryRow => !!r).map(renderOverviewRow)}
                </div>
              </section>
            ) : null)}
          </div>
        ) : <p className="watchlist-note">{today === null ? "The stored cards are unavailable right now." : "Reading the stored cards…"}</p>
      ) : (
        <>
          <div className="cmp-toolbar">
            <label className="wl-currency-compact" title="Show 3-month returns in your home currency">
              <select aria-label="Display currency" value={currency} onChange={(event) => chooseCurrency(event.target.value)}>
                {CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
              </select>
            </label>
          </div>
          <CompareTable reloadKey={compareKey} core={weights} moveText={currency === "USD" ? undefined : homeMove} />
        </>
      )}
    </section>
  );
}

function TickerAdd({ existing, onAdd }: { existing: string[]; onAdd: (ticker: string) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<{ ticker: string; name: string }>>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!query.trim()) return;
    let active = true;
    const timer = setTimeout(() => {
      fetch(`/api/research?action=ticker-search&q=${encodeURIComponent(query.trim())}`, { cache: "no-store" })
        .then((response) => response.json()).then((body) => { if (active) setResults(Array.isArray(body.results) ? body.results : []); }).catch(() => { if (active) setResults([]); });
    }, 100);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);

  const activeResults = query.trim() ? results : [];

  const pick = (ticker: string) => {
    if (existing.includes(ticker)) {
      setQuery(""); setResults([]); setMessage(null);
      router.push(`/company/${ticker}`);
      return;
    }
    if (existing.length >= 40) { setMessage("The list holds at most 40 companies."); return; }
    onAdd(ticker); setQuery(""); setResults([]); setMessage(null);
  };

  return (
    <form
      className="wl-add"
      onSubmit={(event) => {
        event.preventDefault();
        const raw = query.trim().toUpperCase();
        if (activeResults[0]) pick(activeResults[0].ticker);
        else if (/^[A-Z][A-Z0-9.\-]{0,6}$/.test(raw)) router.push(`/company/${raw}`);
        else if (raw) setMessage(`No listed company matches "${query.trim()}".`);
      }}
    >
      <input
        id="company-index-ticker"
        value={query}
        onChange={(event) => { setQuery(event.target.value); setMessage(null); }}
        placeholder="Add or open ticker (AAPL, Apple)…"
        aria-label="Add or open a company"
        autoComplete="off"
      />
      {activeResults.length ? (
        <ul role="listbox">
          {activeResults.map((item) => {
            const onList = existing.includes(item.ticker);
            return (
              <li key={item.ticker}>
                <button type="button" onClick={() => pick(item.ticker)}>
                  <b>{item.ticker}</b>
                  <span>{item.name}</span>
                  <small>{onList ? "Open →" : "+ Add"}</small>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {message ? <p role="alert">{message}</p> : null}
    </form>
  );
}
