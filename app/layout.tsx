import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Faham: check understanding, not English",
  description: "An AI viva that asks students about their own submitted work, in whatever language they think in, and gives lecturers evidence rather than a verdict.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="wrap">
          <header className="top">
            <Link href="/" className="brand">Faham<small>understand, in Malay</small></Link>
            <nav className="small"><Link href="/demo">Sample report</Link></nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
