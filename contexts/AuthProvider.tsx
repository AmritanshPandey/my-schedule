"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import {
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithCredential,
  signOut,
  type User,
} from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { consentKey, newConsent, readConsent, type AccountConsent } from "@planr/core/lib/legal";
import AccountConsentDialog, { type ConsentMode } from "@/components/auth/AccountConsentDialog";
import { auth, db, googlePopupCredential, isFirebaseConfigured, prepareGoogleSignIn } from "@/lib/firebase";
import { eraseCloudAccount } from "@/lib/accountErase";
import { AuthUnavailableError, isUserDismissal } from "@/lib/authErrors";
import {
  initSync,
  destroySync,
  flushNow,
  getLastSchedule,
} from "@/lib/cloudSync";
import { bootLog } from "@/lib/iosSafeMode";

// ── Context types ─────────────────────────────────────────────────────────────

interface AuthContextValue {
  user: User | null;
  /** True while the SDK is restoring the previous session. */
  authLoading: boolean;
  isGuest: boolean;
  /**
   * False when Firebase was never configured, so signing in is impossible in
   * this build. Distinct from `isGuest`, which only means "no user yet" — the
   * UI needs to tell "you can sign in" from "you can't" to avoid a dead click.
   */
  isAuthAvailable: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  /**
   * Permanently delete the signed-in account: its cloud data and the login.
   * Asks for a fresh sign-in first. `wipeLocal` runs after the cloud delete succeeds and before sign-out, so
   * the caller can erase this device's copy while it is still addressable.
   * Throws (and keeps syncing) when the delete fails.
   */
  /** False when the person backed out of signing in again. */
  deleteAccount: (wipeLocal: () => Promise<void>) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  authLoading: true,
  isGuest: true,
  isAuthAvailable: false,
  login: async () => {},
  logout: async () => {},
  deleteAccount: async () => false,
});

// ── Consent ───────────────────────────────────────────────────────────────────

// Storage can be off (private browsing). The answer then lasts for this visit.
const consentThisVisit = new Map<string, AccountConsent>();

function storedConsent(uid: string): AccountConsent | null {
  try {
    return readConsent(localStorage.getItem(consentKey(uid))) ?? consentThisVisit.get(uid) ?? null;
  } catch {
    return consentThisVisit.get(uid) ?? null;
  }
}

function saveConsent(uid: string): void {
  const consent = newConsent();
  consentThisVisit.set(uid, consent);
  try {
    localStorage.setItem(consentKey(uid), JSON.stringify(consent));
  } catch {
    /* kept in memory */
  }
}

/** Keep proof of the consent in the account, as EU law asks. Best effort: syncing doesn't wait for it. */
const recorded = new Set<string>();
async function recordConsent(uid: string): Promise<void> {
  const consent = storedConsent(uid);
  if (!db || !consent || recorded.has(uid)) return; // the observer re-fires on every token refresh
  recorded.add(uid);
  await setDoc(doc(db, "users", uid, "data", "consent"), { ...consent, from: "web" }).catch(() => {});
}

// ── Provider ──────────────────────────────────────────────────────────────────

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // The step where people agree before anything syncs, while it's open.
  const [consentStep, setConsentStep] = useState<{ mode: ConsentMode; answer: (agreed: boolean) => void } | null>(null);
  const [googleReady, setGoogleReady] = useState(false);

  const askConsent = useCallback(
    (mode: ConsentMode) =>
      new Promise<boolean>((resolve) => {
        setConsentStep({ mode, answer: (agreed) => { setConsentStep(null); resolve(agreed); } });
      }),
    [],
  );

  const asking = useRef<string | null>(null);

  useEffect(() => {
    if (!auth) {
      // Firebase not configured (missing env vars) — run as guest.
      setAuthLoading(false);
      // Terminate the boot log the same way the configured path does, so the
      // diagnostics snapshot isn't left stuck mid-boot in guest-only builds.
      bootLog("AUTH_READY");
      return;
    }

    // ONE auth observer for the entire app lifetime.
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser && !storedConsent(firebaseUser.uid)) {
        // Signed in before this step existed, or the wording changed. Nothing
        // syncs, and the app keeps waiting, until they answer.
        if (asking.current === firebaseUser.uid) return;
        asking.current = firebaseUser.uid;
        const agreed = await askConsent("existing");
        asking.current = null;
        // Signed out or switched account elsewhere while this was open.
        if (auth?.currentUser?.uid !== firebaseUser.uid) return;
        if (!agreed) {
          await signOut(auth);
          return;
        }
        saveConsent(firebaseUser.uid);
      }
      if (firebaseUser) {
        // Authenticated: start sync engine. useScheduleDB pulls cloud after
        // its local, per-user IndexedDB record and merge listener are ready.
        initSync(firebaseUser.uid);
        void recordConsent(firebaseUser.uid);
      } else {
        if (asking.current) {
          // Signed out in another tab while being asked.
          asking.current = null;
          setConsentStep(null);
        }
        // Signed out or guest: stop sync.
        destroySync();
      }

      // Keep the existing User reference when only the token refreshed (same
      // uid). onAuthStateChanged re-fires on token refresh and app resume with
      // a brand-new User object; swapping it would change the context value and
      // cascade a full-tree re-render (a visible "flash" during background
      // processing) even though nothing the UI reads has changed.
      setUser((prev) =>
        prev && firebaseUser && prev.uid === firebaseUser.uid ? prev : firebaseUser,
      );
      setAuthLoading(false);
      bootLog("AUTH_READY");
    });

    return unsubscribe; // cleans up on unmount (app tear-down)
  }, [askConsent]);

  const login = useCallback(async () => {
    // Throw rather than resolve: a silent success here is indistinguishable
    // from actually signing in, which is exactly how this failed invisibly.
    if (!auth) throw new AuthUnavailableError();
    // Google's code loads now, not when the page opens (lib/firebase.ts).
    setGoogleReady(false);
    void prepareGoogleSignIn().catch(() => {}).finally(() => setGoogleReady(true));
    if (!(await askConsent("signIn"))) return;
    // Straight from the tap on "Continue with Google", so the browser allows the window.
    const { user: chosen, credential } = await googlePopupCredential();
    // Saved first: the observer looks for it as soon as the sign-in lands.
    saveConsent(chosen.uid);
    await signInWithCredential(auth, credential);
    // onAuthStateChanged fires automatically after login.
  }, [askConsent]);

  const logout = useCallback(async () => {
    if (!auth) return;
    // Best-effort flush before signing out.
    try {
      const schedule = getLastSchedule();
      if (schedule) await flushNow(schedule);
    } catch {
      // non-fatal
    }
    await signOut(auth);
    // onAuthStateChanged fires automatically → destroySync() called there.
  }, []);

  const deleteAccount = useCallback(async (wipeLocal: () => Promise<void>) => {
    const current = auth?.currentUser;
    if (!auth || !current) throw new AuthUnavailableError();
    // Firebase only deletes a sign-in it has just seen. This also stops someone
    // else at an unlocked screen from deleting the account.
    try {
      const { credential } = await googlePopupCredential();
      await reauthenticateWithCredential(current, credential);
    } catch (err) {
      if (isUserDismissal(err)) return false;
      throw err;
    }
    // Stop syncing first: a debounced push that lands after the delete would
    // recreate the account's data under a uid nobody owns.
    destroySync();
    try {
      await eraseCloudAccount(current);
    } catch (err) {
      initSync(current.uid);
      throw err;
    }
    try { localStorage.removeItem(consentKey(current.uid)); } catch { /* storage off */ }
    await wipeLocal();
    await signOut(auth).catch(() => {});
    return true;
  }, []);

  // Memoized so consumers only re-render when user/authLoading actually change,
  // not on every AuthProvider render (login/logout are stable useCallbacks).
  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authLoading,
      isGuest: !user,
      isAuthAvailable: isFirebaseConfigured,
      login,
      logout,
      deleteAccount,
    }),
    [user, authLoading, login, logout, deleteAccount],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {consentStep && (
        <AccountConsentDialog
          key={consentStep.mode}
          mode={consentStep.mode}
          ready={consentStep.mode === "existing" || googleReady}
          onAgree={() => consentStep.answer(true)}
          onDecline={() => consentStep.answer(false)}
        />
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
