/**
 * Where you are in the app, kept in memory so that swapping between the phone
 * and desktop layouts (a tablet turned, a window dragged) opens on the same
 * screen. A reload starts fresh, as before.
 */
export interface ShellPlace {
  tab: number;
  planId: string | null;
  goalId: string | null;
}

let place: ShellPlace | null = null;

export const recallPlace = (): ShellPlace | null => place;
export const rememberPlace = (next: ShellPlace): void => { place = next; };
