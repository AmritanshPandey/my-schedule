import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Linking, Platform, Pressable, View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { IconClock, IconCloud, IconMoon, IconSun, IconTrash, IconUserX, IconX } from '@tabler/icons-react-native';
import type { Schedule, SchedulePreferences } from '@planr/core/lib/scheduleTypes';
import { formatDisplayTime, minutesToInputTime } from '@planr/core/lib/timeUtils';
import { buildDeleteConfirmationCopy } from '@planr/core/lib/deleteConfirm';
import { normalizeDayStartTime } from '@planr/core/lib/timeline/displayWindow';
import { MAX_SLEEP_HOURS, MIN_SLEEP_HOURS } from '@planr/core/lib/timeline/sleepWindow';
import { localISODate } from '@planr/core/lib/dateUtils';
import { LEGAL_LINKS } from '@planr/core/lib/legal';
import { deleteAccountErrorMessage } from '@planr/core/lib/authErrors';
import { useAuth } from '../contexts/AuthProvider';
import { useGoogleSignIn } from './auth/useGoogleSignIn';
import { useAppleSignIn } from './auth/useAppleSignIn';
import { AppleSignInButton } from './auth/AppleSignInButton';
import { GoogleSignInButton } from './auth/GoogleSignInButton';
import { AuthErrorNote } from './auth/AuthErrorNote';
import { deleteCloudData } from '../lib/cloudSync';
import { useSyncStatus } from '../lib/useSyncStatus';
import { haptic } from '../lib/haptics';
import { versionLabel } from '../lib/buildInfo';
import { setStoredThemePreference } from '../storage/themeStore';
import CategoryManager from './category/CategoryManager';
import BackupRows from './settings/BackupRows';
import RemindersRows from './settings/RemindersRows';
import TimeOffRows from './settings/TimeOffRows';
import HealthRows from './settings/HealthRows';
import OnDeviceAIRows from './settings/OnDeviceAIRows';
import { isHealthAvailable } from '../lib/health';
import ConfirmSheet from './ui/ConfirmSheet';
import Select from './ui/Select';
import DateInput from './ui/DateInput';
import { CARD as CARD_SURFACE } from './ui/surfaces';
import { Icon, type TablerIcon } from './ui/Icon';
import { Text } from './ui/Text';
import Button, { BUTTON_TEXT } from './ui/Button';
import IconButton, { ICON_BUTTON_TONE } from './ui/IconButton';
import type { RestoreHandler } from '@planr/core/lib/restoreMerge';

// ── Primitives ────────────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: ReactNode }) {
  return <Text className="mb-2 px-1 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">{children}</Text>;
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <View className={`overflow-hidden ${CARD_SURFACE} ${className}`}>{children}</View>;
}

function Row({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <View className={`flex-row items-center gap-3 px-4 py-3.5 ${className}`}>{children}</View>;
}

function Divider() {
  return <View className="mx-4 border-t border-neutral-100 dark:border-white/[0.05]" />;
}

function RowIcon({ icon, tone = 'text-neutral-500 dark:text-neutral-300', box = 'border-neutral-100 bg-neutral-50 dark:border-white/[0.06] dark:bg-white/[0.04]' }: { icon: TablerIcon; tone?: string; box?: string }) {
  return (
    <View className={`h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${box}`}>
      <Icon icon={icon} size={14} strokeWidth={2} className={tone} />
    </View>
  );
}

const DAY_START_OPTIONS = Array.from({ length: 48 }, (_, index) => {
  const value = minutesToInputTime(index * 30);
  return { value, label: formatDisplayTime(value) };
});

const SLEEP_HOURS_OPTIONS = Array.from({ length: (MAX_SLEEP_HOURS - MIN_SLEEP_HOURS) * 2 + 1 }, (_, i) => {
  const hours = MIN_SLEEP_HOURS + i * 0.5;
  return { value: String(hours), label: `${hours % 1 === 0 ? hours : hours.toFixed(1)}h` };
});

type ThemeMode = 'light' | 'dark';

// ── Sync row ──────────────────────────────────────────────────────────────────

function SyncRow() {
  const { tone, label, isBusy, lastResult, syncNow } = useSyncStatus();
  const color = tone === 'warn' ? 'text-amber-500' : tone === 'error' ? 'text-rose-500' : 'text-emerald-500 dark:text-emerald-400';

  return (
    <Row>
      <RowIcon icon={IconCloud} tone="text-neutral-500" />
      <View className="min-w-0 flex-1">
        <Text className="text-[14px] font-semibold text-neutral-800 dark:text-white">Cloud sync</Text>
        <Text className={`text-[13px] font-medium ${color}`}>{lastResult || label}</Text>
      </View>
      <Button
        variant="secondary"
        size="sm"
        onPress={() => void syncNow()}
        loading={isBusy}
        icon={<Icon icon={IconCloud} size={15} strokeWidth={2} className={BUTTON_TEXT.secondary} />}
      >
        {isBusy ? 'Syncing…' : 'Sync now'}
      </Button>
    </Row>
  );
}

// ── Main view ─────────────────────────────────────────────────────────────────

interface SettingsViewProps {
  schedule: Schedule;
  /** Needed by the category manager, which edits schedule.categories. */
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  onClearData: () => Promise<void>;
  onRestoreData?: RestoreHandler;
  onUpdatePreferences?: (patch: Partial<SchedulePreferences>) => void;
  onClose?: () => void;
}

/**
 * Native port of components/SettingsView.tsx — the Settings tab, in the same
 * order: Account (sign-in, cloud sync) · Appearance · Schedule (start of day,
 * sleep, tracking start) · Reminders · Health · Categories · Data (backup,
 * restore, version history) · Delete (clear all, delete account), then the
 * version line.
 *
 * Native adds Health (Apple Health) and leaves out the web's Intelligence
 * card: the on-device AI isn't part of the native build, and the web hides
 * that card the same way when AI is locked off.
 */
export function SettingsView({ schedule, setSchedule, onClearData, onRestoreData, onUpdatePreferences, onClose }: SettingsViewProps) {
  const { user, isGuest, authLoading, logout, deleteAccount } = useAuth();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletePhase, setDeletePhase] = useState<'idle' | 'deleting'>('idle');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const { signingIn, error: signInError, isAuthAvailable, isGoogleSignInReady, signIn } = useGoogleSignIn();
  const apple = useAppleSignIn();
  const { colorScheme, setColorScheme } = useColorScheme();
  const [busy, setBusy] = useState(false);
  const [clearPhase, setClearPhase] = useState<'idle' | 'clearing'>('idle');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const clearCopy = buildDeleteConfirmationCopy('everything', {
    title: 'Delete everything?',
    description: 'This permanently deletes all local and cloud data. Cannot be undone.',
    confirmLabel: 'Delete everything',
  });
  const theme: ThemeMode = colorScheme === 'dark' ? 'dark' : 'light';

  function setAppTheme(t: ThemeMode) {
    setStoredThemePreference(t);
    try {
      setColorScheme(t);
    } catch {
      // nativewind runtime unavailable (tests)
    }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      await logout();
    } finally {
      setBusy(false);
    }
  }
  const handleClear = useCallback(async () => {
    const uid = user?.uid ?? null; // the account can change while this device is cleared
    setClearPhase('clearing');
    try {
      await onClearData();
      await deleteCloudData(uid);
    } finally {
      setClearPhase('idle');
      onClose?.();
    }
  }, [user, onClearData, onClose]);
  // Deletes every cloud copy and the login (lib/accountErase.ts), then
  // this device's copy, then signs out. The App Store's account-deletion row.
  const handleDeleteAccount = useCallback(async () => {
    setDeletePhase('deleting');
    setDeleteError(null);
    try {
      if (await deleteAccount(onClearData)) onClose?.();
    } catch (err) {
      setDeleteError(deleteAccountErrorMessage(err));
    } finally {
      setDeletePhase('idle');
    }
  }, [deleteAccount, onClearData, onClose]);
  const dayStartTime = schedule.preferences?.dayStartTime ?? '';
  const handleDayStartChange = useCallback(
    (value: string) => {
      onUpdatePreferences?.({ dayStartTime: normalizeDayStartTime(value) });
    },
    [onUpdatePreferences],
  );
  const trackingStart = schedule.preferences?.startDate ?? '';
  const handleTrackingStartChange = useCallback(
    (value: string) => {
      onUpdatePreferences?.({ startDate: value || undefined });
    },
    [onUpdatePreferences],
  );

  const settingTitle = 'text-[14px] font-semibold text-neutral-800 dark:text-white';

  return (
    <View className="min-h-full bg-[#F0F3F2] dark:bg-[#060807]">
      <View className="px-4 pb-12 pt-6">
        {/* Page title */}
        <View className="mb-6">
          <Text accessibilityRole="header" className="text-[26px] font-black tracking-[-0.5px] text-neutral-900 dark:text-white">
            Settings
          </Text>
        </View>

        <View className="gap-6">
          {/* ── Account ─────────────────────────────────────────────────────── */}
          {!authLoading && (
            <View>
              <SectionLabel>Account</SectionLabel>
              {isGuest ? (
                <Card>
                  <View className="px-4 py-4">
                    <Text className="mb-3 text-[15px] font-bold text-neutral-900 dark:text-white">Sign in to sync</Text>
                    {apple.isAppleSignInAvailable && (
                      <View className={`mb-2.5 ${apple.signingIn ? 'opacity-60' : ''}`} pointerEvents={apple.signingIn ? 'none' : 'auto'}>
                        <AppleSignInButton onPress={() => void apple.signIn()} />
                      </View>
                    )}
                    <GoogleSignInButton onPress={() => void signIn()} signingIn={signingIn} disabled={!isAuthAvailable} />
                    <AuthErrorNote
                      message={signInError ?? apple.error ?? (isAuthAvailable && !isGoogleSignInReady ? "Google Sign-In isn't set up for this build yet." : null)}
                      unavailable={!isAuthAvailable}
                    />
                  </View>
                </Card>
              ) : (
                <Card>
                  <Row>
                    {user?.photoURL ? (
                      <Image
                        source={{ uri: user.photoURL }}
                        accessibilityIgnoresInvertColors
                        className="h-10 w-10 shrink-0 rounded-full border border-neutral-100 dark:border-white/10"
                        style={{ width: 40, height: 40 }}
                      />
                    ) : (
                      <View className="h-10 w-10 shrink-0 rounded-full bg-neutral-200 dark:bg-neutral-700" />
                    )}
                    <View className="min-w-0 flex-1">
                      <Text className="truncate text-[15px] font-bold text-neutral-900 dark:text-white">{user?.displayName ?? 'User'}</Text>
                      <Text className="truncate text-[13px] text-neutral-500 dark:text-neutral-400">{user?.email}</Text>
                    </View>
                    <Button variant="ghost" size="sm" onPress={() => void handleLogout()} loading={busy}>
                      Sign out
                    </Button>
                  </Row>
                  <Divider />
                  <SyncRow />
                </Card>
              )}
            </View>
          )}

          {/* ── Appearance ──────────────────────────────────────────────────── */}
          <View>
            <SectionLabel>Appearance</SectionLabel>
            <Card>
              <Row>
                <RowIcon icon={theme === 'dark' ? IconMoon : IconSun} tone="text-neutral-500" />
                <Text className="flex-1 text-[14px] font-semibold text-neutral-800 dark:text-white">Theme</Text>
                <View className="flex-row rounded-xl border border-neutral-200 bg-neutral-50 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
                  {(['light', 'dark'] as ThemeMode[]).map((t) => (
                    <Pressable
                      key={t}
                      accessibilityRole="button"
                      accessibilityState={{ selected: theme === t }}
                      onPress={() => setAppTheme(t)}
                      className={`flex-row items-center gap-1.5 rounded-[9px] px-3 py-1.5 ${theme === t ? 'bg-neutral-900 dark:bg-white' : ''}`}
                    >
                      <Icon
                        icon={t === 'light' ? IconSun : IconMoon}
                        size={11}
                        strokeWidth={2}
                        className={theme === t ? 'text-white dark:text-neutral-900' : 'text-neutral-500 dark:text-neutral-400'}
                      />
                      <Text className={`text-[13px] font-semibold capitalize ${theme === t ? 'text-white dark:text-neutral-900' : 'text-neutral-500 dark:text-neutral-400'}`}>{t}</Text>
                    </Pressable>
                  ))}
                </View>
              </Row>
            </Card>
          </View>

          {/* ── Schedule ────────────────────────────────────────────────────── */}
          <View>
            <SectionLabel>Schedule</SectionLabel>
            <Card>
              <View className="gap-3 px-4 py-3.5">
                <View className="min-w-0">
                  <Text className={settingTitle}>Start of day</Text>
                </View>
                <Select
                  label="Start of day"
                  value={dayStartTime}
                  options={[{ value: '', label: 'Auto (first task)' }, ...DAY_START_OPTIONS]}
                  onChange={handleDayStartChange}
                  icon={IconClock}
                  muted={!dayStartTime}
                  className="w-full"
                />
              </View>

              <Divider />

              <View className="gap-3 px-4 py-3.5">
                <View className="min-w-0">
                  <Text className={settingTitle}>Sleep needed</Text>
                </View>
                <Select
                  label="Sleep needed"
                  value={schedule.preferences?.sleepHours != null ? String(schedule.preferences.sleepHours) : ''}
                  options={[{ value: '', label: 'Default (8h)' }, ...SLEEP_HOURS_OPTIONS]}
                  onChange={(v) => onUpdatePreferences?.({ sleepHours: v ? Number(v) : undefined })}
                  icon={IconMoon}
                  muted={schedule.preferences?.sleepHours == null}
                  className="w-full"
                />
              </View>

              <Divider />

              <View className="gap-3 px-4 py-3.5">
                <View className="min-w-0">
                  <Text className={settingTitle}>Tracking starts</Text>
                </View>
                <View className="w-full min-w-0 flex-row items-start gap-2">
                  <View className="min-w-0 flex-1">
                    <DateInput value={trackingStart} onChange={handleTrackingStartChange} max={localISODate(new Date())} placeholder="All history" />
                  </View>
                  <IconButton label="Use all history" size="lg" onPress={() => handleTrackingStartChange('')} disabled={!trackingStart}>
                    <Icon icon={IconX} size={18} strokeWidth={2.2} className={ICON_BUTTON_TONE.secondary} />
                  </IconButton>
                </View>
              </View>
            </Card>
          </View>

          {/* ── Reminders ───────────────────────────────────────────────────── */}
          <View>
            <SectionLabel>Time off</SectionLabel>
            <Card>
              <TimeOffRows schedule={schedule} setSchedule={setSchedule} />
            </Card>
          </View>

          <View>
            <SectionLabel>Reminders</SectionLabel>
            <Card>
              <RemindersRows />
            </Card>
          </View>

          {isHealthAvailable() ? (
            <View>
              <SectionLabel>Health</SectionLabel>
              <Card>
                <HealthRows />
              </Card>
            </View>
          ) : null}

          {Platform.OS === 'ios' ? (
            <View>
              <SectionLabel>Intelligence</SectionLabel>
              <Card>
                <OnDeviceAIRows />
              </Card>
            </View>
          ) : null}

          {/* ── Categories ──────────────────────────────────────────────────── */}
          <View>
            <SectionLabel>Categories</SectionLabel>
            <Card>
              <View className="px-4 py-3">
                <CategoryManager schedule={schedule} setSchedule={setSchedule} />
              </View>
            </Card>
          </View>

          {/* ── Data ────────────────────────────────────────────────────────── */}
          <View>
            <SectionLabel>Data</SectionLabel>
            <Card>
              <BackupRows schedule={schedule} onRestoreData={onRestoreData} />
            </Card>
          </View>

          {/* ── Delete ──────────────────────────────────────────────────────── */}
          <View>
            <SectionLabel>Delete</SectionLabel>
            <Card>
              <View className="px-4 py-3.5">
                {clearPhase === 'idle' && (
                  <View className="flex-row items-center gap-3">
                    <RowIcon icon={IconTrash} tone="text-rose-500" box="border-rose-100 bg-rose-50 dark:border-rose-500/20 dark:bg-rose-500/10" />
                    <Text className="flex-1 text-[14px] font-semibold text-neutral-800 dark:text-white">Clear all data</Text>
                    <Button
                      variant="destructiveSecondary"
                      size="sm"
                      onPress={() => {
                        haptic('light');
                        setClearConfirmOpen(true);
                      }}
                    >
                      Clear
                    </Button>
                  </View>
                )}
                {clearPhase === 'clearing' && (
                  <View className="flex-row items-center gap-3">
                    <ActivityIndicator size="small" />
                    <Text className="text-[14px] font-medium text-neutral-500">Clearing…</Text>
                  </View>
                )}
              </View>
              {!isGuest && (
                <>
                  <Divider />
                  <View className="px-4 py-3.5">
                    {deletePhase === 'idle' && (
                      <View className="flex-row items-center gap-3">
                        <RowIcon icon={IconUserX} tone="text-rose-500" box="border-rose-100 bg-rose-50 dark:border-rose-500/20 dark:bg-rose-500/10" />
                        <View className="min-w-0 flex-1">
                          <Text className="text-[14px] font-semibold text-neutral-800 dark:text-white">Delete account</Text>
                          <Text className="text-[13px] text-neutral-500 dark:text-neutral-400">Removes your data and your sign-in</Text>
                        </View>
                        <Button
                          variant="destructiveSecondary"
                          size="sm"
                          onPress={() => {
                            haptic('light');
                            setDeleteConfirmOpen(true);
                          }}
                        >
                          Delete
                        </Button>
                      </View>
                    )}
                    {deletePhase === 'deleting' && (
                      <View className="flex-row items-center gap-3">
                        <ActivityIndicator size="small" />
                        <Text className="text-[14px] font-medium text-neutral-500">Deleting account…</Text>
                      </View>
                    )}
                    {deleteError && (
                      <Text accessibilityRole="alert" className="mt-2 text-[13px] font-medium text-rose-600 dark:text-rose-400">
                        {deleteError}
                      </Text>
                    )}
                  </View>
                </>
              )}
            </Card>
          </View>

          <View className="items-center">
            <View className="flex-row flex-wrap justify-center">
              {LEGAL_LINKS.map((l) => (
                <Pressable
                  key={l.url}
                  accessibilityRole="link"
                  onPress={() => void Linking.openURL(l.url).catch(() => {})}
                  className="min-h-[44px] justify-center px-3 active:opacity-60"
                >
                  <Text className="text-[14px] font-semibold text-neutral-700 underline dark:text-neutral-200">{l.label}</Text>
                </Pressable>
              ))}
            </View>
            <Text className="text-center text-[12px] text-neutral-500 dark:text-neutral-400">PlanR · {versionLabel()}</Text>
          </View>
        </View>
      </View>

      <ConfirmSheet
        open={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        onConfirm={() => {
          setClearConfirmOpen(false);
          void handleClear();
        }}
        title={clearCopy.title}
        description={clearCopy.description}
        confirmLabel={clearCopy.confirmLabel}
      />
      <ConfirmSheet
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={() => {
          setDeleteConfirmOpen(false);
          void handleDeleteAccount();
        }}
        title="Delete your account?"
        description="Permanently deletes your plans, history, notes and backups from the cloud and from this device, and removes your sign-in. Other signed-in devices stop syncing. This can't be undone. Export a backup first if you might want your data later. You'll sign in once more to confirm it's you."
        confirmLabel="Delete account"
      />
    </View>
  );
}

export default SettingsView;
