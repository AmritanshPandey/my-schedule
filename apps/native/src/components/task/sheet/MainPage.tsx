import { useEffect, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, findNodeHandle, Pressable, View } from 'react-native';
import { IconCalendarEvent, IconClipboardList, IconCopyPlus, IconDots, IconListCheck, IconListDetails, IconTrash } from '@tabler/icons-react-native';
import type { TaskTypeValue } from '@planr/core/lib/scheduleTypes';
import type { Chip } from '@planr/core/lib/taskDraft/index';
import Button from '../../ui/Button';
import Input from '../../ui/Input';
import SegmentedControl from '../../ui/SegmentedControl';
import { Icon } from '../../ui/Icon';
import { Text, type TextInputRef } from '../../ui/Text';
import RowCard from './RowCard';
import { SheetPage } from './SheetPager';

export type SubPage = 'plan' | 'schedule' | 'details' | 'subtasks' | 'more';

const TYPE_OPTIONS = [
  { value: 'task', label: 'Task' },
  { value: 'session', label: 'Session' },
  { value: 'commitment', label: 'Commitment' },
] as const satisfies readonly { value: TaskTypeValue; label: string }[];

const TYPE_LINE: Record<TaskTypeValue, string> = {
  task: 'Something to get done. Check it off when it is.',
  session: "Time you'll spend on something, step by step.",
  commitment: "Time that's taken. Blocks the calendar, never tracked.",
};

const SCOPE_OPTIONS = [
  { value: 'all', label: 'All days' },
  { value: 'occurrence', label: 'This day only' },
] as const satisfies readonly { value: 'all' | 'occurrence'; label: string }[];

export interface MainPageRows {
  plan: Chip[];
  schedule: Chip[];
  scheduleSet: boolean;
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
  onTitleEnter: () => void;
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
  rows: MainPageRows;
  onOpen: (page: SubPage) => void;
  /** The page just popped back from: its row (or button) gets focus again. */
  returnFocusTo?: SubPage | 'addTimes' | null;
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

/** The sheet's first page: type, name, and one row per part of the task. */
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
          <Text className="text-center text-[12px] font-medium text-neutral-600 dark:text-neutral-400">{p.saveHint}</Text>
        </Pressable>
      ) : null}
      <View className="flex-row items-center gap-2">
        {/* Not `disabled`: a tap on the unready button takes you to what's missing. */}
        <Button
          testID="task-save"
          size="lg"
          className={`min-w-0 flex-1 ${p.canSave ? '' : 'opacity-40'}`}
          accessibilityState={{ disabled: !p.canSave }}
          onPress={p.canSave ? p.onSave : p.onFocusMissing}
        >
          {p.saveLabel}
        </Button>
        {p.onAddTimes ? (
          <View ref={bind('addTimes')} className="shrink-0">
            <Button variant="secondary" size="lg" onPress={p.onAddTimes} accessibilityLabel="Add days or times" className="w-12 px-0">
              <Icon icon={IconCopyPlus} size={20} strokeWidth={2} className="text-neutral-700 dark:text-neutral-200" />
            </Button>
          </View>
        ) : null}
        {p.onDelete ? (
          <Button variant="destructiveSecondary" size="lg" onPress={p.onDelete} accessibilityLabel="Delete task" className="w-12 shrink-0 px-0">
            <Icon icon={IconTrash} size={20} strokeWidth={2} className="text-rose-500 dark:text-rose-300" />
          </Button>
        ) : null}
      </View>
    </>
  );

  return (
    <SheetPage title={p.mode === 'create' ? 'New task' : 'Edit task'} eyebrow={p.mode === 'create' ? 'Add' : 'Edit'} leading="close" onLeading={p.onClose} footer={footer}>
      {p.scope ? (
        <View>
          <SegmentedControl ariaLabel="Apply changes to" options={SCOPE_OPTIONS} value={p.scope.value} onChange={p.scope.onChange} />
          {p.scope.note}
        </View>
      ) : null}

      {!inOccurrence ? (
        <View>
          <SegmentedControl ariaLabel="Task type" options={TYPE_OPTIONS} value={p.taskType} onChange={p.onTypeChange} />
          <Text className="mt-2.5 text-[14px] leading-snug text-neutral-700 dark:text-neutral-300">{TYPE_LINE[p.taskType]}</Text>
        </View>
      ) : null}

      <View>
        <Text className="mb-2 text-[15px] font-semibold text-neutral-900 dark:text-white">Task name*</Text>
        {/* Uncontrolled: handed its text only when the sheet sets it (see TaskSheet). */}
        <Input
          key={p.titleKey}
          ref={p.titleRef}
          defaultValue={p.titleInitial}
          onChangeText={p.onTitleChange}
          onSubmitEditing={p.onTitleEnter}
          placeholder="What are you working on?"
          autoComplete="off"
          returnKeyType="done"
          accessibilityLabel="Task name"
          className="h-12"
        />
        {p.titleExtras}
      </View>

      <View className="h-px bg-neutral-200 dark:bg-white/[0.08]" />

      {inOccurrence ? (
        p.occurrenceFields
      ) : (
        <View className="gap-3">
          {/* A commitment has no plan: its row is the category alone. */}
          <RowCard
            ref={bind('plan')}
            testID="row-plan"
            icon={<Icon icon={IconClipboardList} size={22} strokeWidth={1.9} className="text-neutral-800 dark:text-neutral-200" />}
            title={isCommitment ? 'Category' : 'Plan & category'}
            subtitle={isCommitment ? 'Organise this block' : 'Link to a plan and organise'}
            chips={p.rows.plan}
            onPress={() => p.onOpen('plan')}
          />
          <RowCard
            ref={bind('schedule')}
            testID="row-schedule"
            icon={<Icon icon={IconCalendarEvent} size={22} strokeWidth={1.9} className="text-neutral-800 dark:text-neutral-200" />}
            title={p.rows.scheduleSet ? 'Schedule' : 'Day allocation'}
            subtitle="When should this happen"
            chips={p.rows.scheduleSet ? p.rows.schedule : []}
            onPress={() => p.onOpen('schedule')}
          />
          {!isCommitment && p.rows.details ? (
            <RowCard
              ref={bind('details')}
              testID="row-details"
              icon={<Icon icon={IconListDetails} size={22} strokeWidth={1.9} className="text-neutral-800 dark:text-neutral-200" />}
              title="Details"
              subtitle="Fill in this category's fields"
              chips={p.rows.details}
              onPress={() => p.onOpen('details')}
            />
          ) : null}
          {!isCommitment ? (
            <RowCard
              ref={bind('subtasks')}
              testID="row-subtasks"
              icon={<Icon icon={IconListCheck} size={22} strokeWidth={1.9} className="text-neutral-800 dark:text-neutral-200" />}
              title={p.taskType === 'session' ? 'Steps' : 'Subtasks'}
              subtitle={p.taskType === 'session' ? 'The steps of this session' : 'Break it into smaller steps'}
              chips={p.rows.subtasks}
              onPress={() => p.onOpen('subtasks')}
            />
          ) : null}
          <RowCard
            ref={bind('more')}
            testID="row-more"
            icon={<Icon icon={IconDots} size={22} strokeWidth={1.9} className="text-neutral-800 dark:text-neutral-200" />}
            title="More"
            subtitle="Note, reminder and more"
            chips={p.rows.more}
            onPress={() => p.onOpen('more')}
          />
        </View>
      )}

      {p.hints}
    </SheetPage>
  );
}
