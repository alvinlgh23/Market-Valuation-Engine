# One look with alvin-lim.com — phases 1–2 (owner-approved 2026-12-06)

The owner's site (alvin-lim.com, source in `../Alvin-Lim-Site`, `.site` block in `app/globals.css`) feels premium
because it has very few rules. CHAINSTOX feels noisy because it has many: measured on main 107a023,
`frontend/app/globals.css` holds 242 distinct colour values, 30 font sizes, 12 border radii, 99 uppercase labels,
three font families, `--font-mono` defined three times and `--mi-*` redefined mid-file.

Goal: **one design system, two densities.** The site is the airy showroom; CHAINSTOX is the dense workbench —
same colours, type, lines and buttons. No layout or navigation changes in these phases (that is phase 3, later).
No data, wording-of-facts, or engine changes.

## The reference system (from alvin-lim.com)

| token            | value                                  | use |
|------------------|----------------------------------------|-----|
| `--bg`           | `#08090A`                              | page |
| `--surface`      | `rgba(255,255,255,0.025)`              | cards |
| `--surface-2`    | `rgba(255,255,255,0.05)`               | hover, raised, inputs |
| `--line`         | `rgba(255,255,255,0.08)`               | every border and rule |
| `--line-strong`  | `rgba(255,255,255,0.16)`               | focused / selected borders only |
| `--fg`           | `#F7F8F8`                              | primary text |
| `--fg-2`         | `rgba(247,248,248,0.68)`               | secondary text |
| `--fg-3`         | `rgba(247,248,248,0.45)`               | tertiary text, dates, sources |
| `--up`           | `#6FBF8E` (desaturated green)          | **numbers only**: gains |
| `--down`         | `#E07A6F` (desaturated red)            | **numbers only**: losses |
| `--warn`         | `#D9A55B`                              | **warnings only**: stale, failed, missing |

That is the whole palette. No gold accent, no blue, no orange chips, no coloured AI text, no coloured headings.
Selected/active states use `--fg` on `--surface-2` (as the site's white pill buttons do), never a colour.

Type: **Inter Tight** (via `next/font/google`, like the site) for everything, replacing Geist and Geist Mono.
Numbers use `font-variant-numeric: tabular-nums` instead of a mono font. A mono font remains only for raw
identifiers on the Evidence / Full report views (evidence ids, accession numbers), nowhere else.
Scale, six sizes only: 12, 13, 15, 18, 24, 40 px (`--fs-1` … `--fs-6`); big headings use
`letter-spacing: -0.03em` and weight 500, like the site's. Body line-height 1.5.

Radii, three only: `--r-sm 8px` (inputs, small controls), `--r-md 14px` (cards, panels), `--r-pill 999px`
(buttons, the few remaining chips). Buttons: primary = site's white pill (`--fg` background, `--bg` text);
secondary = `--line` border pill, `--fg` text.

Labels: no uppercase + letter-spaced mono labels. Section/category labels become `--fs-1`, `--fg-3`, normal case,
normal tracking.

## Phase 1 — tokens and type (global)

1. One token block at the top of `globals.css` with the table above. Delete the duplicate `--font-mono`
   definitions and the mid-file `--mi-*` / `--research-*` redefinitions; keep `--research-*` and `--mi-*` only as
   aliases pointing at the new tokens (so nothing breaks), each alias on one line.
2. Replace every hard-coded colour in `globals.css` and in component inline styles with the nearest token.
   Mapping rule: any green → `--up`, any red → `--down`, any amber/gold/orange used as a warning → `--warn`, any
   gold/orange/blue used as decoration or accent → `--fg` or `--fg-2`, any background shade → `--bg` /
   `--surface` / `--surface-2`, any border → `--line` / `--line-strong`, any grey text → `--fg-2` / `--fg-3`.
   Chart series colours (lines/bars in charts) may keep up to two neutral greys plus `--up`/`--down`.
3. Font: swap Geist/Geist Mono for Inter Tight in `app/layout.tsx`; `--font-mono` only where allowed above.
4. Collapse font sizes to the six; radii to the three; remove `text-transform: uppercase` + wide letter-spacing
   from labels (keep normal case).
5. After the sweep, the counts must be: distinct colour literals in `globals.css` ≤ 20 (the token block + chart
   greys), font sizes ≤ 6 plus `inherit`, radii ≤ 3. Add `scripts/style-audit.mjs` that prints these counts and
   fails above the limits; add `npm run test:style-audit`.

## Phase 2 — remove repeated chrome

Today (`components/today/TodayView.tsx`):
- "NEW" badge on every row → no badge; instead one thin divider line labelled "Since your last look" above the
  first unseen row (the feed already knows what is new).
- Category kicker (`MARKET`, `ESTIMATES`, `MOVE`) → small `--fg-3` normal-case word before the date, not a
  separate uppercase label.
- "Why this line?" link and "Which holdings +" on every row → shown only on row hover/focus (always visible on
  touch devices via `@media (hover: none)`), same text.
- The holdings chip strip (13 bordered pills with day moves) → one plain line of text:
  `S&P −0.2 · CAT −0.4 · COST +1.2 · …`, tickers in `--fg-2`, numbers in `--up`/`--down`, no borders; `—` days shown
  as nothing (skip that ticker's number).

Data status (`components/research/DataStatus.tsx`, `lib/research-server.ts` meta):
- Visible: one line only, e.g. "Data to 4 Dec" + the Refresh button as a secondary pill.
- Source (`MEMORY_CACHE`…), snapshot hash, generation time, module freshness list → inside a `<details>`
  "Data details" closed by default. Nothing is removed, only folded.

Watchlist (`components/company/WatchlistTable.tsx`):
- Market-reading chips ("Sector-driven", "Macro-driven"…) → plain `--fg-3` text, no border, no blue.
- "AI · from the filing" line → `--fg-3` text with the existing "AI" label kept (rule: AI text is labelled), no colour.
- Star buttons stay, in `--fg-3`.

Company page (`components/company/CompanyResearchPage.tsx` and the judgment card):
- "Checks: Partial" and "Data as of" in the header → move into the same "Data details" fold.
- "Price and business disagree" orange chip → `--warn` text, no filled chip.
- The two big figures (`−40%` `+106%`) need a gap between them (they currently touch).
- Section numbers (`01`, `02`…) stay, in `--fg-3`.

Everywhere: bordered pills/chips are only allowed for (a) buttons and (b) a state that needs attention (`--warn`).
Everything else is text.

## Not in scope

Navigation, page structure, the company workspace sidebar, mobile layout, any engine/data change, any change to
the facts' sentences. The landing site is not edited.

## Checklist

- [ ] Phase 1: token block, aliases, colour sweep, Inter Tight, six sizes, three radii, labels normal case.
- [ ] `scripts/style-audit.mjs` + `npm run test:style-audit` passing with the limits above; report before/after counts.
- [ ] Phase 2: Today, Data status, Watchlist, Company items above.
- [ ] All existing frontend tests (`npm run` scripts that start with `test:`) and `npm run build -- --webpack` green;
      `tsc --noEmit` clean.
- [ ] One commit per step so the owner can roll back any single one.
