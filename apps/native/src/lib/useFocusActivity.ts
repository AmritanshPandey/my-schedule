import { useEffect, useRef, useState } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';
import type { FocusState } from '@planr/core/lib/focusSession';
import { focusActivityContent, type FocusActivityContent } from './focusActivity';

interface FocusActivityBridge {
  show(json: string): void;
  end(): void;
  keepAwake(on: boolean): void;
}

const bridge: FocusActivityBridge | undefined = Platform.OS === 'ios' ? NativeModules.PlanRFocusActivity : undefined;

/**
 * Keeps the Lock Screen timer and the screen's sleep in step with the focus
 * session. The activity changes only when the session does (and on returning
 * to the app, when a rest may have run out); iOS draws the ticking clock.
 * With no session it ends whatever is showing, which also clears a timer left
 * behind by an app that was closed. Before iOS 16.2, or with Live Activities
 * turned off, the native side does nothing.
 */
export function useFocusActivity(
  state: FocusState | null,
  open: boolean,
  /** The schedule has loaded. Before that the session's task can't be looked up. */
  ready: boolean,
  describe: (state: FocusState) => { title: string; step: string; stepTargetMs: number | null } | null,
): void {
  const describeRef = useRef(describe);
  describeRef.current = describe;
  // undefined until something has been sent, so the first pass always clears leftovers.
  const lastSent = useRef<FocusActivityContent | null | undefined>(undefined);
  const [returned, setReturned] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setReturned((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!bridge || !ready) return;
    const about = state ? describeRef.current(state) : null;
    const next = state && about ? focusActivityContent(state, Date.now(), about) : null;
    const last = lastSent.current;
    // The same rest keeps the start it was given, or its ring would refill on every return.
    if (next && last && next.mode === 'rest' && last.mode === 'rest' && next.endMs === last.endMs) next.startMs = last.startMs;
    if (last !== undefined && JSON.stringify(next) === JSON.stringify(last)) return;
    lastSent.current = next;
    if (next) bridge.show(JSON.stringify(next));
    else bridge.end();
  }, [state, returned, ready]);

  const awake = open && !!state && state.runningSince != null;
  useEffect(() => {
    if (!awake) return;
    bridge?.keepAwake(true);
    return () => bridge?.keepAwake(false);
  }, [awake]);
}
