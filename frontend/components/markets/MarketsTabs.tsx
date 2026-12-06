"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["Sector rotation", "/markets"],
  ["Market story", "/macro"],
  ["World & central banks", "/macro/world"],
  ["Inflation", "/macro/inflation"],
  ["Market conditions", "/macro/conditions"]
] as const;

/** The one tab row for every market and macro page. A sector page counts as Sector rotation. */
export function MarketsTabs() {
  const pathname = usePathname() ?? "";
  const isActive = (href: string) => href === "/markets" ? pathname === "/markets" || pathname.startsWith("/markets/") : pathname === href;
  return (
    <nav className="tab-row" aria-label="Markets views">
      {TABS.map(([label, href]) => <Link key={href} className={isActive(href) ? "tab active" : "tab"} href={href} aria-current={isActive(href) ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}
