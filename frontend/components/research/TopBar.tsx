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
export function TopBar({ active, onSearch, stateClass, stateTitle }: {
  active: string;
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

  return (
    <header className={`topbar${scrolled ? " scrolled" : ""}`}>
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
        </div>
      </div>
    </header>
  );
}
