"use client";

import { useState, useTransition } from "react";
import { acceptCopy } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";

export function AcceptCopy({ token }: { token: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        className="self-start"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await acceptCopy(token);
            if (result && !result.ok) setError(result.error);
          })
        }
      >
        Add a copy to my lessons
      </Button>
      {error && (
        <p role="alert" className="text-sm font-medium">
          {error}
        </p>
      )}
    </div>
  );
}
