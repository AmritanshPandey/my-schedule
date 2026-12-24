"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import { CONSENT_COPY, PRIVACY_POLICY_URL, TERMS_URL } from "@planr/core/lib/legal";

export type ConsentMode = "signIn" | "existing";

const LINK = "font-semibold text-neutral-900 underline dark:text-white";

function Box({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-2xl bg-neutral-100 px-4 py-3 text-[14px] leading-relaxed text-neutral-800 dark:bg-white/[0.06] dark:text-neutral-100">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 accent-[#008236] dark:accent-[#2FD46E]"
      />
      <span>{children}</span>
    </label>
  );
}

/**
 * What people agree to before anything syncs. A native <dialog>, because it
 * opens above the first-paint splash and outside the app's motion provider,
 * and it holds the focus by itself.
 *
 * Both boxes start empty: EU law doesn't count a pre-ticked box as consent.
 */
export default function AccountConsentDialog({
  mode,
  ready,
  onAgree,
  onDecline,
}: {
  mode: ConsentMode;
  /** False while Google's sign-in code loads. */
  ready: boolean;
  onAgree: () => void;
  onDecline: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [terms, setTerms] = useState(false);
  const [health, setHealth] = useState(false);
  const signIn = mode === "signIn";

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="consent-title"
      // Escape cancels a sign-in. For someone already signed in there is no
      // neutral way out, so it does nothing rather than sign them out.
      onCancel={(e) => { e.preventDefault(); if (signIn) onDecline(); }}
      className="m-auto w-[calc(100%-24px)] max-w-[480px] rounded-[28px] border-0 bg-white p-0 text-neutral-900 shadow-2xl backdrop:bg-black/40 dark:bg-neutral-900 dark:text-white"
    >
      <div className="max-h-[calc(100dvh-48px)] overflow-y-auto px-5 pb-5 pt-6">
        <h2 id="consent-title" className="text-[20px] font-bold">{signIn ? CONSENT_COPY.signInTitle : CONSENT_COPY.existingTitle}</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-neutral-600 dark:text-neutral-300">{signIn ? CONSENT_COPY.signInBody : CONSENT_COPY.existingBody}</p>
        <div className="mt-4 space-y-2">
          <Box checked={terms} onChange={setTerms}>{CONSENT_COPY.terms}</Box>
          <Box checked={health} onChange={setHealth}>{CONSENT_COPY.health}</Box>
        </div>
        <p className="mt-3 text-[14px] leading-relaxed text-neutral-600 dark:text-neutral-300">
          {CONSENT_COPY.withdraw} Read the <a href={TERMS_URL} target="_blank" rel="noreferrer" className={LINK}>Terms of use</a> and{" "}
          <a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer" className={LINK}>Privacy policy</a>.
        </p>
        <div className="mt-5 flex gap-3">
          <Button variant="secondary" onClick={onDecline} className="flex-1">{signIn ? "Cancel" : "Sign out"}</Button>
          <Button onClick={onAgree} disabled={!terms || !health} loading={!ready} className="flex-1">{signIn ? "Continue with Google" : "Agree and sync"}</Button>
        </div>
      </div>
    </dialog>
  );
}
