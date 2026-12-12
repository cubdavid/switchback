import Link from "next/link";
import { Suspense } from "react";
import { currentInstructor } from "@/auth";
import { Logo } from "@/components/logo";
import { Button, buttonVariants } from "@/components/ui/button";
import { signOutAction } from "@/app/signin/actions";

const bar =
  "sticky top-0 z-40 border-b border-border/70 bg-bar backdrop-blur-xl backdrop-saturate-150 supports-[not(backdrop-filter:blur(0))]:bg-card";
const inner =
  "mx-auto flex min-h-14 w-full max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 sm:px-6";

/** The bar on public and learner pages. `children` are links for the right side. */
export function SiteHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className={bar}>
      <div className={inner}>
        <div className="flex items-center gap-3">
          <Link href="/" aria-label="Switchback home" className="rounded-sm">
            <Logo />
          </Link>
          <Suspense fallback={null}>
            <InstructorWayHome />
          </Suspense>
        </div>
        {children && (
          <nav aria-label="Account" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {children}
          </nav>
        )}
      </div>
    </header>
  );
}

const homeIcon = (
  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className="size-3.5">
    <path
      d="M2.5 7.2 8 2.5l5.5 4.7V13a.5.5 0 0 1-.5.5H9.75V10h-3.5v3.5H3a.5.5 0 0 1-.5-.5V7.2Z"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * On learner and public pages a signed-in instructor (a preview, a copy link) gets the same
 * Dashboard button. Learners never see it. Inside an LMS frame the session cookie is not sent,
 * so it stays hidden there too.
 */
async function InstructorWayHome() {
  if (!(await currentInstructor())) return null;
  return (
    <Link
      href="/dashboard"
      data-testid="dashboard-button"
      className={buttonVariants({ variant: "default", size: "sm" })}
    >
      {homeIcon}
      Dashboard
    </Link>
  );
}

export type InstructorPlace = "dashboard" | "canvas" | "lti" | "data" | "other";

const PLACES: { place: InstructorPlace; href: string; label: string }[] = [
  { place: "canvas", href: "/dashboard/canvas", label: "Canvas connection" },
  { place: "lti", href: "/dashboard/lti", label: "LTI connection" },
  { place: "data", href: "/dashboard/data", label: "Data and backup" },
];

/**
 * The bar on every instructor page. The Dashboard button is always here, in the same place, so
 * there is one way home from anywhere. The yellow mark shows the current place.
 */
export function InstructorHeader({ place = "other" }: { place?: InstructorPlace }) {
  return (
    <header className={bar}>
      <div className={inner}>
        <div className="flex items-center gap-3">
          <Logo />
          <Link
            href="/dashboard"
            data-testid="dashboard-button"
            aria-current={place === "dashboard" ? "page" : undefined}
            className={buttonVariants({
              variant: place === "dashboard" ? "secondary" : "default",
              size: "sm",
            })}
          >
            {homeIcon}
            Dashboard
          </Link>
        </div>
        <nav aria-label="Instructor" className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
          {PLACES.map((item) => (
            <Link
              key={item.place}
              href={item.href}
              aria-current={place === item.place ? "page" : undefined}
              className="relative rounded-md px-2.5 py-1.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-2.5 aria-[current=page]:after:-bottom-0.5 aria-[current=page]:after:h-0.5 aria-[current=page]:after:rounded-full aria-[current=page]:after:bg-accent"
            >
              {item.label}
            </Link>
          ))}
          <form action={signOutAction} className="ml-1">
            <Button type="submit" variant="outline" size="sm">
              Sign out
            </Button>
          </form>
        </nav>
      </div>
    </header>
  );
}
