"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { connectCanvas, disconnectCanvas } from "@/app/dashboard/canvas-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = { status: { baseUrl: string; connectedAt: string } | null };

/** Connect, replace or remove the instructor's Canvas access token. */
export function CanvasConnect({ status }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <p
        role="status"
        aria-live="polite"
        className={notice ? "rounded-md border bg-card px-3 py-2 text-sm" : "sr-only"}
      >
        {notice}
      </p>

      {status && (
        <section
          aria-labelledby="canvas-current"
          className="flex flex-col gap-3 rounded-lg border bg-card p-4"
        >
          <h2 id="canvas-current" className="text-lg font-semibold">
            Connected
          </h2>
          <p className="text-sm" data-testid="canvas-connected">
            Switchback is connected to{" "}
            <span className="font-medium">{status.baseUrl.replace(/^https?:\/\//, "")}</span> since{" "}
            {new Date(status.connectedAt).toLocaleDateString("en-US", { dateStyle: "medium" })}.
          </p>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={pending}
            onClick={() => {
              if (
                !window.confirm(
                  "Disconnect Canvas? Switchback deletes your stored token. Pages and assignments already in Canvas stay.",
                )
              )
                return;
              startTransition(async () => {
                setError(null);
                const result = await disconnectCanvas().catch(() => null);
                if (!result?.ok) return setError("Something went wrong. Try again.");
                setNotice("Canvas is disconnected. Your token is deleted from Switchback.");
                router.refresh();
              });
            }}
          >
            Disconnect Canvas
          </Button>
          <p className="text-sm text-muted-foreground">
            To cut access at the source, also delete the token in Canvas under Account, Settings, Approved
            Integrations.
          </p>
        </section>
      )}

      <section aria-labelledby="canvas-form" className="flex flex-col gap-3">
        <h2 id="canvas-form" className="text-lg font-semibold">
          {status ? "Replace the token" : "Connect your Canvas account"}
        </h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>In Canvas, open Account, then Settings.</li>
          <li>Under Approved Integrations, choose New Access Token.</li>
          <li>Enter “Switchback” as the purpose. Set an expiration date at the end of your term.</li>
          <li>Choose Generate Token, copy the token and paste the token below.</li>
        </ol>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            setError(null);
            setNotice(null);
            startTransition(async () => {
              const result = await connectCanvas(
                String(data.get("baseUrl") ?? ""),
                String(data.get("token") ?? ""),
              ).catch(() => null);
              if (!result) return setError("Something went wrong. Try again.");
              if (!result.ok) return setError(result.error);
              form.reset();
              setNotice(
                `Connected${"canvasName" in result && result.canvasName ? ` as ${result.canvasName}` : ""}. Open a lesson or Trail and choose Send to Canvas.`,
              );
              router.refresh();
            });
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="canvas-url">Canvas address</Label>
            <Input
              id="canvas-url"
              name="baseUrl"
              required
              maxLength={200}
              autoComplete="off"
              placeholder="usu.instructure.com"
              defaultValue={status?.baseUrl.replace(/^https:\/\//, "") ?? ""}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="canvas-token">Access token</Label>
            <Input
              id="canvas-token"
              name="token"
              type="password"
              required
              maxLength={500}
              autoComplete="off"
              aria-describedby="canvas-token-help"
            />
            <p id="canvas-token-help" className="text-sm text-muted-foreground">
              The token acts as you in Canvas. Switchback stores the token encrypted, uses the token only when
              you choose Send to Canvas or Send grades, and never shows the token again.
            </p>
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive bg-card px-3 py-2 text-sm font-medium"
            >
              {error}
            </p>
          )}
          <Button type="submit" className="self-start" disabled={pending}>
            {pending ? "Checking with Canvas…" : status ? "Replace token" : "Connect Canvas"}
          </Button>
        </form>
      </section>
    </div>
  );
}
