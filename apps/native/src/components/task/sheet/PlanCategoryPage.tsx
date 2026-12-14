import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconChevronDown, IconPlus } from '@tabler/icons-react-native';
import { accentStyles } from '@planr/core/lib/colorSystem';
import type { Plan, TaskCategory } from '@planr/core/lib/scheduleTypes';
import type { TaskDraft } from '@planr/core/lib/taskDraft/index';
import { childrenOf, groupOf, topLevelCategories } from '@planr/core/lib/taskCategories';
import { iconGlyph } from '../../SectionIcons';
import ActionBar from '../../ui/ActionBar';
import { Icon } from '../../ui/Icon';
import Select from '../../ui/Select';
import { Text } from '../../ui/Text';
import { PageLabel, SheetPage } from './SheetPager';

const TILE = 'min-h-[76px] items-center justify-center gap-1.5 rounded-2xl border px-2 py-3';
const TILE_OFF = 'border-neutral-200/70 bg-white dark:border-white/[0.07] dark:bg-white/[0.04]';
const PILL = 'min-h-11 flex-row items-center gap-2 rounded-full border px-4';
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
 * Plan dropdown and the category grid, plus "+ New". Works on a local copy
 * until Save. A commitment has no plan, so it gets the category grid alone.
 */
export default function PlanCategoryPage({ draft, plans, categories, onNewCategory, onCommit, onBack }: PlanCategoryPageProps) {
  const categoryOnly = draft.taskType === 'commitment';
  // A plan is optional: "No plan" is a real choice, and the one a deleted plan falls back to.
  const [planId, setPlanId] = useState(plans.some((p) => p.id === draft.planId) ? draft.planId : '');
  const [categoryId, setCategoryId] = useState(draft.categoryId);
  // The stored id is the type when one is picked, else the group; the page shows both.
  const resolved = categoryId ? groupOf(categories, categoryId) : null;
  const groupId = resolved?.group.id ?? '';
  const typeId = resolved?.type?.id ?? '';
  const types = groupId ? childrenOf(categories, groupId) : [];
  const planOptions = [{ value: '', label: 'No plan' }, ...plans.map((p) => ({ value: p.id, label: p.title }))];

  return (
    <SheetPage
      title={categoryOnly ? 'Category' : 'Plan & category'}
      leading="back"
      onLeading={onBack}
      footer={
        <ActionBar primary={{ label: 'Save', testID: 'page-save', onPress: () => onCommit({ ...draft, planId: categoryOnly ? draft.planId : planId, categoryId }) }} />
      }
    >
      {!categoryOnly ? (
        <View>
          <PageLabel>Plan</PageLabel>
          <Select label="Plan" value={planId} options={planOptions} onChange={setPlanId} icon={IconChevronDown} className="h-12 pl-4" />
        </View>
      ) : null}

      <View>
        <PageLabel>Category</PageLabel>
        <View accessibilityRole="radiogroup" accessibilityLabel="Category" className="-mx-1 flex-row flex-wrap">
          {topLevelCategories(categories).map((c) => {
            const active = c.id === groupId;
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
        {resolved && types.length > 0 ? (
          <View className="mt-5">
            <PageLabel>{`Type (${resolved.group.title})`}</PageLabel>
            <View accessibilityRole="radiogroup" accessibilityLabel={`Type (${resolved.group.title})`} className="flex-row flex-wrap gap-2">
              {types.map((t) => {
                const on = t.id === typeId;
                return (
                  <Pressable
                    key={t.id}
                    accessibilityRole="button"
                    accessibilityLabel={t.title}
                    accessibilityState={{ selected: on }}
                    // Tapping the chosen type again falls back to the group itself.
                    onPress={() => setCategoryId(on ? groupId : t.id)}
                    className={`${PILL} ${on ? TILE_ON : TILE_OFF}`}
                  >
                    <Icon icon={iconGlyph(t.icon)} size={18} strokeWidth={1.9} className={accentStyles(t.color).icon} />
                    <Text className="text-[14px] font-semibold text-neutral-800 dark:text-neutral-100">{t.title}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>
    </SheetPage>
  );
}
