"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function TopNav() {
  const pathname = usePathname();
  const isLibrary = pathname === "/" || pathname.startsWith("/dishes");
  const isToday = pathname.startsWith("/today");

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand" id="nav-brand-home">
          <span className="brand-mark">ForkLab</span>
          <span className="brand-tag">git · kitchen</span>
        </Link>

        <nav className="nav-links" aria-label="Main navigation">
          <Link
            href="/"
            id="nav-kitchen-library"
            className={`nav-link ${isLibrary ? "active" : ""}`}
          >
            Kitchen Library
          </Link>
          <Link
            href="/today"
            id="nav-today-macros"
            className={`nav-link ${isToday ? "active" : ""}`}
          >
            Today&apos;s Macros
          </Link>
        </nav>
      </div>
    </header>
  );
}
