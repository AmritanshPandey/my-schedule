import { useEffect, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, findNodeHandle, Keyboard, Pressable, View } from 'react-native';
import { IconBell, IconChevronDown, IconChevronUp, IconCopyPlus, IconListCheck, IconListDetails, IconTag, IconTargetArrow, IconTrash } from '@tabler/icons-react-native';
import type { TaskTypeValue } from '@planr/core/lib/scheduleTypes';
import type { Chip, SheetOption } from '@planr/core/lib/taskDraft/index';
import ActionBar from '../../ui/ActionBar';
import Input from '../../ui/Input';
import SegmentedControl from '../../ui/SegmentedControl';
import { Icon, type TablerIcon } from '../../ui/Icon';
import Toggle from '../../ui/Toggle';
import { Text, type TextInputRef } from '../../ui/Text';
import RowCard from './RowCard';
import { SheetPage } from './SheetPager';

export type SubPage = 'goal' | 'category' | 'schedule' | 'details' | 'subtasks' | 'more';

const SCOPE_OPTIONS = [
  { value: 'all', label: 'All days' },
  { value: 'occurrence', label: 'This day only' },
] as const satisfies readonly { value: 'all' | 'occurrence'; label: string }[];

export interface MainPageRows {
  goal: Chip[];
  category: Chip[];
  /** null when the category has no fields (no Details row). */
  details: Chip[] | null;
  subtasks: Chip[];
  more: Chip[];
}

interface MainPageProps {
  mode: 'create' | 'edit';
  taskType: TaskTypeValue;
  onTypeChange: (type: TaskTypeValue) => void;
  /** The title field is uncontrolled: it is handed its text only on mount (and when `titleKey` changes). */
  titleKey: number;
  titleInitial: string;
  titleRef: RefObject<TextInputRef | null>;
  onTitleChange: (title: string) => void;
  /** Return, with the text the field holds: it can be ahead of the last onTitleChange. */
  onTitleEnter: (text: string) => void;
  /** Under the title: the typed-timing chip, the existing-block offer, the guess note. */
  titleExtras?: ReactNode;
  /** Edit of a dated occurrence: "All days" / "This day only". */
  scope?: {
    value: 'all' | 'occurrence';
    onChange: (scope: 'all' | 'occurrence') => void;
    note?: ReactNode;
  };
  /** In "This day only", what a single date can change, in place of the rows. */
  occurrenceFields?: ReactNode;
  /** The day, the time and how it repeats. */
  when: ReactNode;
  rows: MainPageRows;
  /** The options that hold something: they show without opening More options. */
  shown: ReadonlySet<SheetOption>;
  /** What the category calls its steps ("Exercises"). */
  stepsTitle: string;
  onOpen: (page: SubPage) => void;
  /** The page just popped back from: its row (or button) gets focus again. */
  returnFocusTo?: SubPage | 'addTimes' | null;
  optionsOpen: boolean;
  onOptionsOpen: (open: boolean) => void;
  hints?: ReactNode;
  saveLabel: string;
  canSave: boolean;
  saveHint: string | null;
  onSave: () => void;
  onFocusMissing: () => void;
  onAddTimes?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}

/** The sheet's first page: a name and when it happens. Everything else waits behind More options, unless it is already set. */
export default function MainPage(p: MainPageProps) {
  const isCommitment = p.taskType === 'commitment';
  const inOccurrence = p.scope?.value === 'occurrence';
  const rowRefs = useRef<Partial<Record<SubPage | 'addTimes', ComponentRef<typeof View> | null>>>({});
  const bind = (key: SubPage | 'addTimes') => (el: ComponentRef<typeof View> | null) => {
    rowRefs.current[key] = el;
  };

  // Back from a sub-page: screen-reader focus returns to the row that opened it (WCAG 2.4.3).
  useEffect(() => {
    if (!p.returnFocusTo) return undefined;
    const t = setTimeout(() => {
      const el = rowRefs.current[p.returnFocusTo!];
      const node = el ? findNodeHandle(el) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 250);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const footer = (
    <>
      {p.saveHint ? (
        <Pressable accessibilityRole="button" accessibilityLiveRegion="polite" onPress={p.onFocusMissing} className="min-h-[24px] w-full items-center justify-center">
          <Text className="text-center text-[14px] font-medium text-neutral-600 dark:text-neutral-400">{p.saveHint}</Text>
        </Pressable>
      ) : null}
      {/* Not `disabled`: a tap on the unready button takes you to what's missing. */}
      <ActionBar
        primary={{ label: p.saveLabel, testID: 'task-save', unready: !p.canSave, onPress: p.canSave ? p.onSave : p.onFocusMissing }}
        actions={[
          p.onAddTimes && { label: 'Add days or times', icon: IconCopyPlus, onPress: p.onAddTimes, ref: bind('addTimes') },
          p.onDelete && { label: 'Delete task', icon: IconTrash, onPress: p.onDelete, destructive: true },
        ]}
      />
    </>
  );

  const open = p.optionsOpen;
  const options = (
    [
      !isCommitment && { key: 'goal', icon: IconTargetArrow, title: 'Goal', subtitle: 'What this is for', chips: p.rows.goal },
      { key: 'category', icon: IconTag, title: 'Category', subtitle: 'Color, icon and extra fields', chips: p.rows.category },
      !isCommitment && p.rows.details && { key: 'details', icon: IconListDetails, title: 'Details', subtitle: "Fill in this category's fields", chips: p.rows.details },
      !isCommitment && { key: 'steps', page: 'subtasks', icon: IconListCheck, title: p.stepsTitle, subtitle: 'Break it into smaller steps', chips: p.rows.subtasks },
      {
        key: 'more',
        icon: IconBell,
        title: isCommitment ? 'Note and reminder' : 'Note, reminder and streak',
        subtitle: isCommitment ? 'Context, and a nudge before it starts' : 'Context, a nudge, and days in a row',
        chips: p.rows.more,
      },
    ] as (false | null | { key: Exclude<SheetOption, 'hold'>; page?: SubPage; icon: TablerIcon; title: string; subtitle: string; chips: Chip[] })[]
  ).filter((o) => !!o);
  const holdShown = open || p.shown.has('hold');
  const canExpand = !p.shown.has('hold') || options.some((o) => !p.shown.has(o.key));
  const rows = options
    .filter((o) => open || p.shown.has(o.key))
    .map((o) => {
      const page = (o.page ?? o.key) as SubPage;
      return (
        <RowCard
          key={o.key}
          ref={bind(page)}
          testID={`row-${page}`}
          icon={<Icon icon={o.icon} size={22} strokeWidth={1.9} className="text-neutral-800 dark:text-neutral-200" />}
          title={o.title}
          subtitle={o.subtitle}
          chips={o.chips}
          onPress={() => p.onOpen(page)}
        />
      );
    });

  return (
    <SheetPage title={p.mode === 'create' ? 'New task' : 'Edit task'} eyebrow={p.mode === 'create' ? 'Add' : 'Edit'} leading="close" onLeading={p.onClose} footer={footer}>
      {p.scope ? (
        <View>
          <SegmentedControl ariaLabel="Apply changes to" options={SCOPE_OPTIONS} value={p.scope.value} onChange={p.scope.onChange} />
          {p.scope.note}
        </View>
      ) : null}

      <View>
        {/* Uncontrolled: handed its text only when the sheet sets it (see TaskSheet). */}
        <Input
          key={p.titleKey}
          ref={p.titleRef}
          defaultValue={p.titleInitial}
          onChangeText={p.onTitleChange}
          onSubmitEditing={(e) => p.onTitleEnter(e.nativeEvent.text)}
          placeholder="What are you working on?"
          autoComplete="off"
          returnKeyType="done"
          accessibilityLabel="Task name"
          className="h-12"
        />
        {p.titleExtras}
      </View>

      {inOccurrence ? (
        p.occurrenceFields
      ) : (
        <>
          {p.when}
          {rows.length > 0 || holdShown ? (
            <View className="gap-3">
              {rows}
              {holdShown ? (
                <View className="min-h-[56px] flex-row items-center justify-between gap-3 px-1">
                  <View className="min-w-0 flex-1">
                    <Text className="text-[16px] font-semibold text-neutral-900 dark:text-white">Just hold this time</Text>
                    <Text className="text-[14px] leading-snug text-neutral-600 dark:text-neutral-400">Keeps it free, like a commute. Never checked off or counted.</Text>
                  </View>
                  <Toggle on={isCommitment} onChange={(on) => p.onTypeChange(on ? 'commitment' : 'task')} label="Just hold this time" />
                </View>
              ) : null}
            </View>
          ) : null}
          {canExpand ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={open ? 'Fewer options' : 'More options'}
              onPress={() => {
                Keyboard.dismiss();
                p.onOptionsOpen(!open);
              }}
              className="-mt-2 min-h-11 flex-row items-center gap-1.5 self-start px-1 active:opacity-60"
            >
              <Text className="text-[14px] font-semibold text-neutral-700 dark:text-neutral-300">{open ? 'Fewer options' : 'More options'}</Text>
              <Icon icon={open ? IconChevronUp : IconChevronDown} size={18} strokeWidth={2} className="text-neutral-700 dark:text-neutral-300" />
            </Pressable>
          ) : null}
        </>
      )}

      {p.hints}
    </SheetPage>
  );
}
