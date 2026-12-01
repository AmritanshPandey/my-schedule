import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconChevronDown, IconPlus } from '@tabler/icons-react-native';
import { accentStyles } from '@planr/core/lib/colorSystem';
import type { Plan, TaskCategory } from '@planr/core/lib/scheduleTypes';
import type { TaskDraft } from '@planr/core/lib/taskDraft/index';
import { iconGlyph } from '../../SectionIcons';
import Button from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import Select from '../../ui/Select';
import { Text } from '../../ui/Text';
import { PageLabel, SheetPage } from './SheetPager';

const TILE = 'min-h-[76px] items-center justify-center gap-1.5 rounded-2xl border px-2 py-3';
const TILE_OFF = 'border-neutral-200/70 bg-white dark:border-white/[0.07] dark:bg-white/[0.04]';
const TILE_ON = 'border-neutral-900 bg-white dark:border-white dark:bg-white/[0.08]';

interface PlanCategoryPageProps {
  draft: TaskDraft;
  plans: Plan[];
  categories: TaskCategory[];
  /** Opens the category editor; `select` picks the new category on this page. */
  onNewCategory: (select: (id: string) => void) => void;
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
}

/**
 * Plan dropdown (with "No plan") and the category grid, plus "+ New". Works
 * on a local copy until Save. Commitments carry no identity and never open it.
 */
export default function PlanCategoryPage({ draft, plans, categories, onNewCategory, onCommit, onBack }: PlanCategoryPageProps) {
  const [planId, setPlanId] = useState(draft.planId);
  const [categoryId, setCategoryId] = useState(draft.categoryId);
  const planOptions = [{ value: '', label: 'No plan' }, ...plans.map((p) => ({ value: p.id, label: p.title }))];

  return (
    <SheetPage
      title="Plan & category"
      leading="back"
      onLeading={onBack}
      footer={
        <Button testID="page-save" size="lg" fullWidth onPress={() => onCommit({ ...draft, planId, categoryId })}>
          Save
        </Button>
      }
    >
      <View>
        <PageLabel>Plan</PageLabel>
        <Select label="Plan" value={plans.some((p) => p.id === planId) ? planId : ''} options={planOptions} onChange={setPlanId} icon={IconChevronDown} className="h-12 pl-4" />
      </View>

      <View>
        <PageLabel>Category</PageLabel>
        <View accessibilityRole="radiogroup" accessibilityLabel="Category" className="-mx-1 flex-row flex-wrap">
          {categories.map((c) => {
            const active = c.id === categoryId;
            return (
              <View key={c.id} className="w-1/3 p-1">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={c.title}
                  accessibilityState={{ selected: active }}
                  // Tapping the chosen one again clears it: a category is optional.
                  onPress={() => setCategoryId(active ? '' : c.id)}
                  className={`${TILE} ${active ? TILE_ON : TILE_OFF}`}
                >
                  <Icon icon={iconGlyph(c.icon)} size={22} strokeWidth={1.9} className={accentStyles(c.color).icon} />
                  <Text numberOfLines={2} className="text-center text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
                    {c.title}
                  </Text>
                </Pressable>
              </View>
            );
          })}
          <View className="w-1/3 p-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New category"
              onPress={() => onNewCategory(setCategoryId)}
              className={`${TILE} border-dashed border-neutral-300 dark:border-white/20`}
            >
              <Icon icon={IconPlus} size={22} strokeWidth={2} className="text-neutral-800 dark:text-neutral-100" />
              <Text className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">New</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </SheetPage>
  );
}
