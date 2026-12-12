import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { emailEnabled, googleEnabled } from "@/auth";
import { signInWithEmail, signInWithGoogle } from "./actions";

export const metadata: Metadata = { title: "Instructor sign in" };

const ERRORS: Record<string, string> = {
  InvalidEmail: "Enter a valid email address.",
  AccessDenied: "This account is not on the instructor list for this site.",
  TooMany: "Too many sign-in requests. Wait 15 minutes and try again.",
  OAuthAccountNotLinked: "This email is linked to a different sign-in method. Use the email link.",
  Verification: "This sign-in link has expired or was already used. Request a new one.",
};

/** The email form. Reads the error from the URL, so the form streams in behind Suspense. */
async function EmailForm({ searchParams }: { searchParams?: Promise<{ error?: string }> }) {
  const error = searchParams ? (await searchParams).error : undefined;
  return (
    <form action={signInWithEmail} className="flex flex-col gap-3">
      {error && (
        <p
          id="signin-error"
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium text-foreground"
        >
          {ERRORS[error] ?? "Sign in did not work. Try again."}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          autoFocus={Boolean(error)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "signin-error" : undefined}
        />
      </div>
      <Button type="submit">Email me a sign-in link</Button>
    </form>
  );
}

/** The error alone, for a site with no email form. */
async function ErrorNote({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const error = (await searchParams).error;
  if (!error) return null;
  return (
    <p role="alert" className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium">
      {ERRORS[error] ?? "Sign in did not work. Try again."}
    </p>
  );
}

export default function SignInPage({ searchParams }: PageProps<"/signin">) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1 className="text-xl">Instructor sign in</h1>
            </CardTitle>
            <CardDescription>
              {emailEnabled
                ? "We email you a one-time sign-in link. No password needed."
                : googleEnabled
                  ? "Sign in with the Google account on the instructor list."
                  : "Sign-in is not set up on this site yet. See DEPLOY.md."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {emailEnabled ? (
              <Suspense fallback={<EmailForm />}>
                <EmailForm searchParams={searchParams} />
              </Suspense>
            ) : (
              <Suspense fallback={null}>
                <ErrorNote searchParams={searchParams} />
              </Suspense>
            )}
            {googleEnabled && (
              <form action={signInWithGoogle}>
                <Button type="submit" variant="outline" className="w-full">
                  Continue with Google
                </Button>
              </form>
            )}
            <p className="text-sm text-muted-foreground">
              Students do not sign in here. Open your lesson from Canvas or from the link your instructor
              shared.
            </p>
            <p className="text-sm">
              <Link href="/privacy" className="font-medium underline underline-offset-4">
                Privacy
              </Link>
            </p>
          </CardContent>
        </Card>
      </main>
    </>
  );
}
