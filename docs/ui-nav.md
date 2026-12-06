# One look with alvin-lim.com — phase 3: navigation (owner-approved 2026-12-06)

Phases 1–2 (`docs/ui-unify.md`, PR #38/#39) unified colours, type and chrome. What still makes CHAINSTOX feel busy
is **navigation stacked three deep**. On a company page today:

1. a 56px icon rail on the left (unlabelled icons + the logo + a status dot),
2. a ~200px "Company workspace" sidebar (`NVDA / COMPANY` kicker, Thesis check, Economics, Market view…),
3. the page's own tab row (Thesis check, Economic map, Market view, Financials, Evidence, Valuation & sandbox →),
4. plus a "Chainstox | Market Intelligence System" brand bar above the content, repeating the rail's logo.

(2) and (3) list the same views. The content gets ~60% of the width. alvin-lim.com has one thin top bar and nothing
else; CHAINSTOX should do the same.

Goal: **one top bar, one tab row, full-width content.** No data, engine, fact-wording or URL changes. Every current
route and `?view=` / `?region=` / `#hash` link keeps working.

## The top bar (replaces the rail and the brand bar)

Modelled on the site's `SiteNav` (`../Alvin-Lim-Site/components/site/SiteNav.tsx`), rebuilt with our CSS (no
Tailwind, no framer-motion):

- `position: sticky; top: 0`, height 56px, full width; inner row `max-width: 1320px`, centred, padding `0 32px`
  (`0 20px` under 768px).
- Background transparent with a transparent bottom border; once the page has scrolled more than 8px:
  `background: rgb(8 9 10 / 0.8)`, `backdrop-filter: blur(16px)`, bottom border `var(--line)`.
- Left: the existing logo mark (`ChainstoxBrand`, compact) + the word **Chainstox** (`--fs-3`, weight 600,
  `letter-spacing: -0.02em`), linking to `/`. The "Market Intelligence System" tagline is dropped from the bar
  (it stays in `<title>`).
- Centre/left after the logo: four text links — Today · Watchlist · Markets · Track record — `--fs-2`, pill
  padding `6px 14px`, colour `--fg-3`, hover `--fg`, active `--fg`. No icons, no background on active (as the site).
  Active mapping stays as `TOP_LEVEL` in `ResearchShell.tsx` today (company/valuation → Watchlist, macro/labs → Markets).
- Right: a search button styled as a secondary pill: magnifier icon + "Search" + a `⌘K` hint in `--fg-3`
  (hint hidden under 768px). Same command palette as now; `⌘K`, `/` and `Esc` unchanged.
- Right, after search: the data-state dot (the `app-rail-state` element today), 8px, same colours/tooltip, moved here.
- Under 768px: the four links hide; a 36px round menu button (two-line icon turning into ×, like the site) opens a
  full-screen menu below the bar: Today, Watchlist, Markets, Track record as `--fs-5` rows with a `--line` divider
  and a `→` in `--fg-3`, each closing the menu on click; `Esc` closes; page scroll is locked while open.

Remove: `.app-rail`, `RailIcon`, the `app-brandbar` link and their CSS. Delete CSS that becomes dead; do not leave
it behind.

## The context sidebar goes; each area gets one tab row

Remove the `context-research-nav` aside (and `has-context-nav` layout) entirely. Content column becomes
`max-width: 1320px`, centred, same side padding as the bar, top padding 32px.

- **Company** (`CompanyResearchPage.tsx`): the existing `company-mode-tabs` row is the only sub-navigation. Restyle
  it as the shared tab row below. Valuation & sandbox → and Full report stay on the right as secondary pills.
- **Valuation** (`ValuationResearchPage.tsx`): the existing `valuation-view-nav` is the only sub-navigation; restyle
  as the shared tab row. Keep a `← NVDA company page` back link above the title (the sidebar had it), styled like
  the company page's `← Watchlist`.
- **Markets** (`/markets`, `/macro`, `/macro/world`, `/macro/inflation`, `/macro/conditions`, and
  `/markets/sector/*`): add one shared component `MarketsTabs` rendered at the top of each of these pages, with the
  five items the sidebar has today, same hrefs, same order: Sector rotation `/markets` · Market story `/macro` ·
  World & central banks `/macro/world` · Inflation `/macro/inflation` · Market conditions `/macro/conditions`.
  Active = current pathname (a sector page counts as Sector rotation). Remove in-page "← Market story" back links
  that only existed because there was no tab row.
- Labs pages: no tab row (they are internal); they just lose the sidebar.

**Shared tab row style** (one class, e.g. `.tab-row`, used by all three): a horizontal list with
`border-bottom: 1px solid var(--line)`; each item is text, `--fs-2`, `--fg-3`, padding `10px 0`, gap 24px between
items, hover `--fg`; the active item is `--fg` with a 1px `--fg` underline sitting on the row's border
(`box-shadow: inset 0 -1px 0 var(--fg)` or a pseudo-element). No pills, no boxes for tabs. Overflows horizontally
with `overflow-x: auto` and no visible scrollbar on narrow screens. The Evidence count stays as a `--fg-3` number.

## Not in scope

Page content, cards, charts, the command palette's contents, any engine/data/API change, the landing site.

## Checklist

- [ ] Top bar component (sticky, scroll blur, logo + 4 links + search pill + state dot), rail and brand bar removed.
- [ ] Mobile menu under 768px (menu button, full-screen list, Esc, scroll lock).
- [ ] Context sidebar removed; content column 1320px centred.
- [ ] Shared `.tab-row`; company and valuation tab rows restyled; valuation back link kept.
- [ ] `MarketsTabs` on all market/macro pages; redundant back links removed.
- [ ] Dead CSS removed; `npm run test:style-audit` still passes (no new colours/sizes/radii).
- [ ] All `test:*` scripts, `tsc --noEmit` and `npm run build -- --webpack` green.
- [ ] Every link the sidebar had still reachable in ≤1 click from its page; ⌘K and `/` still open search.
- [ ] One commit per checklist item.
