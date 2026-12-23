"use client";

import {
  notificationSupport,
  requestNotificationPermission,
  setReminderSettings,
  type NotificationSupport,
} from "@/lib/reminders";
import { savePushConfig, savePushSubscription } from "@/lib/push/pushConfig";
import { subscribeToPush } from "@/lib/push/webPush";

/** Ask for permission and, once given, switch reminders on and subscribe this device. */
export async function turnOnReminders(uid: string | null): Promise<NotificationSupport> {
  const current = notificationSupport();
  const permission = current === "granted" ? current : await requestNotificationPermission();
  void savePushConfig(uid, setReminderSettings({ enabled: permission === "granted" }));
  if (permission === "granted") {
    try {
      const sub = await subscribeToPush();
      if (sub) void savePushSubscription(uid, sub);
    } catch {
      // push subscription can fail (e.g. no VAPID key yet) — foreground still works
    }
  }
  return permission;
}
