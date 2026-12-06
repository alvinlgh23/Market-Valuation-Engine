"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { buildAlerts, dataAge, marketRead, type Alert } from "../../lib/alerts.mjs";
import { KIND_LABEL, KIND_RULES, buildFeed } from "../../lib/today-feed.mjs";
import type { ResearchSystem } from "../../lib/research-system-types";
import { loadWatchlistDrivers, type DriverRow } from "../../lib/watchlist-drivers";
import { loadWatchlistSummary, resetWatchlistLoaders, type SummaryRow } from "../../lib/watchlist-summary";
import { refreshLine, useDailyRefresh } from "../../lib/daily-refresh";
import { loadWatchlistEvents, type WatchlistEvents } from "../../lib/watchlist-events";
import {
  AGREEMENT_LABEL, BUSINESS_COLUMNS, VALUE_ROWS, businessColumn, daysBetween, shortDay, signed, valueRow,
  type TodayHolding, type TodayPayload,
} from "../../lib/today-model";
import { Criteria } from "./Criteria";
import { loadTodayHoldings, resetTodayHoldings } from "../../lib/today-client";

// Today (owner-approved redesign, 2026-12-01): what changed since the last look, in about 30 seconds.
// 1 holdings strip · 2 change feed · 3 what the filings say · 4 next 21 days · 5 three-month view (closed).
// The full list lives in Watchlist, sectors and themes in Markets, the full market story in Macro.

function coreHoldings(): Set<string> {
  try {
    const raw = window.localStorage.getItem("chainstox.weights");
    const weights = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    return new Set(Object.entries(weights).filter(([, tier]) => tier === "core").map(([t]) => t));
  } catch { return new Set(); }
}

function Card({ title, aside, children, className = "", label }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string; label?: string }) {
  return <section className={`tdy-card ${className}`} aria-label={label ?? title}>{title ? <header><h2>{title}</h2>{aside}</header> : null}{children}</section>;
}

// ---- 1. Holdings strip ------------------------------------------------------------------------------------------
type FeedItem = {
  id: string; date: string; ticker: string | null; tickers?: string[]; kind: string; headline: string; why: string; detail?: string; isNew: boolean; href: string;
  ai?: { note: string; quote: string | null; model: string | null; form: string | null; url: string | null };
};

function HoldingsStrip({ holdings, movers, core, read, loading }: { holdings: TodayHolding[]; movers: Set<string>; core: Set<string>; read: ReturnType<typeof marketRead>; loading: boolean }) {
  const first = holdings.find((h) => h.day?.to);
  const day = first?.day;
  const label = day?.to ? `${shortDay(day.to)} close${day.tradingDays != null && day.tradingDays > 1 ? `, since ${shortDay(day.from)}` : ""}` : null;
  return <section className="tdy-strip" aria-label="Last session's move in your holdings">
    <div className="tdy-strip-main">
      {read.chip ? <span className="tdy-pill">{read.chip}</span> : null}
      <span className="tdy-strip-label">{loading || !holdings.length ? "Reading your holdings…" : label ? `Last session (${label})` : "Last session"}</span>
      <Link href="/macro" className="tdy-band-link">Full market story →</Link>
    </div>
    {holdings.length ? <p className="tdy-line">
      {(() => {
        const parts: ReactNode[] = [];
        if (day?.spy != null) parts.push(<span key="spy" className="tdy-line-item"><span className="tdy-line-tk">S&amp;P</span> <span className={day.spy < 0 ? "down" : "up"}>{signed(day.spy, 1)}</span></span>);
        for (const h of holdings) {
          parts.push(<span key={h.ticker} className="tdy-line-item"><Link href={`/company/${h.ticker}`} className={`tdy-line-tk${movers.has(h.ticker) ? " unusual" : ""}`}
            title={movers.has(h.ticker) ? `${h.ticker}: an unusual move for this stock (see the feed)` : h.name ?? h.ticker}>{core.has(h.ticker) ? "★ " : ""}{h.ticker}</Link>
            {h.day?.stock != null ? <> <span className={h.day.stock < 0 ? "down" : "up"}>{signed(h.day.stock, 1)}</span></> : null}</span>);
        }
        return parts.flatMap((part, i) => (i ? [<span key={`dot-${i}`} className="tdy-line-sep" aria-hidden="true"> · </span>, part] : [part]));
      })()}
    </p> : null}
  </section>;
}

// ---- 2. Since your last look ----------------------------------------------------------------------------------------
function Headline({ item }: { item: FeedItem }) {
  const t = item.ticker;
  const at = t ? item.headline.search(new RegExp(`\\b${t.replace(/[.^=-]/g, "\\$&")}\\b`)) : -1;
  if (!t || at < 0) return <>{item.headline}</>;
  return <>{item.headline.slice(0, at)}<Link href={`/company/${t}`} className="tdy-tk">{t}</Link>{item.headline.slice(at + t.length)}</>;
}

function FeedRow({ item }: { item: FeedItem }) {
  const ai = item.ai;
  const rule = KIND_RULES[item.kind as keyof typeof KIND_RULES];
  const aiRule = ai ? `Checked AI filing review${ai.model ? ` (${ai.model})` : ""}: the quote is matched word for word against the company's ${ai.form ?? "filing"}. Not counted in any reading.` : null;
  return <li className={`tdy-feed-item kind-${item.kind}${item.isNew ? " is-new" : ""}`}>
    <span className="tdy-feed-date"><small className="tdy-kind">{KIND_LABEL[item.kind as keyof typeof KIND_LABEL]}</small>{shortDay(item.date)}</span>
    <div className="tdy-feed-body">
      <p className="tdy-feed-head">{ai ? <em className="tdy-ai-tag">AI note</em> : null} <b><Headline item={item} /></b></p>
      <p className="tdy-feed-why">{item.why} <Criteria criteria={ai ? { rule: aiRule!, now: ai.quote ? `“${ai.quote.slice(0, 320)}${ai.quote.length > 320 ? "…" : ""}”` : null } : { rule }}><small className="tdy-rule">Why this line?</small></Criteria></p>
      {item.detail ? <details className="tdy-more-detail"><summary>{item.kind === "market-flips" ? "Which holdings" : "What would change the reading"}</summary><p className="tdy-feed-detail">{item.detail}</p></details> : null}
    </div>
  </li>;
}

function FeedList({ items }: { items: FeedItem[] }) {
  const firstNew = items.findIndex((i) => i.isNew);
  return <ol className="tdy-feed">{items.flatMap((i, at) => at === firstNew
    ? [<li key="since" className="tdy-since" role="separator"><span>Since your last look</span></li>, <FeedRow key={i.id} item={i} />]
    : [<FeedRow key={i.id} item={i} />])}</ol>;
}

function Feed({ items, quietLine }: { items: FeedItem[]; quietLine: string | null }) {
  return <section className="tdy-feed-wrap" aria-label="Since your last look">
    <header className="tdy-section-head"><h2>This week</h2><small className="tdy-faint">Dated facts from the stored cards, last 7 days</small></header>
    {quietLine ? <p className="tdy-calm">{quietLine}</p> : null}
    {!items.length ? (quietLine ? null : <p className="tdy-empty">Nothing in the last 7 days.</p>)
      : quietLine
        ? <details className="tdy-earlier"><summary>Earlier this week ({items.length})</summary><FeedList items={items} /></details>
        : <FeedList items={items} />}
  </section>;
}

// ---- 3. What the filings say ------------------------------------------------------------------------------------------
function Filings({ holdings, core }: { holdings: TodayHolding[]; core: Set<string> }) {
  const rows = holdings.filter((h) => h.aiNotes?.notes.length)
    .sort((a, b) => Number(core.has(b.ticker)) - Number(core.has(a.ticker)) || a.ticker.localeCompare(b.ticker));
  if (!rows.length) return null;
  return <section className="tdy-filings" aria-label="What the filings say">
    <header className="tdy-section-head"><h2>What the filings say</h2><small className="tdy-faint">AI notes, checked against each filing; not counted in any reading</small></header>
    <ul>{rows.map((h) => {
      const ai = h.aiNotes!, n = ai.notes[0];
      return <li key={h.ticker}>
        <div className="tdy-filing-meta"><Link href={`/company/${h.ticker}`}><b>{core.has(h.ticker) ? "★ " : ""}{h.ticker}</b></Link><small>{ai.form ?? "Filing"}{ai.filingDate ? ` · ${shortDay(ai.filingDate)}` : ""}</small></div>
        <Criteria block criteria={{ rule: `Checked AI filing review${ai.model ? ` (${ai.model})` : ""}: the quote is matched word for word against the company's ${ai.form ?? "filing"}. Not counted in any reading.`, now: n.quote ? `“${n.quote.slice(0, 320)}${n.quote.length > 320 ? "…" : ""}”` : null, asOf: ai.reviewDate }}>
          <p className="tdy-ai"><em>AI · from the filing</em> <span>{n.note}</span></p>
        </Criteria>
      </li>;
    })}</ul>
  </section>;
}

// ---- 3. Next 21 days ----------------------------------------------------------------------------------------------
type Event = { day: string; inDays: number; kind: "earnings" | "fed" | "reported" | "track"; title: string; href: string; holding?: TodayHolding };

function Timeline({ events, holdings, trackCheck, today }: { events: WatchlistEvents | null; holdings: TodayHolding[]; trackCheck: string | null; today: string }) {
  const items = useMemo(() => {
    const out: Event[] = [];
    const byTicker = new Map(holdings.map((h) => [h.ticker, h]));
    for (const e of events?.earnings ?? []) {
      const n = daysBetween(today, e.date);
      if (n == null || !e.date) continue;
      if (n >= 0 && n <= 21) out.push({ day: e.date, inDays: n, kind: "earnings", title: `${e.ticker} earnings`, href: `/company/${e.ticker}`, holding: byTicker.get(e.ticker) });
      else if (n < 0 && n >= -7) out.push({ day: e.date, inDays: n, kind: "reported", title: `${e.ticker} reported`, href: `/company/${e.ticker}` });
    }
    const fed = events?.fomc?.date, nf = daysBetween(today, fed);
    if (fed && nf != null && nf >= 0 && nf <= 21) out.push({ day: fed, inDays: nf, kind: "fed", title: "Fed rate decision", href: "/macro" });
    const nt = daysBetween(today, trackCheck);
    if (trackCheck && nt != null && nt >= 0 && nt <= 30) out.push({ day: trackCheck, inDays: nt, kind: "track", title: "First 1-month check of the valuation reading", href: "/track-record" });
    return out.sort((a, b) => a.inDays - b.inDays);
  }, [events, holdings, trackCheck, today]);
  return <Card title="Next three weeks" className="tdy-timeline-card" aside={<small>Earnings, the Fed and our own track-record checks</small>}>
    {events == null ? <p className="tdy-empty">Checking the calendar…</p> : !items.length ? <p className="tdy-empty">No earnings or Fed decision in the next three weeks.</p> : <ol className="tdy-timeline">
      {items.map((e) => <li key={`${e.kind}-${e.title}`} className={`kind-${e.kind}`} style={{ ["--pos" as string]: `${Math.max(0, Math.min(1, (e.inDays + 7) / 30))}` }}>
        <span className="tdy-tl-date">{shortDay(e.day)}<small>{e.inDays === 0 ? "today" : e.inDays > 0 ? `in ${e.inDays}d` : `${-e.inDays}d ago`}</small></span>
        <div>
          <Link href={e.href}>{e.title}</Link>
          {e.holding?.watch[0] ? <p>Watch: {e.holding.watch[0]}</p> : null}
        </div>
      </li>)}
    </ol>}
  </Card>;
}

// ---- 4. Holdings at a glance ----------------------------------------------------------------------------------
function HoldingsGrid({ holdings, core }: { holdings: TodayHolding[]; core: Set<string> }) {
  const rows = VALUE_ROWS.filter((r) => holdings.some((h) => valueRow(h.valuation) === r.key));
  return <Card title="Your holdings at a glance" className="tdy-glance" aside={<Link href="/companies">Full watchlist →</Link>}>
    <div className="tdy-grid3" role="table" aria-label="Holdings by business direction and what the price assumes">
      <div role="row" className="tdy-grid3-head"><span role="columnheader" />{BUSINESS_COLUMNS.map((c) => <span role="columnheader" key={c.key}>{c.label}</span>)}</div>
      {rows.map((r) => <div role="row" key={r.key} className="tdy-grid3-row">
        <span role="rowheader">{r.label}</span>
        {BUSINESS_COLUMNS.map((c) => <div role="cell" key={c.key} className="tdy-grid3-cell">
          {holdings.filter((h) => valueRow(h.valuation) === r.key && businessColumn(h.business) === c.key).map((h) => {
            const meta = AGREEMENT_LABEL[h.agreement ?? ""] ?? AGREEMENT_LABEL.UNCLEAR;
            return <Link key={h.ticker} href={`/company/${h.ticker}`} className={`tdy-dot tone-${meta.tone}${core.has(h.ticker) ? " core" : ""}`} title={`${h.ticker}: ${meta.label}. ${[h.short?.business, h.short?.price, h.short?.value].filter(Boolean).join(" · ")}`}>{h.ticker}</Link>;
          })}
        </div>)}
      </div>)}
    </div>
    <p className="tdy-legend">
      {(["opposed", "leans", "outside", "aligned", "unclear"] as const).map((tone) => <span key={tone}><i className={`tone-${tone}`} />{{ opposed: "Disagree", leans: "Leans against", outside: "Moved with outside forces", aligned: "Agree / leans with", unclear: "No clear reading" }[tone]}</span>)}
      <span><b>★</b> bold = core holding</span>
    </p>
  </Card>;
}

function SharedExposure({ alerts, holdings, loading }: { alerts: Alert[]; holdings: TodayHolding[]; loading: boolean }) {
  const macro = alerts.filter((a) => a.holdings?.length).slice(0, 4);
  const strained = holdings.filter((h) => h.strain);
  return <Card title="What your holdings share" className="tdy-shared" aside={<small>Past 3 months; conditions, not forecasts</small>}>
    {loading ? <p className="tdy-empty">Reading your holdings…</p> : <ul>
      {macro.map((a) => <li key={a.id}>
        <Criteria block criteria={a.criteria}><div className="tdy-shared-head"><Link href={a.href}>{a.title}</Link><span>{(a.holdings?.length ?? 0) + (a.more ?? 0)} holdings</span></div></Criteria>
        <div className="tdy-shared-bars">{a.holdings!.map((x) => <Link key={x.ticker} href={`/company/${x.ticker}`} style={{ ["--w" as string]: `${Math.min(100, Math.abs(x.value) * 500)}%` }} className={x.value < 0 ? "down" : "up"}><span>{x.ticker}</span><i /><b>{signed(x.value, 1)}</b></Link>)}</div>
      </li>)}
      {!macro.length ? <li className="tdy-empty">No macro condition moved your holdings by a point or more.</li> : null}
      <li className="tdy-shared-strain">
        <div className="tdy-shared-head"><span>Operating strain in the filings</span><span>{strained.length} of {holdings.length}</span></div>
        <p>{strained.length ? strained.map((h) => `${h.ticker} (${h.strain!.label.toLowerCase()})`).join(" · ") : "None: inventory, receivables and spending move with sales."}</p>
      </li>
    </ul>}
  </Card>;
}

// "Since your last look": the market date seen on the previous visit. Storage may be blocked; fall back to 7 days.
const SEEN_KEY = "chainstox.today.seen";
function readLastSeen(asOf: string, todayIso: string): string {
  const week = new Date(`${todayIso}T12:00:00Z`);
  week.setUTCDate(week.getUTCDate() - 7);
  const fallback = week.toISOString().slice(0, 10);
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    const stored = raw ? (JSON.parse(raw) as { seen?: string | null; prev?: string | null }) : {};
    let { seen = null, prev = null } = stored;
    if (seen !== asOf) { prev = seen ?? prev; seen = asOf; window.localStorage.setItem(SEEN_KEY, JSON.stringify({ seen, prev })); }
    return prev ?? fallback;
  } catch { return fallback; }
}

export function TodayView({ system, status }: { system: ResearchSystem; status?: ReactNode }) {
  const [drivers, setDrivers] = useState<DriverRow[] | null>(null);
  const [summary, setSummary] = useState<SummaryRow[] | null>(null);
  const [events, setEvents] = useState<WatchlistEvents | null>(null);
  const [today, setToday] = useState<TodayPayload | null>(null);
  const [core, setCore] = useState<Set<string>>(new Set());
  const [lastSeen, setLastSeen] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // P20 item 6: when today's background refresh finishes, read its precomputed results again.
  const router = useRouter();
  // When it finishes, re-read the client data and the server's market snapshot (new market date and band).
  const refresh = useDailyRefresh(useCallback(() => { resetWatchlistLoaders(); resetTodayHoldings(); setReloadKey((key) => key + 1); router.refresh(); }, [router]));
  const refreshNote = refreshLine(refresh);

  const environment = system.environment;
  const now = useMemo(() => new Date(), []);
  const todayIso = now.toLocaleDateString("en-CA");
  const asOf = environment?.as_of ?? todayIso;

  useEffect(() => {
    let active = true;
    loadWatchlistEvents().then((value) => { if (active) setEvents(value); });
    loadWatchlistDrivers().then((rows) => { if (active) setDrivers(rows); });
    loadWatchlistSummary().then((rows) => { if (active) setSummary(rows); });
    loadTodayHoldings().then((value) => { if (active) { setCore(coreHoldings()); setLastSeen(readLastSeen(asOf, todayIso)); setToday(value); } });
    return () => { active = false; };
  }, [reloadKey, asOf, todayIso]);

  const age = dataAge(environment?.as_of, todayIso);
  const alerts = useMemo(() => buildAlerts({ environment, drivers: drivers ?? [], summary: summary ?? [] }), [environment, drivers, summary]);
  const read = marketRead(alerts, environment);
  const holdings = useMemo(() => today?.holdings ?? [], [today]);
  const feed = useMemo(() => (today && lastSeen ? (buildFeed(holdings, { today: todayIso, lastSeen }) as { items: FeedItem[]; quietLine: string | null }) : null), [today, holdings, todayIso, lastSeen]);
  const movers = useMemo(() => new Set((feed?.items ?? []).filter((i) => i.kind === "move" && i.ticker).map((i) => i.ticker as string)), [feed]);
  const loading = drivers == null || summary == null;
  const disagree = useMemo(() => holdings.filter((h) => h.agreement === "OPPOSED" || h.agreement === "LEANS_OPPOSED"), [holdings]);

  return <div className="tdy">
    <header className="tdy-top">
      <div>
        <h1 className="display-h">Today</h1>
        <p suppressHydrationWarning>{now.toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long" })}</p>
      </div>
      <div className="tdy-top-right">{status}</div>
    </header>

    {refreshNote && refreshNote.tone !== "done" ? <div className={`data-refresh tone-${refreshNote.tone}`} role="status"><i aria-hidden="true" />{refreshNote.text}</div> : null}
    {age.stale ? <div className="tdy-stale" role="status" suppressHydrationWarning>
      <i aria-hidden="true" />Market data is from {environment?.as_of ?? "an unknown date"}{age.days != null ? `, ${age.days} business days ago` : ""}{holdings[0]?.last5d?.to ? `; company price moves run to ${shortDay(holdings[0].last5d.to)}` : ""}.
    </div> : null}

    <HoldingsStrip holdings={holdings} movers={movers} core={core} read={read} loading={loading || !today} />
    {feed ? <Feed items={feed.items} quietLine={feed.quietLine} /> : <section className="tdy-feed-wrap"><header className="tdy-section-head"><h2>This week</h2></header><p className="tdy-empty">Reading your holdings…</p></section>}
    <Filings holdings={holdings} core={core} />
    <Timeline events={events} holdings={holdings} trackCheck={today?.trackCheck ?? null} today={todayIso} />
    <details className="tdy-three-month">
      <summary>Three-month view <small>Where your holdings stand over the past 3 months; it barely changes day to day</small></summary>
      <p className="tdy-band-line">{loading ? "Reading your holdings…" : read.headline}</p>
      <p className="tdy-muted">{disagree.length ? "Price and business disagree, or lean that way, for: " : "No holding where price and business disagree."}{disagree.map((h, i) => <span key={h.ticker}>{i ? ", " : ""}<Link href={`/company/${h.ticker}`}>{h.ticker}</Link> ({(AGREEMENT_LABEL[h.agreement ?? ""] ?? AGREEMENT_LABEL.UNCLEAR).label.toLowerCase()})</span>)}{disagree.length ? "." : ""}</p>
      <div className="tdy-grid tdy-grid-glance">
        <HoldingsGrid holdings={holdings} core={core} />
        <SharedExposure alerts={alerts} holdings={holdings} loading={loading || !today} />
      </div>
    </details>
    <p className="tdy-muted tdy-foot">Readings come from fixed, versioned rules on filings, analysts&apos; estimates and prices; AI notes are checked against the filing and not counted. A description of the data, not a forecast or a recommendation.</p>
  </div>;
}
