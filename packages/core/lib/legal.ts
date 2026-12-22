/**
 * The public legal pages (public/*.html on Firebase Hosting) and the consent
 * an account needs before anything syncs. The App Store needs the pages linked
 * inside the app as well as on the store listing.
 */
const SITE = "https://planr-75429.web.app";
export const PRIVACY_POLICY_URL = `${SITE}/privacy.html`;
export const TERMS_URL = `${SITE}/terms.html`;
export const COOKIES_URL = `${SITE}/cookies.html`;

export const LEGAL_LINKS = [
  { label: "Privacy policy", url: PRIVACY_POLICY_URL },
  { label: "Terms of use", url: TERMS_URL },
  { label: "Cookies and storage", url: COOKIES_URL },
] as const;

/**
 * Raise this when the terms or the health wording change in a way people must
 * agree to again: every account is then asked once more before it syncs.
 */
export const CONSENT_VERSION = 1;

/** What someone agreed to, kept on the device and, as proof, in their account. */
export interface AccountConsent {
  version: number;
  /** ISO time. Both boxes are ticked together, so one time covers both. */
  agreedAt: string;
}

export const consentKey = (uid: string): string => `planr-consent:${uid}`;

export function newConsent(now: Date = new Date()): AccountConsent {
  return { version: CONSENT_VERSION, agreedAt: now.toISOString() };
}

/** The stored consent, or null when there is none, it is unreadable, or it is for older wording. */
export function readConsent(raw: string | null | undefined): AccountConsent | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<AccountConsent> | null;
    if (!v || typeof v.agreedAt !== "string" || typeof v.version !== "number") return null;
    return v.version >= CONSENT_VERSION ? { version: v.version, agreedAt: v.agreedAt } : null;
  } catch {
    return null;
  }
}

/** The words people agree to. Shared, so web and iPhone record the same consent. */
export const CONSENT_COPY = {
  signInTitle: "Back up your plans",
  signInBody: "Your plans sync to your PlanR account and are stored with Google Firebase. You can also keep using PlanR without an account.",
  existingTitle: "Before syncing continues",
  existingBody: "We've updated how PlanR asks for permission. Your plans stay on this device while you decide.",
  terms: "I'm 18 or older and I agree to the Terms of use.",
  health: "I agree that health details I add, such as weight, runs and notes, can be stored in my account.",
  withdraw: "You can withdraw this at any time by deleting your account in Settings.",
} as const;

/** Every collection under users/{uid}. Account deletion empties all of them. */
export const ACCOUNT_COLLECTIONS = ["data", "backups", "conflicts", "push", "pushSubscriptions"] as const;

/**
 * Delete an account from the app: its cloud data first, then the sign-in. If
 * the data can't be deleted the sign-in still exists, so the person can retry;
 * the other order would strand data under an account nobody can open.
 *
 * `markDeleted` stops the account's other devices from writing the data back.
 * It is best effort: without it the deletion still goes ahead.
 */
export async function eraseAccount(ops: {
  markDeleted: () => Promise<void>;
  unmarkDeleted: () => Promise<void>;
  emptyCollection: (name: (typeof ACCOUNT_COLLECTIONS)[number]) => Promise<void>;
  deleteSignIn: () => Promise<void>;
}): Promise<void> {
  const marked = await ops.markDeleted().then(() => true, () => false);
  try {
    for (const name of ACCOUNT_COLLECTIONS) await ops.emptyCollection(name);
    await ops.deleteSignIn();
  } catch (err) {
    if (marked) await ops.unmarkDeleted().catch(() => {});
    throw err;
  }
}
