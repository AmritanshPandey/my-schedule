import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { CategoryKind, CustomTaskField, SubtaskFieldKey, TaskCategory, TaskFieldKind } from '@planr/core/lib/scheduleTypes';
import { customFieldsFrom, inferFieldKind, subtaskFieldsFor, SUBTASK_FIELDS, TASK_FIELD_KINDS, TASK_FIELD_TEMPLATES } from '@planr/core/lib/taskFields';
import CustomFieldsEditor, { fromFieldDrafts, toFieldDrafts, type CustomFieldDraft } from './CustomFieldsEditor';
import Select from '../ui/Select';
import { IconChevronDown } from '@tabler/icons-react-native';
import { ChipRow, ChoiceChip } from '../ui/FormChips';
import { colorFromIcon, type AccentColor } from '@planr/core/lib/colorSystem';
import { canBeParent, childrenOf, defaultCategoryTitle } from '@planr/core/lib/taskCategories';
import { SECTION_ICONS } from '../SectionIcons';
import BottomSheet from '../ui/BottomSheet';
import SheetHeader from '../ui/SheetHeader';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { iconPickerClass, PlanColorPicker } from '../plan/planFormShared';
import { typography } from '../ui/Typography';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

export const CATEGORY_TITLE_MAX = 24;

export interface CategoryDraft {
  title: string;
  icon: string;
  color: AccentColor;
  kind: CategoryKind;
  /** Which task fields the category's tasks get; undefined = suggested from title/icon. */
  fieldKind?: TaskFieldKind | 'none' | 'custom';
  /** The person's own fields; kept even while a built-in set is chosen. */
  customFields?: CustomTaskField[];
  /** The group this is filed under; undefined = top level. Always present so an edit can clear it. */
  parentId?: string;
  /** The subtask blocks its rows show; undefined = the defaults. Always present so an edit leaves it untouched. */
  subtaskFields?: SubtaskFieldKey[];
}

// Six equal, square tiles per row: each row's tiles share its width, so no measuring and no stray wrap.
const ICON_COLUMNS = 6;
const ICON_ROWS = Array.from({ length: Math.ceil(SECTION_ICONS.length / ICON_COLUMNS) }, (_, i) => SECTION_ICONS.slice(i * ICON_COLUMNS, (i + 1) * ICON_COLUMNS));

const KIND_OPTIONS: Array<{ value: CategoryKind; label: string; hint: string }> = [
  { value: 'active', label: 'Active', hint: 'Work, training, errands — effort that fills your day.' },
  { value: 'rest', label: 'Rest', hint: 'Deliberate recovery. Counts as time spent, never as work.' },
  { value: 'sleep', label: 'Sleep', hint: 'Sets the waking day. Kept out of the active budget entirely.' },
];

/** Native port of components/category/CategorySheet.tsx — create or edit one category. */
export default function CategorySheet({
  open,
  category,
  categories,
  onClose,
  onSave,
}: {
  open: boolean;
  category: TaskCategory | null;
  /** Every category, for the "Group under" picker. Omit to hide the picker. */
  categories?: readonly TaskCategory[];
  onClose: () => void;
  onSave: (draft: CategoryDraft) => void;
}) {
  const [title, setTitle] = useState('');
  const [icon, setIcon] = useState('star');
  const [color, setColor] = useState<AccentColor>('cyan');
  const [colorTouched, setColorTouched] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);
  const [kind, setKind] = useState<CategoryKind>('active');
  const [parentId, setParentId] = useState('');
  // 'auto' = follow what the title/icon suggest; stored as no fieldKind.
  const [fieldKind, setFieldKind] = useState<TaskFieldKind | 'none' | 'custom' | 'auto'>('auto');
  const [customFields, setCustomFields] = useState<CustomFieldDraft[]>([]);
  // Undefined until a toggle is changed: the list then follows the defaults for the title and icon.
  const [subtaskFields, setSubtaskFields] = useState<SubtaskFieldKey[] | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    if (category) {
      setTitle(category.title);
      setIcon(category.icon);
      setColor(category.color);
      setKind(category.kind ?? 'active');
      setParentId(category.parentId ?? '');
      setFieldKind(category.fieldKind ?? 'auto');
      setCustomFields(toFieldDrafts(category.customFields));
      setSubtaskFields(category.subtaskFields ? [...category.subtaskFields] : undefined);
      setColorTouched(true);
      setTitleTouched(true);
    } else {
      setTitle('');
      setIcon('star');
      setColor(colorFromIcon('star'));
      setKind('active');
      setParentId('');
      setFieldKind('auto');
      setCustomFields([]);
      setSubtaskFields(undefined);
      setColorTouched(false);
      setTitleTouched(false);
    }
  }, [open, category]);

  function handleSelectIcon(name: string) {
    setIcon(name);
    if (name === 'sleep' && kind === 'active') setKind('sleep');
    if (!colorTouched) setColor(colorFromIcon(name));
    if (!titleTouched) setTitle(defaultCategoryTitle(name));
  }

  // One level only: a category with types under it is itself a group, and a
  // group can't be a type; candidates are the top-level categories otherwise.
  const hasTypes = category ? childrenOf(categories ?? [], category.id).length > 0 : false;
  const parentOptions = (categories ?? []).filter((c) => canBeParent(categories ?? [], c.id, category?.id ?? ''));

  const trimmed = title.trim();
  const canSave = trimmed.length > 0;

  const shownSubtaskFields = subtaskFields ?? subtaskFieldsFor({ title: trimmed, icon, fieldKind: fieldKind === 'auto' ? undefined : fieldKind, customFields: undefined });
  function toggleSubtaskField(key: SubtaskFieldKey) {
    const on = new Set(shownSubtaskFields);
    if (on.has(key)) {
      on.delete(key);
      // Progression raises sets & reps, so it can't outlive them.
      if (key === 'setsReps') on.delete('progression');
    } else {
      on.add(key);
    }
    setSubtaskFields(SUBTASK_FIELDS.map((f) => f.key).filter((k) => on.has(k)));
  }

  return (
    <BottomSheet open={open} onClose={onClose}>
      <View className="px-5 pb-8 pt-2">
        <SheetHeader eyebrow="Category" title={category ? 'Edit category' : 'New category'} onClose={onClose} />
        <View className="mt-5 gap-5">
          <Text className="text-[12px] text-neutral-500 dark:text-neutral-400">Every task in this category shares its icon and colour.</Text>
          <Input
            label="Title"
            value={title}
            maxLength={CATEGORY_TITLE_MAX}
            onChangeText={(v) => {
              setTitle(v);
              setTitleTouched(true);
            }}
            placeholder="Deep work"
            autoComplete="off"
            returnKeyType="done"
            accessibilityLabel="Category title"
          />

          <View>
            <Text className={`mb-2 ${typography.eyebrow}`}>Icon</Text>
            <View className="gap-2">
              {ICON_ROWS.map((row, r) => (
                <View key={r} className="flex-row gap-2">
                  {Array.from({ length: ICON_COLUMNS }, (_, c) => {
                    const entry = row[c];
                    if (!entry) return <View key={c} className="flex-1" />;
                    const { name, label, icon: glyph } = entry;
                    const cls = iconPickerClass(icon === name);
                    return (
                      <Pressable
                        key={name}
                        accessibilityRole="button"
                        accessibilityLabel={label}
                        accessibilityState={{ selected: icon === name }}
                        onPress={() => handleSelectIcon(name)}
                        className={`${cls.box} flex-1`}
                        style={{ aspectRatio: 1, minHeight: 44 }}
                      >
                        <Icon icon={glyph} size={18} strokeWidth={1.9} className={cls.icon} />
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>

          <PlanColorPicker
            value={color}
            onChange={(next) => {
              setColor(next);
              setColorTouched(true);
            }}
          />

          {categories ? (
            <View>
              <Text className={`mb-2 ${typography.eyebrow}`}>Group under</Text>
              {hasTypes ? (
                <Text className="text-[12px] text-neutral-500 dark:text-neutral-400">Has types under it, so it can't go under another group.</Text>
              ) : (
                <Select
                  label="Group under"
                  value={parentOptions.some((c) => c.id === parentId) ? parentId : ''}
                  options={[{ value: '', label: 'None' }, ...parentOptions.map((c) => ({ value: c.id, label: c.title }))]}
                  onChange={setParentId}
                  icon={IconChevronDown}
                />
              )}
            </View>
          ) : null}

          <View>
            <Text className={`mb-2 ${typography.eyebrow}`}>Counts as</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="Counts as" className="flex-row gap-2">
              {KIND_OPTIONS.map((option) => {
                const active = kind === option.value;
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => setKind(option.value)}
                    className={`flex-1 items-center rounded-xl border px-3 py-2 ${
                      active ? 'border-neutral-900 bg-neutral-900 dark:border-white dark:bg-white' : 'border-neutral-200 dark:border-white/[0.12]'
                    }`}
                  >
                    <Text className={`text-[13px] font-bold ${active ? 'text-white dark:text-neutral-900' : 'text-neutral-600 dark:text-neutral-300'}`}>{option.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text className="mt-2 text-[12px] text-neutral-500 dark:text-neutral-400">{KIND_OPTIONS.find((o) => o.value === kind)?.hint}</Text>
          </View>

          {(() => {
            const suggested = inferFieldKind({ title: trimmed, icon });
            const effective = fieldKind === 'auto' ? suggested : fieldKind === 'none' || fieldKind === 'custom' ? null : fieldKind;
            const template = effective ? TASK_FIELD_TEMPLATES[effective] : null;
            // Going custom for the first time starts from the set already
            // showing, and tasks keep the values they hold (same keys).
            const goCustom = () => {
              if (customFields.length === 0) setCustomFields(toFieldDrafts(customFieldsFrom(template)));
              setFieldKind('custom');
            };
            return (
              <View>
                <ChipRow label="Task fields">
                  <ChoiceChip
                    active={fieldKind === 'auto'}
                    label={suggested ? `Suggested: ${TASK_FIELD_TEMPLATES[suggested].label}` : 'Suggested: none'}
                    onPress={() => setFieldKind('auto')}
                  />
                  {TASK_FIELD_KINDS.map((k) => (
                    <ChoiceChip key={k} active={fieldKind === k} label={TASK_FIELD_TEMPLATES[k].label} onPress={() => setFieldKind(k)} />
                  ))}
                  <ChoiceChip active={fieldKind === 'custom'} label="Custom" onPress={goCustom} />
                  <ChoiceChip active={fieldKind === 'none'} label="None" onPress={() => setFieldKind('none')} />
                </ChipRow>
                {fieldKind === 'custom' ? (
                  <View className="mt-3">
                    <CustomFieldsEditor fields={customFields} onChange={setCustomFields} />
                  </View>
                ) : (
                  <Text className="mt-2 text-[12px] text-neutral-500 dark:text-neutral-400">
                    {template ? `Tasks get: ${template.fields.map((f) => f.label).join(', ')}.` : 'Tasks get no extra fields.'}
                  </Text>
                )}
              </View>
            );
          })()}

          <View>
            <Text className={`mb-1 ${typography.eyebrow}`}>Subtask fields</Text>
            <Text className="mb-2 text-[12px] text-neutral-500 dark:text-neutral-400">What a subtask row asks for here. Any subtask can still add the rest.</Text>
            <View accessibilityLabel="Subtask fields" className="overflow-hidden rounded-xl border border-neutral-200 dark:border-white/10">
              {SUBTASK_FIELDS.map(({ key, label }, i) => {
                const on = shownSubtaskFields.includes(key);
                const blocked = key === 'progression' && !shownSubtaskFields.includes('setsReps');
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="switch"
                    accessibilityLabel={label}
                    accessibilityHint={blocked ? 'Needs Sets & reps' : undefined}
                    accessibilityState={{ checked: on && !blocked, disabled: blocked }}
                    disabled={blocked}
                    onPress={() => toggleSubtaskField(key)}
                    className={`min-h-11 flex-row items-center justify-between gap-3 px-3 py-2 ${i > 0 ? 'border-t border-neutral-200 dark:border-white/[0.08]' : ''}`}
                  >
                    <View className="min-w-0 flex-1">
                      <Text className={`text-[14px] font-semibold ${blocked ? 'text-neutral-500 dark:text-neutral-400' : 'text-neutral-900 dark:text-white'}`}>{label}</Text>
                      {blocked ? <Text className="text-[12px] text-neutral-500 dark:text-neutral-400">Needs Sets & reps</Text> : null}
                    </View>
                    <View
                      className={`relative h-[26px] w-[44px] shrink-0 rounded-full ${blocked ? 'opacity-40' : ''} ${on && !blocked ? 'bg-[#00A63E]' : 'bg-neutral-200 dark:bg-white/[0.12]'}`}
                    >
                      <View className={`absolute top-[3px] h-5 w-5 rounded-full bg-white ${on && !blocked ? 'left-[21px]' : 'left-[3px]'}`} />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Button
            variant="primary"
            className="w-full"
            disabled={!canSave}
            onPress={() => {
              if (!canSave) return;
              const saved = fromFieldDrafts(customFields);
              onSave({ title: trimmed, icon, color, kind, parentId: parentId && parentOptions.some((c) => c.id === parentId) ? parentId : undefined, fieldKind: fieldKind === 'auto' ? undefined : fieldKind, subtaskFields, customFields: saved.length > 0 ? saved : undefined });
            }}
          >
            {category ? 'Save category' : 'Create category'}
          </Button>
        </View>
      </View>
    </BottomSheet>
  );
}
