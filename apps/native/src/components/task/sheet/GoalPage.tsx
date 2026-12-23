import { Pressable, View } from 'react-native';
import { IconCheck } from '@tabler/icons-react-native';
import type { GoalOption } from '@planr/core/lib/taskPlace';
import { haptic } from '../../../lib/haptics';
import { Icon } from '../../ui/Icon';
import { Text } from '../../ui/Text';
import { PageLabel, SheetPage } from './SheetPager';

interface GoalPageProps {
  options: GoalOption[];
  value: string;
  /** Picks one and goes back: one choice, one tap. */
  onPick: (value: string) => void;
  onBack: () => void;
}

/** A plan or routine that belongs to no goal: a task can still join it. */
const isLoose = (o: GoalOption) => !o.group && /^(plan|routine):/.test(o.value);

/** What a task is for. A goal's plans are offered only when it has several; what's in no goal comes last. */
export default function GoalPage({ options, value, onPick, onBack }: GoalPageProps) {
  const loose = options.filter(isLoose);
  return (
    <SheetPage title="Goal" leading="back" onLeading={onBack}>
      <OptionList options={options.filter((o) => !isLoose(o))} value={value} onPick={onPick} />
      {loose.length > 0 ? (
        <View>
          <PageLabel>Not in a goal</PageLabel>
          <OptionList options={loose} value={value} onPick={onPick} />
        </View>
      ) : null}
    </SheetPage>
  );
}

function OptionList({ options, value, onPick }: Pick<GoalPageProps, 'options' | 'value' | 'onPick'>) {
  return (
    <View>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityLabel={o.group ? `${o.label}, in ${o.group}` : o.label}
            accessibilityState={{ selected: on }}
            onPress={() => {
              haptic('light');
              onPick(o.value);
            }}
            className={`min-h-[56px] flex-row items-center gap-3 py-2 active:opacity-60 ${i > 0 ? 'border-t border-neutral-200 dark:border-white/[0.08]' : ''}`}
          >
            <View className="min-w-0 flex-1">
              <Text className={`text-[16px] text-neutral-900 dark:text-white ${on ? 'font-bold' : 'font-medium'}`}>{o.label}</Text>
              {o.group ? <Text numberOfLines={1} className="mt-0.5 text-[14px] text-neutral-600 dark:text-neutral-400">In {o.group}</Text> : null}
            </View>
            {on ? <Icon icon={IconCheck} size={20} strokeWidth={2.25} className="text-neutral-900 dark:text-white" /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}
