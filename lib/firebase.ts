import {
  initializeApp,
  getApps,
  getApp,
  type FirebaseApp,
} from "firebase/app";

import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  signInWithPopup,
  signOut,
  type Auth,
  type OAuthCredential,
  type User,
} from "firebase/auth";

import {
  initializeFirestore,
  getFirestore,
  type Firestore,
} from "firebase/firestore";

import {
  getStorage,
  type FirebaseStorage,
} from "firebase/storage";

import {
  getFunctions,
  type Functions,
} from "firebase/functions";

const config = {
  apiKey:            process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain:        process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId:         process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket:     process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId:             process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const isClient = typeof window !== "undefined";

// Only initialize if the required keys are present — missing env vars on
// Vercel/preview deployments should degrade gracefully (guest-only mode).
const isConfigured = !!(
  config.apiKey &&
  config.authDomain &&
  config.projectId &&
  config.appId
);

let _app: FirebaseApp | null = null;
let _db: Firestore | null = null;
let _auth: Auth | null = null;
if (isClient && isConfigured) {
  const isNew = getApps().length === 0;
  _app = isNew ? initializeApp(config) : getApp();
  _db = isNew
    ? initializeFirestore(_app, { ignoreUndefinedProperties: true })
    : getFirestore(_app);
  // The same storage getAuth() picks, minus its popup handler: on phones that
  // handler contacts Google as soon as the page opens, before anyone has asked
  // to sign in. It loads in prepareGoogleSignIn() instead.
  _auth = isNew
    ? initializeAuth(_app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] })
    : getAuth(_app);
}

/**
 * True when the NEXT_PUBLIC_FIREBASE_* vars needed for auth are present.
 *
 * Deliberately derived from `isConfigured` alone and NOT from `auth !== null`:
 * the guard above also requires `isClient`, so `auth` is null during SSR even
 * when the config is present. A flag read from `auth` would therefore differ
 * between server and client render and trip a hydration mismatch. On the
 * client the two are equivalent — if configured, `_app` exists.
 */
export const isFirebaseConfigured = isConfigured;

export const auth: Auth | null = _auth;

// ── Google sign-in window ─────────────────────────────────────────────────────

const POPUP_APP = "google-sign-in";
let _popupAuth: Auth | null = null;

/**
 * Load Google's sign-in code. Call when someone opens the sign-in step and
 * wait for it before offering the button: Safari only lets a tap open a window
 * straight away, so the code has to be there first. A second, in-memory
 * Firebase app, so the main one never needs the popup handler.
 */
export async function prepareGoogleSignIn(): Promise<void> {
  if (!_app) return;
  if (!_popupAuth) {
    const app = getApps().find((a) => a.name === POPUP_APP) ?? initializeApp(config, POPUP_APP);
    try {
      _popupAuth = initializeAuth(app, { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
    } catch {
      _popupAuth = getAuth(app); // already set up (hot reload)
    }
  }
  await _popupAuth.authStateReady();
}

/** Open Google's window. Resolves with who signed in and the credential for the main app. */
export async function googlePopupCredential(): Promise<{ user: User; credential: OAuthCredential }> {
  if (!_popupAuth) await prepareGoogleSignIn();
  if (!_popupAuth) throw new Error("Firebase auth is not configured");
  const result = await signInWithPopup(_popupAuth, new GoogleAuthProvider());
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential) throw new Error("Google sign-in returned no credential.");
  await signOut(_popupAuth).catch(() => {}); // the main app holds the session
  return { user: result.user, credential };
}
export const db: Firestore | null = _db;
export const storage: FirebaseStorage | null = _app ? getStorage(_app) : null;
// Cloud Functions live in the same project/region as the callables declared
// in functions/src/index.ts — keep this region argument in sync with the
// `region` option on each onCall/onSchedule there.
export const functions: Functions | null = _app ? getFunctions(_app, "us-central1") : null;

export default _app;
