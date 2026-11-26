/**
 * The first-paint splash (#planr-splash in app/layout.tsx) is static HTML, so
 * it is on screen before any JS runs. The app calls this once its schedule has
 * loaded: the splash fades out wherever its sweep has got to — it never holds
 * a ready app — or goes at once with prefers-reduced-motion.
 */
export function dismissSplash(): void {
  if (typeof document === "undefined") return;
  const el = document.getElementById("planr-splash");
  if (!el || el.dataset.state === "out") return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) {
    el.remove();
    return;
  }
  el.dataset.state = "out";
  // transitionend can be skipped (hidden tab, interrupted transition); the
  // timeout guarantees the node is gone.
  const remove = () => el.remove();
  el.addEventListener("transitionend", remove, { once: true });
  window.setTimeout(remove, 400);
}
