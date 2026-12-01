# Install CHAINSTOX on the phone home screen (PWA), owner-approved 2026-12-01

## Why

The owner reads CHAINSTOX on the phone. A native app is not worth it for daily data and one main user. An installable
web app gives the owner a home-screen icon and a full-screen window, and does not need App Store review.
iOS 16.4+ also allows web push for sites installed this way (later work).

## Checklist

- [ ] `frontend/app/manifest.ts`, using the Next.js metadata route. It holds:
  - name "CHAINSTOX" and short_name "CHAINSTOX";
  - description from `layout.tsx`, start_url "/", scope "/", display "standalone";
  - background_color and theme_color taken from the site's dark background token in `globals.css`
    (`--research-bg`; find its value);
  - icons at 192 and 512 px, plus a 512 px "maskable" icon with safe padding.
- [ ] PNG icons made from the existing `frontend/app/icon.svg`. Generate them once with `sharp` (in node_modules) from a small
      script in `frontend/scripts/make-app-icons.mjs` and commit the PNGs. Files:
  - `frontend/public/icons/icon-192.png`, `icon-512.png` and `icon-maskable-512.png`;
  - `frontend/app/apple-icon.png` at 180 px. It must be opaque, with no transparency, because iOS shows transparency as black.
- [ ] `layout.tsx`:
  - `metadata.appleWebApp = { capable: true, title: "CHAINSTOX", statusBarStyle: "black-translucent" }`;
  - an `export const viewport` with `themeColor`, `width: "device-width"`, `initialScale: 1` and `viewportFit: "cover"`.
- [ ] Safe areas. With black-translucent and viewport-fit cover, content runs under the iPhone notch and home bar. Add
      `env(safe-area-inset-*)` padding where the app shell and the mobile nav sit (look in `globals.css` and
      `components/research/ResearchShell.tsx`), so nothing hides under the notch or the home indicator.
- [ ] No service worker and no offline mode in this change. Nothing should break when one is added later.
- [ ] Check at 375 px width: Today (`/`), Watchlist (`/companies`), one company page (`/company/NVDA`) and Market context (`/markets`).
  - Look in the CSS for fixed widths or tables that force sideways page scroll. Fix with CSS only: wrap wide tables in
    a horizontal scroller, use `min-width: 0` on grid children, and so on.
  - Do NOT restyle `frontend/components/today/*` or the `tdy-` CSS rules: another branch is rebuilding Today.
  - List what you fixed and anything you could only find by reading code.

## Checks before done
- [ ] In `frontend/`: `npm run typecheck`, `npm run lint` and `npm run build` pass. The build output includes `/manifest.webmanifest` and `/apple-icon.png`.
- [ ] Commit on branch `feat/pwa-install`. Do not push, deploy or touch `main`.

## How the owner installs it (put this in the PR text)
iPhone, in Safari: open chainstox.alvin-lim.com, tap Share, then Add to Home Screen.
Android, in Chrome: open the ⋮ menu, then Install app.
