"use client";

import { thenFocusMain } from "@/lib/focus";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addLtiPlatform,
  removeLtiPlatform,
  setLtiPlatformActive,
  saveLmsEmail,
} from "@/app/dashboard/lti-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { LtiStatus } from "@/server/lti";

type Props = { status: LtiStatus; origin: string; signInEmail: string };

const ADVANCED = [
  ["issuer", "Issuer", "https://lms.example.edu"],
  ["authEndpoint", "Sign-in address (OIDC authorization)", "https://lms.example.edu/auth"],
  ["tokenEndpoint", "Access token address", "https://lms.example.edu/token"],
  ["jwksUri", "Public keys address (JWKS)", "https://lms.example.edu/jwks"],
] as const;

/** Install details for the admin, the list of registered LMS sites and the form to add one. */
export function LtiSetup({ status, origin, signInEmail }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The message shows beside the form that was used, so nobody has to scroll to find it.
  const [where, setWhere] = useState<"lms" | "email">("lms");
  const [kind, setKind] = useState<"canvas" | "other">("canvas");

  const addresses = [
    ["Settings file for Canvas (JSON URL)", `${origin}/api/lti/config.json`],
    ["Sign-in address (OIDC initiation)", `${origin}/api/lti/login`],
    ["Launch address (target link and redirect URI)", `${origin}/api/lti/launch`],
    ["Public keys address (JWK URL)", `${origin}/api/lti/jwks`],
  ] as const;

  const run = (
    section: "lms" | "email",
    work: () => Promise<{ ok: boolean; error?: string } | null>,
    done: string,
    after?: () => void,
  ) => {
    setWhere(section);
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await work().catch(() => null);
      if (!result) return setError("Something went wrong. Try again.");
      if (!result.ok) return setError(result.error ?? "Something went wrong. Try again.");
      after?.();
      setNotice(done);
      router.refresh();
    });
  };

  const feedback = (section: "lms" | "email") => (
    <>
      <p
        role="status"
        data-testid={`lti-notice-${section}`}
        className={
          notice && where === section
            ? "rounded-md border border-primary bg-card px-3 py-2 text-sm font-medium"
            : "sr-only"
        }
      >
        {where === section ? notice : null}
      </p>
      {error && where === section && (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      )}
    </>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <section aria-labelledby="lti-admin" className="flex flex-col gap-3">
        <h2 id="lti-admin" className="text-lg font-semibold">
          Step 1. Your Canvas admin installs Switchback
        </h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>In Canvas, the admin opens Admin, Developer Keys, then + Developer Key, + LTI Key.</li>
          <li>
            The admin sets Method to “Enter URL”, pastes the settings file address below and saves the key.
          </li>
          <li>The admin turns the key ON and copies the number under Details. This is the client ID.</li>
          <li>
            The admin opens Settings, Apps, View App Configurations, + App, chooses “By Client ID”, pastes the
            client ID and installs.
          </li>
          <li>The admin sends you the client ID.</li>
        </ol>
        <dl className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-sm">
          {addresses.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-0.5">
              <dt className="font-medium">{label}</dt>
              <dd className="font-mono text-[0.8rem] break-all select-all">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted-foreground">
          The full guide for your admin is in the file LTI-SETUP.md in the Switchback repository.
        </p>
      </section>

      <section aria-labelledby="lti-platforms" className="flex flex-col gap-3">
        <h2 id="lti-platforms" className="text-lg font-semibold">
          Step 2. Register the LMS here
        </h2>
        {status.platforms.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Registered LMS sites">
            {status.platforms.map((platform) => (
              <li
                key={platform.id}
                data-testid="lti-platform"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 text-sm"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    {platform.name}
                    {!platform.active && " (turned off)"}
                  </span>
                  <span className="text-muted-foreground">
                    {platform.issuer.replace(/^https?:\/\//, "")}, client ID {platform.clientId}
                  </span>
                  <span className="text-muted-foreground">
                    {platform.links} {platform.links === 1 ? "course link" : "course links"},{" "}
                    {platform.learners} {platform.learners === 1 ? "person" : "people"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    aria-label={`${platform.active ? "Turn off" : "Turn on"} ${platform.name}`}
                    onClick={() =>
                      run(
                        "lms",
                        () => setLtiPlatformActive(platform.id, !platform.active),
                        platform.active
                          ? `${platform.name} is turned off. Launches and score sync stop. Nothing is deleted.`
                          : `${platform.name} is turned on.`,
                      )
                    }
                  >
                    {platform.active ? "Turn off" : "Turn on"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    aria-label={`Remove ${platform.name}`}
                    onClick={() => {
                      if (!window.confirm(`Remove ${platform.name}? Launches from this LMS stop working.`))
                        return;
                      run(
                        "lms",
                        thenFocusMain(() => removeLtiPlatform(platform.id)),
                        `${platform.name} is removed.`,
                      );
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const input: Record<string, string> = { kind };
            for (const [key, value] of data) if (typeof value === "string") input[key] = value;
            run(
              "lms",
              () => addLtiPlatform(input),
              "The LMS is registered. Add a lesson from the assignment screen in your course.",
              () => form.reset(),
            );
          }}
        >
          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-sm font-medium">Which LMS?</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="kindChoice"
                checked={kind === "canvas"}
                onChange={() => setKind("canvas")}
              />
              Canvas hosted by Instructure (an address ending in instructure.com)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="kindChoice"
                checked={kind === "other"}
                onChange={() => setKind("other")}
              />
              Another LMS
            </label>
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="lti-name">LMS name</Label>
            <Input id="lti-name" name="name" required maxLength={120} placeholder="USU Canvas" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="lti-client">Client ID</Label>
            <Input
              id="lti-client"
              name="clientId"
              required
              maxLength={200}
              autoComplete="off"
              aria-describedby="lti-client-help"
            />
            <p id="lti-client-help" className="text-sm text-muted-foreground">
              The number your admin copied from the developer key.
            </p>
          </div>
          {kind === "other" &&
            ADVANCED.map(([name, label, placeholder]) => (
              <div key={name} className="flex flex-col gap-1.5">
                <Label htmlFor={`lti-${name}`}>{label}</Label>
                <Input
                  id={`lti-${name}`}
                  name={name}
                  required
                  maxLength={500}
                  autoComplete="off"
                  placeholder={placeholder}
                />
              </div>
            ))}
          <Button type="submit" className="self-start" disabled={pending}>
            Register LMS
          </Button>
        </form>
        {feedback("lms")}
      </section>

      <section aria-labelledby="lti-email" className="flex flex-col gap-3">
        <h2 id="lti-email" className="text-lg font-semibold">
          Step 3. Tell Switchback who you are in the LMS
        </h2>
        <p className="text-sm">
          When you add a lesson from your course, the LMS sends your email and Switchback lists your published
          work. You sign in to Switchback as <span className="font-medium">{signInEmail}</span>. Enter the
          email your LMS uses for you when the two differ.
        </p>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const email = String(new FormData(event.currentTarget).get("lmsEmail") ?? "");
            run(
              "email",
              () => saveLmsEmail(email),
              email.trim() ? "Your LMS email is saved." : "Your LMS email is cleared.",
            );
          }}
        >
          <div className="flex min-w-64 flex-1 flex-col gap-1.5">
            <Label htmlFor="lti-lms-email">Your email in the LMS (optional)</Label>
            <Input
              id="lti-lms-email"
              name="lmsEmail"
              type="email"
              maxLength={254}
              autoComplete="email"
              defaultValue={status.lmsEmail}
              placeholder="first.last@usu.edu"
            />
          </div>
          <Button type="submit" variant="outline" disabled={pending}>
            Save email
          </Button>
        </form>
        {feedback("email")}
      </section>

      <section aria-labelledby="lti-use" className="flex flex-col gap-3">
        <h2 id="lti-use" className="text-lg font-semibold">
          Step 4. Add a lesson or Trail to a course
        </h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>In your Canvas course, create an assignment and set the points.</li>
          <li>Under Submission Type, choose External Tool, then Find, then Switchback.</li>
          <li>Pick a published lesson or Trail and save the assignment.</li>
          <li>
            Students open the assignment and start with no sign-in form. A score goes to the gradebook when a
            student finishes, and again after you grade a free response.
          </li>
        </ol>
        <p className="text-sm text-muted-foreground">
          When you open the assignment yourself, you see a preview. Your own answers never reach the
          gradebook.
        </p>
      </section>
    </div>
  );
}
