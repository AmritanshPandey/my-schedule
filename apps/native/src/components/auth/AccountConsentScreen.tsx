import { useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconCheck } from '@tabler/icons-react-native';
import { CONSENT_COPY, PRIVACY_POLICY_URL, TERMS_URL } from '@planr/core/lib/legal';
import { haptic } from '../../lib/haptics';
import Button from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

function Box({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => {
        haptic('light');
        onChange(!checked);
      }}
      className="min-h-[44px] flex-row items-start gap-3 rounded-[22px] bg-white px-4 py-3.5 dark:bg-white/[0.06]"
    >
      <View
        className={`mt-0.5 h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 ${
          checked ? 'border-[#008236] bg-[#008236] dark:border-[#2FD46E] dark:bg-[#2FD46E]' : 'border-neutral-500 dark:border-neutral-400'
        }`}
      >
        {checked ? <Icon icon={IconCheck} size={16} strokeWidth={3} className="text-white dark:text-neutral-950" /> : null}
      </View>
      <Text className="flex-1 text-[16px] leading-relaxed text-neutral-800 dark:text-neutral-100">{children}</Text>
    </Pressable>
  );
}

function PageLink({ label, url }: { label: string; url: string }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(url).catch(() => {})} className="min-h-[44px] justify-center active:opacity-60">
      <Text className="text-[14px] font-semibold text-neutral-900 underline dark:text-white">{label}</Text>
    </Pressable>
  );
}

/**
 * What people agree to before anything syncs. Shown in place of the app, not
 * over it: iOS drops a modal presented while another one is up (modalTurn.ts),
 * and this must not be missed. Both boxes start empty, because EU law doesn't
 * count a pre-ticked box as consent.
 */
export default function AccountConsentScreen({ onAgree, onDecline }: { onAgree: () => void; onDecline: () => void }) {
  const insets = useSafeAreaInsets();
  const [terms, setTerms] = useState(false);
  const [health, setHealth] = useState(false);

  return (
    <View className="flex-1 bg-[#F0F3F2] dark:bg-[#060807]" style={{ paddingTop: insets.top, paddingBottom: Math.max(20, insets.bottom + 8) }}>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 40, paddingBottom: 20 }}>
        <Text accessibilityRole="header" className="text-[24px] font-bold text-neutral-900 dark:text-white">Before your plans sync</Text>
        <Text className="mt-2 text-[16px] leading-relaxed text-neutral-600 dark:text-neutral-300">{CONSENT_COPY.signInBody}</Text>
        <View className="mt-6 gap-3">
          <Box checked={terms} onChange={setTerms}>{CONSENT_COPY.terms}</Box>
          <Box checked={health} onChange={setHealth}>{CONSENT_COPY.health}</Box>
        </View>
        <Text className="mt-4 text-[14px] leading-relaxed text-neutral-600 dark:text-neutral-300">{CONSENT_COPY.withdraw}</Text>
        <View className="mt-1 flex-row gap-6">
          <PageLink label="Terms of use" url={TERMS_URL} />
          <PageLink label="Privacy policy" url={PRIVACY_POLICY_URL} />
        </View>
      </ScrollView>
      <View className="flex-row gap-3 px-5">
        <Button variant="secondary" size="lg" onPress={onDecline} className="flex-1">Sign out</Button>
        <Button size="lg" onPress={onAgree} disabled={!terms || !health} className="flex-1">Agree and sync</Button>
      </View>
    </View>
  );
}
