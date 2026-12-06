import { createContext, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { createOverlayStore, type OverlayStore } from '../../ui/BottomSheet';

export { createOverlayStore };
export type { OverlayStore };

/**
 * Where each page's pinned footer goes. A page publishes its footer here (see
 * SheetPage) and the sheet shows it under the scrolling body, so a sub-page's
 * Save stays above the keyboard. An external store rather than state: a
 * footer updating re-renders only its host, never the page that made it.
 */
export const SheetFooterContext = createContext<OverlayStore | null>(null);

/** The footer of whichever page is up; nothing when none has published one. */
export function FooterHost({ store }: { store: OverlayStore }) {
  const footers = useSyncExternalStore(store.subscribe, store.get);
  const footer = footers[footers.length - 1];
  return footer ? <View className="gap-2">{footer}</View> : null;
}

/** The fixed header of a full-page presentation (the native sheet draws its own). */
export function HeaderBar({ store }: { store: OverlayStore }) {
  const headers = useSyncExternalStore(store.subscribe, store.get);
  const header = headers[headers.length - 1];
  return header ? <View className="px-5">{header}</View> : null;
}
