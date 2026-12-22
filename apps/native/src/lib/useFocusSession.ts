import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  FOCUS_STORAGE_KEY,
  focusReducer,
  isFocusResumable,
  migrateDrafts,
  startFocus,
  type FocusAction,
  type FocusRecap,
  type FocusState,
} from '@planr/core/lib/focusSession';
import type { FocusTime } from '@planr/core/lib/focusLogs';
import type { FocusLog, LoggedSet } from '@planr/core/lib/scheduleTypes';
import { todayISO } from '@planr/core/lib/dateUtils';
import { storage } from '../storage/mmkv';
import { armRestAlert, armStepAlert, cancelRestAlert, cancelStepAlert } from './reminders';
import { focusAlertTimes } from './focusAlerts';
import { logError } from './errorLog';

/** What the finish screen shows. `log` is the session's row, at what the clock says. */
export interface FinishedFocus {
  title: string;
  recap: FocusRecap;
  time: FocusTime;
  log: FocusLog;
}

function read(): FocusState | null {
  try {
    const raw = storage.getString(FOCUS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as FocusState) : null;
    if (isFocusResumable(parsed, todayISO())) return parsed;
    if (raw) storage.delete(FOCUS_STORAGE_KEY);
  } catch (err) {
    logError('focus:read', err);
    storage.delete(FOCUS_STORAGE_KEY);
  }
  return null;
}

function write(next: FocusState | null) {
  if (next) storage.set(FOCUS_STORAGE_KEY, JSON.stringify(next));
  else storage.delete(FOCUS_STORAGE_KEY);
}

/**
 * Native port of lib/useFocusSession.ts: the session, persisted to MMKV on
 * every transition (MMKV writes are synchronous, so a kill right after a tap
 * loses nothing), restored on launch if it was started today. A rest that
 * outlives the app being in the foreground is backed by a local notification.
 */
type PendingDrafts = { taskId: string; dateISO: string; drafts: Array<{ subtaskId: string; sets: LoggedSet[] }> };

/** Read the saved session; an older build's unsaved drafts come out separately, to be saved once. */
function readWithDrafts(): { state: FocusState | null; pending: PendingDrafts | null } {
  const saved = read();
  if (!saved) return { state: null, pending: null };
  const { state, drafts } = migrateDrafts(saved);
  if (drafts.length === 0) return { state: saved, pending: null };
  write(state);
  return { state, pending: { taskId: state.taskId, dateISO: state.dateISO, drafts } };
}

/**
 * `restTitle` is the alert body (the step's name); `stepTargetMs` the current
 * step's planned length, so a timed step running out alerts in the background.
 */
export function useFocusSession(restTitle: (state: FocusState) => string, stepTargetMs: (state: FocusState) => number | null = () => null) {
  const [initial] = useState(readWithDrafts);
  const [state, setState] = useState<FocusState | null>(initial.state);
  const [open, setOpen] = useState(() => initial.state != null);
  const [pendingDrafts, setPendingDrafts] = useState<PendingDrafts | null>(initial.pending);
  const [recap, setRecap] = useState<FinishedFocus | null>(null);
  const titleRef = useRef(restTitle);
  titleRef.current = restTitle;
  const targetRef = useRef(stepTargetMs);
  targetRef.current = stepTargetMs;

  // Keep the OS-level rest and step alerts in step with the session.
  const armedFor = useRef<{ rest: number | null; step: number | null }>({ rest: null, step: null });
  useEffect(() => {
    const times = focusAlertTimes(state, state ? targetRef.current(state) : null);
    const armed = armedFor.current;
    armedFor.current = times;
    if (times.rest !== armed.rest) {
      void cancelRestAlert().then(() => {
        if (times.rest != null && state) void armRestAlert(times.rest, titleRef.current(state));
      });
    }
    if (times.step !== armed.step) {
      void cancelStepAlert().then(() => {
        if (times.step != null && state) void armStepAlert(times.step, titleRef.current(state));
      });
    }
  }, [state]);

  const start = useCallback(
    (input: Omit<Parameters<typeof startFocus>[0], 'now'>) => {
      setState((prev) => {
        // Re-opening the same task today continues its session.
        if (prev && prev.taskId === input.taskId && prev.dateISO === input.dateISO) return prev;
        const next = startFocus({ ...input, now: Date.now() });
        write(next);
        return next;
      });
      setOpen(true);
    },
    [],
  );

  const dispatch = useCallback((action: FocusAction) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = focusReducer(prev, action);
      if (next !== prev) write(next);
      return next;
    });
  }, []);

  const reopen = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  const end = useCallback(() => {
    write(null);
    setState(null);
    setOpen(false);
  }, []);
  /** Forget the session and show its recap in its place. */
  const finish = useCallback((result: FinishedFocus) => {
    write(null);
    setState(null);
    setOpen(false);
    setRecap(result);
  }, []);
  const closeRecap = useCallback(() => setRecap(null), []);
  const clearPendingDrafts = useCallback(() => setPendingDrafts(null), []);

  return { state, open, start, reopen, dispatch, hide, end, finish, recap, closeRecap, pendingDrafts, clearPendingDrafts };
}

/** Re-render every second while `active`, and at once when the app returns to the foreground. */
export function useNowTick(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const refresh = () => setNow(Date.now());
    // Catch up at once: the clock may have been idle since long before this became active.
    refresh();
    const id = setInterval(refresh, 1000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [active]);
  return now;
}
