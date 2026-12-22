"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { IconSparkles, IconX } from "@tabler/icons-react";
import { haptic } from "@/lib/haptics";
import { useAIEnabled } from "@/lib/ai/useAIEnabled";
import { useAIReady } from "@/lib/ai/useAIReady";
import { getAIProviderState } from "@/lib/ai/config";
import { BROWSER_AI_NEEDS_DOWNLOAD_EVENT, preloadBrowserModel } from "@/lib/ai/providers/browser";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";

/**
 * Asks before the in-browser model is downloaded, with its size. It opens only
 * when someone uses an AI button without the model: the provider refuses to
 * fetch several hundred megabytes on its own and sends
 * BROWSER_AI_NEEDS_DOWNLOAD_EVENT instead (lib/ai/providers/browser.ts).
 */
export default function AIDownloadSheet({ onOpenAISettings }: { onOpenAISettings: () => void }) {
  const [visible, setVisible] = useState(false);
  const aiEnabled = useAIEnabled();
  const ready = useAIReady();

  useEffect(() => {
    if (!aiEnabled) return;
    const open = () => setVisible(true);
    window.addEventListener(BROWSER_AI_NEEDS_DOWNLOAD_EVENT, open);
    return () => window.removeEventListener(BROWSER_AI_NEEDS_DOWNLOAD_EVENT, open);
  }, [aiEnabled]);

  function dismiss() {
    haptic("light");
    setVisible(false);
  }

  function handleDownload() {
    haptic("light");
    setVisible(false);
    // Deliberately not awaited: the sheet closes immediately and progress is
    // reported by the sidebar and Settings rows, so the user is not held on a
    // modal for the length of a several-hundred-megabyte download.
    void preloadBrowserModel(getAIProviderState().browser.model).catch(() => {
      // Surfaced by the status bar's error phase; nothing useful to do here.
    });
  }

  function handleOpenSettings() {
    haptic("light");
    setVisible(false);
    onOpenAISettings();
  }

  return (
    <AnimatePresence>
      {visible && (
        <>
          <m.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 z-[90] bg-black/30 dark:bg-black/50"
            onClick={dismiss}
          />

          <m.div
            key="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ai-download-title"
            initial={{ opacity: 0, y: "100%" }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 32, mass: 0.9 }}
            className="fixed inset-x-0 bottom-0 z-[91] mx-auto max-w-lg"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            <div className="m-3 overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-white/[0.08] dark:bg-neutral-900">
              <div className="flex justify-end px-5 pt-5">
                <IconButton label="Close" size="sm" onClick={dismiss}>
                  <IconX size={16} strokeWidth={2} />
                </IconButton>
              </div>

              <div className="flex justify-center px-5 pt-2 pb-5">
                <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-neutral-900 dark:bg-white">
                  <IconSparkles size={36} strokeWidth={1.5} className="text-white dark:text-neutral-900" />
                </div>
              </div>

              <div className="px-6 pb-5 text-center">
                <h2 id="ai-download-title" className="text-[22px] font-black leading-tight tracking-[-0.5px] text-neutral-900 dark:text-white">
                  AI needs a one-time download
                </h2>
                <p className="mt-2 text-[14px] leading-snug text-neutral-500 dark:text-neutral-400">
                  PlanR&apos;s AI is a small model that runs inside this browser. No account,
                  no API key, and nothing you write leaves your device.
                </p>
                <p className="mt-3 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
                  {/* Read from the provider rather than written in prose: this said
                      "460 MB" while the default model actually cost ~820 MB, because
                      the copy and the model were changed at different times. */}
                  It comes from Hugging Face ({ready.downloadLabel}) and stays on this
                  device. On a metered connection you may want to wait for Wi&#8209;Fi.
                </p>
              </div>

              <div className="px-5 pb-6">
                {ready.state === "needs-download" ? (
                  <Button fullWidth onClick={handleDownload}>
                    Download now ({ready.downloadLabel})
                  </Button>
                ) : (
                  <Button fullWidth onClick={dismiss} loading={ready.state === "downloading"}>
                    {ready.state === "downloading" ? `Downloading… ${ready.progress ?? 0}%` : "Got it"}
                  </Button>
                )}
                <button
                  type="button"
                  onClick={handleOpenSettings}
                  className="mt-3 w-full py-2 text-[13px] font-medium text-neutral-500 hover:text-neutral-600 dark:text-neutral-400 dark:hover:text-neutral-300"
                >
                  Open AI settings
                </button>
              </div>
            </div>
          </m.div>
        </>
      )}
    </AnimatePresence>
  );
}
