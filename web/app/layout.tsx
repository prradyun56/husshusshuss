import "./globals.css";
import Link from "next/link";
import type { ReactNode } from "react";

export const metadata = { title: "SaveGuard" };

const links = [
  ["/", "Dashboard"],
  ["/activity", "Activity"],
  ["/inbox", "Approval inbox"],
  ["/onboarding", "Limits & goals"],
  ["/backtest", "Backtest"],
  ["/attacks", "Attack console"],
];

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="border-b border-gray-200">
          <nav className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap gap-4 text-sm">
            <span className="font-semibold mr-4">SaveGuard</span>
            {links.map(([href, label]) => (
              <Link key={href} href={href} className="hover:underline">
                {label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="max-w-5xl mx-auto px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
