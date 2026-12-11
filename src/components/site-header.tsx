import Link from "next/link";
import { Logo } from "@/components/logo";

export function SiteHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex min-h-14 w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <Link href="/" aria-label="Switchback home" className="rounded-sm">
          <Logo />
        </Link>
        {children && (
          <nav aria-label="Account" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {children}
          </nav>
        )}
      </div>
    </header>
  );
}
