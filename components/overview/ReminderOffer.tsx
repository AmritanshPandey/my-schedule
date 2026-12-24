"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthProvider";
import { haptic } from "@/lib/haptics";
import { isPushSupported } from "@/lib/push/webPush";
import { turnOnReminders } from "@/lib/push/turnOnReminders";
import { getReminderSettings, notificationSupport } from "@/lib/reminders";
import { REMINDER_OFFER_KEY, REMINDER_OFFER_TEXT, REMINDER_OFFER_TITLE } from "@planr/core/lib/reminders";
import { MOBILE_CARD } from "./MobileOverviewCards";

/**
 * Offered once, when the day's list is finished: the moment a reminder is worth
 * having. Only where one can arrive with PlanR closed, which on the web means
 * signed in with push; a guest's reminders stop when the tab does.
 */
export default function ReminderOffer() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let answered = true;
    try {
      answered = localStorage.getItem(REMINDER_OFFER_KEY) === "1";
    } catch {
      // storage unavailable: asking again every day would be a nag
    }
    setOpen(!answered && uid !== null && isPushSupported() && notificationSupport() !== "denied" && !getReminderSettings().enabled);
  }, [uid]);

  if (!open) return null;

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(REMINDER_OFFER_KEY, "1");
    } catch {
      // storage unavailable
    }
  };

  return (
    <section data-testid="reminder-offer" aria-labelledby="reminder-offer-title" className={MOBILE_CARD}>
      <h2 id="reminder-offer-title" className="text-[16px] font-semibold text-neutral-950 dark:text-white">{REMINDER_OFFER_TITLE}</h2>
      <p className="mt-1 text-[14px] font-medium text-neutral-600 dark:text-neutral-400">{REMINDER_OFFER_TEXT}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" size="md" className="min-h-11" onClick={() => { haptic("light"); void turnOnReminders(uid).finally(close); }}>Turn on reminders</Button>
        <Button variant="ghost" size="md" className="min-h-11" onClick={() => { haptic("light"); close(); }}>Not now</Button>
      </div>
    </section>
  );
}
