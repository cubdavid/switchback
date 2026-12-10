import Link from "next/link";
import { Logo } from "@/components/logo";

export function SiteHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4">
        <Link href="/" aria-label="Switchback home" className="rounded-sm">
          <Logo />
        </Link>
        {children && (
          <nav aria-label="Account" className="flex items-center gap-3 text-sm">
            {children}
          </nav>
        )}
      </div>
    </header>
  );
}
