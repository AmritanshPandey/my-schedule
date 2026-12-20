import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/** The padding under a sheet's footer: the home indicator's inset, or 12px without one. */
export const footerBottomPadding = (bottomInset: number) => Math.max(12, bottomInset);

/**
 * How far a sheet's footer sinks into the keyboard's edge: over the keyboard
 * it needs only 12px of its bottom padding, not the home indicator's inset.
 */
export const footerSink = (bottomInset: number) => footerBottomPadding(bottomInset) - 12;

/**
 * How far an open keyboard lifts that footer, and so how much shorter a body
 * that manages its own scrolling has to be to still end behind the footer.
 */
export const footerLift = (keyboardHeight: number, bottomInset: number) => Math.max(0, keyboardHeight - footerSink(bottomInset));

/**
 * The height the iOS keyboard is taking, 0 while it's away. Follows the
 * "will" events, so the layout changes as the keyboard starts to move, and
 * the changes of height while it's up (the emoji keyboard, the suggestion bar).
 * Always 0 on Android, whose sheets keep the footer in the layout instead.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const subs = [
      Keyboard.addListener('keyboardWillShow', (e) => setHeight(e.endCoordinates.height)),
      Keyboard.addListener('keyboardWillHide', () => setHeight(0)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return height;
}
