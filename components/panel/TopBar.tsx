"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import "./panel.css";

const ROLES = [
  { href: "/babcia", label: "Babcia" },
  { href: "/opiekun", label: "Opiekunka" },
  { href: "/symulator", label: "Symulator" },
  { href: "/bank", label: "Bank" },
];

export function TopBar() {
  const path = usePathname();
  return (
    <header className="topbar">
      <Link href="/" className="topbar__brand">
        <img src="/wnusio.png" alt="" width={36} height={36} decoding="async" />
        Wnusio
      </Link>
      <nav className="topbar__roles" aria-label="Widoki">
        {ROLES.map((r) => (
          <Link key={r.href} href={r.href} className="topbar__role" aria-current={path === r.href ? "page" : undefined}>
            {r.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function PanelPage({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div data-theme="lekki" className="panel">
      <TopBar />
      <main className={`panel__main${wide ? " panel__main--wide" : ""}`}>{children}</main>
    </div>
  );
}
