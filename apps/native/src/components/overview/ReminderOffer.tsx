import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { REMINDER_OFFER_KEY, REMINDER_OFFER_TEXT, REMINDER_OFFER_TITLE } from '@planr/core/lib/reminders';
import { haptic } from '../../lib/haptics';
import { getReminderSettings, notificationSupport, requestNotificationPermission, setReminderSettings } from '../../lib/reminders';
import { storage } from '../../storage/mmkv';
import Button from '../ui/Button';
import { Text } from '../ui/Text';

/**
 * Native twin of components/overview/ReminderOffer.tsx: offered once, when the
 * day's list is finished. The OS delivers these with the app closed, so no
 * account is needed.
 */
export default function ReminderOffer() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (storage.getString(REMINDER_OFFER_KEY) === '1' || getReminderSettings().enabled) return;
    let cancelled = false;
    void notificationSupport().then((support) => {
      if (!cancelled) setOpen(support === 'granted' || support === 'default');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!open) return null;

  const close = () => {
    setOpen(false);
    storage.set(REMINDER_OFFER_KEY, '1');
  };
  const turnOn = async () => {
    const permission = await requestNotificationPermission();
    setReminderSettings({ enabled: permission === 'granted' });
    close();
  };

  return (
    <View testID="reminder-offer" className="rounded-[26px] bg-white p-5 dark:bg-neutral-900">
      <Text accessibilityRole="header" className="text-[18px] font-semibold text-neutral-950 dark:text-white">{REMINDER_OFFER_TITLE}</Text>
      <Text className="mt-1 text-[15px] font-medium text-neutral-600 dark:text-neutral-400">{REMINDER_OFFER_TEXT}</Text>
      <View className="mt-4 flex-row flex-wrap gap-2">
        <Button variant="secondary" size="md" className="min-h-[44px]" onPress={() => { haptic('light'); void turnOn(); }}>Turn on reminders</Button>
        <Button variant="ghost" size="md" className="min-h-[44px]" onPress={() => { haptic('light'); close(); }}>Not now</Button>
      </View>
    </View>
  );
}
