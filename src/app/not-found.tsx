import Link from "next/link";
import { SiteHeader } from "@/components/site-header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main
        id="main"
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-3 px-4 py-12"
      >
        <h1 className="text-2xl font-semibold">Page not found</h1>
        <p className="text-muted-foreground">
          This link does not match a lesson. Check the link from your instructor or your Canvas course.
        </p>
        <Link href="/" className="font-medium text-primary underline underline-offset-4">
          Go to the home page
        </Link>
      </main>
    </>
  );
}
