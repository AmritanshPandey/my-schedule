import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { consentKey, readConsent } from '@planr/core/lib/legal';

let observer: ((u: unknown) => void) | null = null;
const mockInitSync = jest.fn();
const mockSignOut = jest.fn(async () => observer?.(null));
const mockErase = jest.fn(async () => {});
const mockReauth = jest.fn(async () => {});
const mockGoogle = jest.fn();
const mockAuth: { currentUser: unknown } = { currentUser: null };

jest.mock('firebase/auth', () => ({
  onAuthStateChanged: (_a: unknown, fn: (u: unknown) => void) => { observer = fn; return () => {}; },
  signOut: () => mockSignOut(),
  signInWithCredential: jest.fn(),
  reauthenticateWithCredential: () => mockReauth(),
  GoogleAuthProvider: { credential: () => ({}) },
  OAuthProvider: jest.fn(),
}));
jest.mock('firebase/firestore', () => ({ doc: jest.fn(), setDoc: jest.fn(async () => {}) }));
jest.mock('../src/lib/firebase', () => ({ get auth() { return mockAuth; }, db: {}, isFirebaseConfigured: true }));
jest.mock('../src/lib/accountErase', () => ({ eraseCloudAccount: () => mockErase() }));
jest.mock('../src/lib/cloudSync', () => ({ initSync: (u: string) => mockInitSync(u), destroySync: jest.fn(), flushNow: jest.fn(), getLastSchedule: () => null }));
jest.mock('@invertase/react-native-apple-authentication', () => ({ appleAuth: { isSupported: true, Operation: {}, Scope: {}, Error: {} } }));
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: { configure: jest.fn(), hasPlayServices: jest.fn(async () => true), signIn: () => mockGoogle(), signOut: jest.fn(), revokeAccess: jest.fn() },
  isSuccessResponse: (r: { type: string }) => r.type === 'success',
  isCancelledResponse: (r: { type: string }) => r.type === 'cancelled',
}));

import { AuthProvider, useAuth } from '../src/contexts/AuthProvider';
import { Text } from '../src/components/ui/Text';
import { storage } from '../src/storage/mmkv';

let ctx: ReturnType<typeof useAuth>;
function App() {
  ctx = useAuth();
  return <Text>{ctx.user ? 'signed in' : 'guest'}</Text>;
}
const user = { uid: 'u1', providerData: [{ providerId: 'google.com' }] };
let tree: ReactTestRenderer;
const shown = () => JSON.stringify(tree.toJSON());
const press = (label: string) => {
  const hit = tree.root.findAll((n) => typeof n.props.onPress === 'function' && JSON.stringify(n.findAll((c) => typeof c.type === 'string').flatMap((c) => c.children.filter((x) => typeof x === 'string'))).includes(label));
  return act(async () => { await hit[hit.length - 1].props.onPress(); });
};

beforeEach(async () => {
  jest.clearAllMocks();
  storage.delete(consentKey('u1'));
  mockAuth.currentUser = user;
  await act(async () => {
    tree = renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <AuthProvider><App /></AuthProvider>
      </SafeAreaProvider>,
    );
  });
});
afterEach(() => act(() => tree.unmount()));

test('nothing syncs until both boxes are ticked and agreed to', async () => {
  await act(async () => observer!(user));
  expect(shown()).toContain('Before your plans sync');
  expect(mockInitSync).not.toHaveBeenCalled();
  const agree = () => tree.root.findAll((n) => n.props.disabled !== undefined && n.props.children === 'Agree and sync')[0].props.disabled;
  expect(tree.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityState?.checked === true)).toHaveLength(0);
  expect(agree()).toBe(true);
  await press('18 or older');
  expect(agree()).toBe(true);
  await press('health details');
  expect(agree()).toBe(false);
  await press('Agree and sync');
  expect(mockInitSync).toHaveBeenCalledWith('u1');
  expect(shown()).toContain('signed in');
  expect(readConsent(storage.getString(consentKey('u1')))).not.toBeNull();
});

test('saying no signs out and syncs nothing', async () => {
  await act(async () => observer!(user));
  await press('Sign out');
  expect(mockSignOut).toHaveBeenCalled();
  expect(mockInitSync).not.toHaveBeenCalled();
  expect(shown()).toContain('guest');
});

test('someone who already agreed goes straight in', async () => {
  storage.set(consentKey('u1'), JSON.stringify({ version: 1, agreedAt: '2026-12-22T00:00:00Z' }));
  await act(async () => observer!(user));
  expect(shown()).toContain('signed in');
});

describe('deleting the account', () => {
  const wipe = jest.fn(async () => {});
  beforeEach(async () => {
    storage.set(consentKey('u1'), JSON.stringify({ version: 1, agreedAt: '2026-12-22T00:00:00Z' }));
    await act(async () => observer!(user));
  });

  test('backing out of the sign-in deletes nothing', async () => {
    mockGoogle.mockResolvedValue({ type: 'cancelled' });
    await expect(ctx.deleteAccount(wipe)).resolves.toBe(false);
    expect(mockErase).not.toHaveBeenCalled();
    expect(wipe).not.toHaveBeenCalled();
  });

  test('a fresh sign-in comes first, then the cloud, then this device', async () => {
    const order: string[] = [];
    mockGoogle.mockResolvedValue({ type: 'success', data: { idToken: 't' } });
    mockReauth.mockImplementation(async () => { order.push('reauth'); });
    mockErase.mockImplementation(async () => { order.push('cloud'); });
    wipe.mockImplementation(async () => { order.push('device'); });
    await act(async () => { await expect(ctx.deleteAccount(wipe)).resolves.toBe(true); });
    expect(order).toEqual(['reauth', 'cloud', 'device']);
  });

  test('a failed cloud delete keeps this device and starts syncing again', async () => {
    mockGoogle.mockResolvedValue({ type: 'success', data: { idToken: 't' } });
    mockErase.mockRejectedValue(new Error('offline'));
    wipe.mockClear();
    mockInitSync.mockClear();
    await expect(ctx.deleteAccount(wipe)).rejects.toThrow('offline');
    expect(wipe).not.toHaveBeenCalled();
    expect(mockInitSync).toHaveBeenCalledWith('u1');
  });
});
