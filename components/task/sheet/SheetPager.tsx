"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { IconChevronLeft, IconX } from "@tabler/icons-react";
import IconButton from "@/components/ui/IconButton";

/**
 * The task sheet's page stack. Sub-pages push in from the right and pop back
 * to the left inside the same sheet; with reduced motion they swap in place.
 * The sheet itself (BottomSheet) is a bottom sheet on a phone and a centred
 * dialog from md up; this only animates what's inside it.
 */
export function SheetPager({ pageKey, depth, children }: { pageKey: string; depth: number; children: ReactNode }) {
  const reduce = useReducedMotion();
  const lastDepth = useRef(depth);
  const direction = depth >= lastDepth.current ? 1 : -1;
  // The first page is simply there when the sheet opens: only later pages animate in.
  const opening = useRef(true);
  useEffect(() => {
    lastDepth.current = depth;
  }, [depth]);
  useEffect(() => {
    opening.current = false;
  }, []);

  const offset = reduce ? 0 : 32;
  return (
    <AnimatePresence mode="wait" initial={false} custom={direction}>
      <m.div
        key={pageKey}
        custom={direction}
        variants={{
          enter: (dir: number) => ({ opacity: reduce ? 1 : 0, x: dir * offset }),
          center: { opacity: 1, x: 0 },
          exit: (dir: number) => ({ opacity: reduce ? 1 : 0, x: -dir * offset }),
        }}
        initial={opening.current ? false : "enter"}
        animate="center"
        exit="exit"
        transition={reduce ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </m.div>
    </AnimatePresence>
  );
}

interface SheetPageProps {
  title: string;
  /** "close" on the main page, "back" on a sub-page. */
  leading: "close" | "back";
  onLeading: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** As a full page (iOS edit): clears the notch and pins the footer to the screen. */
  presentation?: "sheet" | "page";
}

/** One page: a round close/back button, a centred title, the body and a pinned footer. */
export function SheetPage({ title, leading, onLeading, children, footer, presentation = "sheet" }: SheetPageProps) {
  const headerRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // A new page starts at its top, not wherever the last one was scrolled to,
  // and a pushed page takes focus on its heading (WCAG 2.4.3).
  useEffect(() => {
    let el = headerRef.current?.parentElement ?? null;
    while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    el?.scrollTo({ top: 0 });
    if (leading === "back") headingRef.current?.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const isPage = presentation === "page";
  return (
    <div className={`flex flex-col px-5 ${isPage ? "pb-28" : "pt-2"}`}>
      <div
        ref={headerRef}
        className={`relative flex min-h-[52px] items-center justify-center ${
          isPage ? "sticky top-0 z-20 -mx-5 border-b border-neutral-200 bg-white px-5 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] dark:border-white/[0.08] dark:bg-neutral-950" : ""
        }`}
      >
        <IconButton
          label={leading === "close" ? "Close" : "Back"}
          variant="secondary"
          size="lg"
          onClick={onLeading}
          className={`absolute ${isPage ? "left-5" : "left-0"}`}
        >
          {leading === "close" ? <IconX size={20} strokeWidth={2} /> : <IconChevronLeft size={22} strokeWidth={2} />}
        </IconButton>
        <h2 ref={headingRef} tabIndex={-1} className="px-14 text-center outline-none text-[17px] font-bold text-neutral-900 dark:text-white">{title}</h2>
      </div>

      <div className="mt-3 space-y-6">{children}</div>

      {footer && (
        <div
          className={
            isPage
              ? "fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 border-t border-neutral-200 bg-white px-5 pt-3 dark:border-white/[0.08] dark:bg-neutral-950"
              : "sticky bottom-0 z-20 -mx-5 mt-6 flex flex-col gap-2 border-t border-neutral-200 bg-white px-5 py-3 dark:border-white/[0.08] dark:bg-neutral-900"
          }
          style={isPage ? { paddingBottom: "max(12px, env(safe-area-inset-bottom))" } : undefined}
        >
          {footer}
        </div>
      )}
    </div>
  );
}

/** A thin rule between a page's sections, as in the mockups. */
export function SectionRule() {
  return <hr className="border-neutral-200 dark:border-white/[0.08]" />;
}

/** A section heading inside a page ("Date", "Time slots"). */
export function PageLabel({ children, htmlFor, id }: { children: ReactNode; htmlFor?: string; id?: string }) {
  const cls = "block text-[15px] font-semibold text-neutral-900 dark:text-white";
  return htmlFor ? (
    <label htmlFor={htmlFor} id={id} className={`mb-2 ${cls}`}>{children}</label>
  ) : (
    <p id={id} className={`mb-2 ${cls}`}>{children}</p>
  );
}
