/**
 * Runs `save` when the page is about to go away: closed, reloaded, or put in
 * the background, where a phone may end it without another word.
 *
 * An open editor passes `first`, so its text reaches the schedule before the
 * schedule itself is saved: listeners that capture run ahead of the rest.
 */
export function onPageLeave(save: () => void, { first = false } = {}): () => void {
  const onHidden = () => {
    if (document.visibilityState === "hidden") save();
  };
  window.addEventListener("pagehide", save, first);
  window.addEventListener("visibilitychange", onHidden, first);
  return () => {
    window.removeEventListener("pagehide", save, first);
    window.removeEventListener("visibilitychange", onHidden, first);
  };
}
