import { useContext, useEffect, useLayoutEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, findNodeHandle, View } from 'react-native';
import { useReducedMotion } from '../../../lib/useReducedMotion';
import SheetHeader from '../../ui/SheetHeader';
import { Text } from '../../ui/Text';
import { SheetFooterContext } from './SheetSlots';

const OFFSET = 32;
const DURATION = 200;

/**
 * The task sheet's page stack. Sub-pages push in from the right and pop back
 * from the left inside the same sheet; with Reduce Motion on they swap in
 * place. Only the entering page animates: the sheet's header and footer live
 * outside the page (SheetSlots), so they swap at once.
 */
export function SheetPager({ pageKey, depth, children }: { pageKey: string; depth: number; children: ReactNode }) {
  const reduce = useReducedMotion();
  const progress = useRef(new Animated.Value(1)).current;
  const lastKey = useRef(pageKey);
  const lastDepth = useRef(depth);
  const direction = useRef(1);

  const changed = pageKey !== lastKey.current;
  const dir = changed ? (depth >= lastDepth.current ? 1 : -1) : direction.current;
  // The first page is simply there when the sheet opens: only later pages animate in.
  useLayoutEffect(() => {
    if (lastKey.current === pageKey) return;
    direction.current = dir;
    lastKey.current = pageKey;
    lastDepth.current = depth;
    if (reduce) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: DURATION, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [pageKey, depth, dir, reduce, progress]);

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [dir * OFFSET, 0] });
  return (
    <Animated.View testID="sheet-pager" style={{ opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 1 : 0, 1] }), transform: [{ translateX }] }}>
      {children}
    </Animated.View>
  );
}

interface SheetPageProps {
  title: string;
  /** "close" on the main page, "back" on a sub-page. */
  leading: 'close' | 'back';
  onLeading: () => void;
  children: ReactNode;
  /** Pinned under the page (the sheet's footer). */
  footer?: ReactNode;
  /** The main page's small label: "Add" while creating, "Edit" while editing. */
  eyebrow?: string;
}

/** One page: a round close/back button, a centred title, the body, and the pinned footer. */
export function SheetPage({ title, eyebrow, leading, onLeading, children, footer }: SheetPageProps) {
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  // A pushed page takes screen-reader focus on its heading (WCAG 2.4.3). A beat
  // after mount: the header is drawn by the sheet's fixed header, a render later.
  useEffect(() => {
    if (leading !== 'back') return undefined;
    const t = setTimeout(() => {
      const node = headingRef.current ? findNodeHandle(headingRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 120);
    return () => clearTimeout(t);
  }, [leading]);

  return (
    <View>
      <View className="px-5">
        <SheetHeader eyebrow={leading === 'back' ? 'Task' : (eyebrow ?? 'Add')} title={title} onClose={onLeading} leading={leading} headingRef={headingRef} />
      </View>
      <View className="gap-6 px-5 pb-6 pt-2">{children}</View>
      {footer ? <PageFooter>{footer}</PageFooter> : null}
    </View>
  );
}

/** Publishes a page's footer to the sheet's pinned footer (see SheetSlots). */
function PageFooter({ children }: { children: ReactNode }) {
  const store = useContext(SheetFooterContext);
  const id = useRef(Symbol('sheet-footer')).current;
  useLayoutEffect(() => {
    store?.set(id, children);
  });
  useEffect(() => () => store?.set(id, null), [store, id]);
  return null;
}

/** A thin rule between a page's sections, as in the mockups. */
export function SectionRule() {
  return <View className="h-px bg-neutral-200 dark:bg-white/[0.08]" />;
}

/** A section heading inside a page ("Date", "Time slots"). */
export function PageLabel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <Text accessibilityRole="header" className={`mb-2 text-[15px] font-semibold text-neutral-900 dark:text-white ${className}`}>
      {children}
    </Text>
  );
}
