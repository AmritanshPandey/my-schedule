/**
 * After a save that was refused: put focus on the first field with an error, so
 * it scrolls into view and a screen reader reads the error with it. Waits a
 * frame for the errors to render.
 */
export function focusFirstInvalid(root: HTMLElement | null) {
  requestAnimationFrame(() => root?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
