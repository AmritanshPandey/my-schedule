import { View } from 'react-native';
import { IconSparkles } from '@tabler/icons-react-native';
import { accentStyles } from '@planr/core/lib/colorSystem';
import type { Chip } from '@planr/core/lib/taskDraft/index';
import { iconGlyph } from '../../SectionIcons';
import { Icon } from '../../ui/Icon';
import { Text } from '../../ui/Text';

/**
 * A row card's summary: small display-only tags (DESIGN.md "Chips": display
 * tags may stay smaller than choice chips). A category chip carries its own
 * colour and icon; a guessed value carries a sparkle so it reads as a
 * suggestion, not something the user set.
 */
export default function ChipList({ chips }: { chips: Chip[] }) {
  if (chips.length === 0) return null;
  return (
    <View className="mt-1.5 flex-row flex-wrap gap-1.5">
      {chips.map((chip, i) => {
        const accent = chip.tone === 'category' && chip.color ? accentStyles(chip.color) : null;
        const glyph = chip.tone === 'category' && chip.icon ? iconGlyph(chip.icon) : null;
        return (
          <View
            key={`${chip.label}-${i}`}
            accessibilityLabel={chip.guessed ? `${chip.label} (suggested)` : chip.label}
            accessible
            className={`h-7 max-w-full flex-row items-center gap-1 rounded-full border px-2.5 ${
              accent ? `${accent.border} ${accent.tint}` : 'border-neutral-300 dark:border-white/15'
            }`}
          >
            {glyph && accent ? <Icon icon={glyph} size={13} strokeWidth={2} className={accent.icon} /> : null}
            <Text numberOfLines={1} className={`shrink text-[12px] font-semibold tabular-nums ${accent ? accent.text : 'text-neutral-700 dark:text-neutral-200'}`}>
              {chip.label}
            </Text>
            {chip.guessed ? <Icon icon={IconSparkles} size={12} strokeWidth={2} className="text-emerald-700 dark:text-emerald-300" /> : null}
          </View>
        );
      })}
    </View>
  );
}
