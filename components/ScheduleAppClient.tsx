"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import KeyboardBoundary from "@/components/KeyboardBoundary";
import { shouldUseIOSAppShell } from "@/lib/iosSafeMode";

const DesktopScheduleAppEntry = dynamic(() => import("@/components/DesktopScheduleAppEntry"), {
  ssr: false,
});

const IOSScheduleApp = dynamic(() => import("@/components/ios/IOSScheduleApp"), {
  ssr: false,
});

/** A half-filled form or a field being typed in would be lost with the layout it's in. */
function isEditing(): boolean {
  const el = document.activeElement;
  return !!document.querySelector('[role="dialog"]') || !!el?.matches("input, textarea, select, [contenteditable='true']");
}

export default function ScheduleAppClient() {
  const [useIOSAppShell, setUseIOSAppShell] = useState<boolean | null>(null);

  useEffect(() => {
    let shown: boolean | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const updateShellMode = () => {
      clearTimeout(retry);
      const next = shouldUseIOSAppShell();
      if (next === shown) return;
      if (shown !== null && isEditing()) {
        retry = setTimeout(updateShellMode, 500);
        return;
      }
      shown = next;
      setUseIOSAppShell(next);
    };

    updateShellMode();
    window.addEventListener("resize", updateShellMode);
    window.addEventListener("orientationchange", updateShellMode);
    window.visualViewport?.addEventListener("resize", updateShellMode);

    return () => {
      clearTimeout(retry);
      window.removeEventListener("resize", updateShellMode);
      window.removeEventListener("orientationchange", updateShellMode);
      window.visualViewport?.removeEventListener("resize", updateShellMode);
    };
  }, []);

  return (
    <KeyboardBoundary>
      {useIOSAppShell === null ? (
        <main className="min-h-dvh bg-ground" />
      ) : useIOSAppShell ? (
        <IOSScheduleApp />
      ) : (
        <DesktopScheduleAppEntry />
      )}
    </KeyboardBoundary>
  );
}
