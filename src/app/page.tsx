import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";

export default function HomePage() {
  return (
    <>
      <SiteHeader>
        <Link href="/signin" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Instructor sign in
        </Link>
      </SiteHeader>
      <main
        id="main"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-16"
      >
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Turn any video into a lesson your students{" "}
          <span className="underline decoration-accent decoration-4 underline-offset-8">work through</span>.
        </h1>
        <p className="max-w-prose text-lg text-muted-foreground">
          Place questions, polls and discussions at moments in a YouTube or Vimeo video. The video pauses,
          students respond and you see the results in your gradebook and in Canvas.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/l/demo" className={buttonVariants({ size: "lg" })}>
            Open the demo lesson
          </Link>
          <Link href="/signin" className={buttonVariants({ variant: "outline", size: "lg" })}>
            Instructor sign in
          </Link>
        </div>
        <p className="text-sm">
          <Link href="/privacy" className="font-medium underline underline-offset-4">
            Privacy
          </Link>
        </p>
      </main>
    </>
  );
}
