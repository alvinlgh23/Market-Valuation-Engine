"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandMark } from "./ChainstoxBrand";

export const TOP_LINKS = [
  ["dashboard", "Today", "/"],
  ["companies", "Watchlist", "/companies"],
  ["markets", "Markets", "/markets"],
  ["track-record", "Track record", "/track-record"]
] as const;

/** The one top bar: logo, four links, search, data-state dot. Transparent at rest, frosted once the page scrolls. */
export function TopBar({ active, onSearch, stateClass, stateTitle, menuOpen, onMenuOpenChange }: {
  active: string;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onSearch: () => void;
  stateClass: string;
  stateTitle: string;
}) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  // Full-screen menu (under 768px) locks page scroll while open; Esc is handled by the shell's key listener.
  useEffect(() => {
    document.documentElement.style.overflow = menuOpen ? "hidden" : "";
    return () => { document.documentElement.style.overflow = ""; };
  }, [menuOpen]);

  return (
    <>
    <header className={`topbar${scrolled || menuOpen ? " scrolled" : ""}`}>
      <div className="topbar-inner">
        <Link className="topbar-brand" href="/" aria-label="Chainstox, home">
          <BrandMark size={24} />
          <span>Chainstox</span>
        </Link>
        <nav className="topbar-links" aria-label="Primary">
          {TOP_LINKS.map(([key, label, href]) => (
            <Link key={key} className={active === key ? "active" : ""} href={href} aria-current={active === key ? "page" : undefined}>{label}</Link>
          ))}
        </nav>
        <div className="topbar-actions">
          <button type="button" className="topbar-search" onClick={onSearch} aria-label="Search (⌘K)" title="Search (⌘K)">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg>
            <span>Search</span>
            <kbd>⌘K</kbd>
          </button>
          <div className={`topbar-state ${stateClass}`} title={stateTitle}><i /></div>
          <button type="button" className={`topbar-menu${menuOpen ? " open" : ""}`} onClick={() => onMenuOpenChange(!menuOpen)} aria-expanded={menuOpen} aria-controls="topbar-menu" aria-label={menuOpen ? "Close menu" : "Open menu"}><span /><span /></button>
        </div>
      </div>
    </header>
    {menuOpen ? (
      <nav id="topbar-menu" className="topbar-menu-panel" aria-label="Menu">
        {TOP_LINKS.map(([key, label, href]) => (
          <Link key={key} href={href} aria-current={active === key ? "page" : undefined} onClick={() => onMenuOpenChange(false)}>{label}<span aria-hidden="true">→</span></Link>
        ))}
      </nav>
    ) : null}
    </>
  );
}
