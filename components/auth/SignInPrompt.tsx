"use client";

import { useCallback, useEffect, useState } from "react";
import { IconCloudUp, IconX } from "@tabler/icons-react";
import { useAuth } from "@/contexts/AuthProvider";
import { useGoogleSignIn } from "./useGoogleSignIn";
import { AuthErrorNote } from "./AuthErrorNote";
import { haptic } from "@/lib/haptics";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";

const DISMISS_KEY = "planr-signin-prompt-dismissed";

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Proactive, dismissible "sign in to back up" prompt for guests. Unlike the
 * always-optional Settings entry, this surfaces the offer where the user is
 * working. Shown only when a guest *can* sign in (Firebase configured), and
 * only once until dismissed — a backup nudge should never nag.
 *
 * Mount near a top-level surface under AuthProvider (the app shells). Renders
 * nothing for signed-in users, unavailable builds, or after dismissal.
 */
export default function SignInPrompt({ className = "" }: { className?: string }) {
  const { isGuest, authLoading } = useAuth();
  const { signingIn, error, isAuthAvailable, signIn } = useGoogleSignIn();
  const [dismissed, setDismissed] = useState(true);

  // Read persisted dismissal on mount (client-only; avoids SSR localStorage).
  useEffect(() => {
    setDismissed(readDismissed());
  }, []);

  const dismiss = useCallback(() => {
    haptic("light");
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* private mode / storage disabled — the in-memory dismissal still holds */
    }
  }, []);

  if (authLoading || !isGuest || !isAuthAvailable || dismissed) return null;

  return (
    <div
      className={`rounded-2xl border border-neutral-200 bg-white px-3 py-2 dark:border-white/[0.08] dark:bg-white/[0.03] ${className}`}
    >
      {/* One row: the cloud says what it's for, the button says what to do. */}
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
          <IconCloudUp size={18} strokeWidth={2} aria-hidden="true" />
        </div>
        <p className="min-w-0 flex-1 truncate text-[14px] font-bold text-neutral-900 dark:text-white">
          Not backed up
          <span className="sr-only">. Sign in with Google to sync across devices.</span>
        </p>
        <Button
          size="sm"
          onClick={() => { haptic("light"); void signIn(); }}
          loading={signingIn}
          aria-describedby={error ? "signin-prompt-error" : undefined}
        >
          {signingIn ? "Signing in…" : "Back up"}
        </Button>
        <IconButton label="Dismiss" variant="ghost" size="sm" onClick={dismiss}>
          <IconX size={16} strokeWidth={2} />
        </IconButton>
      </div>
      <AuthErrorNote message={error} id="signin-prompt-error" className="text-[11px]" />
    </div>
  );
}
