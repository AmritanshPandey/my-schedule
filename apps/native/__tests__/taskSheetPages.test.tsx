/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Plan, Task, TaskCategory } from '@planr/core/lib/scheduleTypes';
import { NEVER_EXPECTED } from '@planr/core/lib/planTaskWindow';
import { emptyDraft, switchMode } from '@planr/core/lib/taskDraft/index';
import { TaskSheet, type TaskSheetProps } from '../src/components/task/TaskSheet';
import DayAllocationPage from '../src/components/task/sheet/DayAllocationPage';

// The row-based sheet: a main page of rows, each opening a sub-page that works
// on a copy until Save. Rendered as the full-page editor, which draws its own
// footer (the iOS sheet hands it to the native one, which Jest doesn't have).

jest.useFakeTimers();

const plan = { id: 'p1', title: 'Fitness', emoji: '🏃', color: 'emerald', items: [] } as unknown as Plan;
const plain: TaskCategory = { id: 'c-plain', title: 'Plain', icon: 'star', color: 'emerald', fieldKind: 'none' };
const custom: TaskCategory = {
  id: 'c-custom',
  title: 'Reading',
  icon: 'book',
  color: 'blue',
  fieldKind: 'custom',
  customFields: [{ key: 'pages', label: 'Pages', type: 'number' }],
};

function props(over: Partial<TaskSheetProps> = {}): TaskSheetProps {
  return {
    mode: 'create',
    plans: [plan],
    categories: [plain, custom],
    onCreateCategory: () => 'c1',
    activeDay: 'monday',
    isOpen: true,
    presentation: 'page',
    onClose: () => {},
    onSave: () => {},
    ...over,
  };
}

const metrics = { frame: { x: 0, y: 0, width: 440, height: 956 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } };
const inApp = (element: React.ReactElement) => <SafeAreaProvider initialMetrics={metrics}>{element}</SafeAreaProvider>;

type Root = ReactTestRenderer.ReactTestRenderer;
let mounted: Root | null = null;
afterEach(() => {
  ReactTestRenderer.act(() => mounted?.unmount());
  mounted = null;
  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(5000);
  });
});

function render(element: React.ReactElement): Root {
  let root!: Root;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(inApp(element));
  });
  mounted = root;
  ReactTestRenderer.act(() => {
    jest.runOnlyPendingTimers();
  });
  return root;
}

const settle = () =>
  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(600);
  });

type Node = ReactTestRenderer.ReactTestInstance;
const textOf = (node: Node): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const byLabel = (root: Root, label: string) => root.root.findAll((n) => n.props.accessibilityLabel === label);
const byTestId = (root: Root, id: string) => root.root.findAll((n) => n.props.testID === id);
const pressable = (nodes: Node[]) => nodes.find((n) => typeof n.props.onPress === 'function');
const press = (root: Root, label: string) => {
  const node = pressable(byLabel(root, label)) ?? pressable(byTestId(root, label));
  if (!node) throw new Error(`nothing to press labelled "${label}"`);
  ReactTestRenderer.act(() => node.props.onPress());
  settle();
};
const pressText = (root: Root, text: string) => {
  const node = root.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n).includes(text))[0];
  if (!node) throw new Error(`nothing to press with text "${text}"`);
  ReactTestRenderer.act(() => node.props.onPress());
  settle();
};
const hasRow = (root: Root, label: string) => byLabel(root, label).length > 0;
const rowValue = (root: Root, label: string) => byLabel(root, label).find((n) => n.props.accessibilityValue)?.props.accessibilityValue?.text as string | undefined;
const typeTitle = (root: Root, text: string) => {
  const input = root.root.find((n) => n.props.accessibilityLabel === 'Task name' && typeof n.props.onChangeText === 'function');
  ReactTestRenderer.act(() => input.props.onChangeText(text));
  settle();
};
const saveButton = (root: Root) => byTestId(root, 'task-save').find((n) => typeof n.props.onPress === 'function')!;

test('create button disabled until title', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, initialStartTime: '19:00', initialEndTime: '20:00' })} />);
  expect(saveButton(root).props.accessibilityState.disabled).toBe(true);
  expect(textOf(saveButton(root))).toBe('Create task');

  // A tap on it while it is not ready saves nothing.
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave).not.toHaveBeenCalled();

  typeTitle(root, 'Evening run');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave.mock.calls[0][0].taskDraft.title).toBe('Evening run');
});

test('opening Day allocation and saving Once shows Schedule chips', () => {
  const root = render(<TaskSheet {...props({ preferences: {} as TaskSheetProps['preferences'] })} />);
  expect(hasRow(root, 'Day allocation')).toBe(true);
  expect(hasRow(root, 'Schedule')).toBe(false);

  press(root, 'row-schedule');
  expect(hasRow(root, 'Add new time slot')).toBe(true);
  press(root, 'Add new time slot');
  // A free window suggested for the date picks the start: the slot is 30 minutes from it.
  const free = root.root.findAll((n) => typeof n.props.onPress === 'function' && /AM|PM/.test(textOf(n)) && /–/.test(textOf(n)))[0];
  ReactTestRenderer.act(() => free.props.onPress());
  settle();
  press(root, 'slot-save');
  press(root, 'page-save');

  expect(hasRow(root, 'Day allocation')).toBe(false);
  const chips = rowValue(root, 'Schedule');
  expect(chips).toBeDefined();
  expect(chips).toMatch(/AM|PM/);
  expect(chips).toContain('30 min');
});

test('back discards sub-page changes', () => {
  const root = render(<TaskSheet {...props()} />);
  const typeNote = (text: string) => {
    const note = root.root.find((n) => n.props.accessibilityLabel === 'Task note' && typeof n.props.onChangeText === 'function');
    ReactTestRenderer.act(() => note.props.onChangeText(text));
    settle();
  };

  press(root, 'row-more');
  typeNote('Bring water');
  press(root, 'Back');
  expect(hasRow(root, 'More')).toBe(true);
  expect(rowValue(root, 'More')).toBeUndefined();

  // Opening it again starts from the draft, not from what was thrown away.
  press(root, 'row-more');
  const reopened = root.root.find((n) => n.props.accessibilityLabel === 'Task note' && typeof n.props.onChangeText === 'function');
  expect(reopened.props.value).toBe('');

  // Save commits.
  typeNote('Bring water');
  press(root, 'page-save');
  expect(rowValue(root, 'More')).toContain('Note');
});

test('a block hides the plan and subtasks rows', () => {
  const root = render(<TaskSheet {...props()} />);
  // A task has them.
  expect(hasRow(root, 'Plan & category')).toBe(true);
  expect(hasRow(root, 'Subtasks')).toBe(true);

  press(root, 'Block');
  // Its one row is the category alone.
  expect(hasRow(root, 'Plan & category')).toBe(false);
  expect(hasRow(root, 'Category')).toBe(true);
  expect(hasRow(root, 'Subtasks')).toBe(false);
  expect(hasRow(root, 'Details')).toBe(false);
  expect(hasRow(root, 'Day allocation')).toBe(true);
  expect(hasRow(root, 'More')).toBe(true);
});

test('details row appears only for a category with fields', () => {
  const root = render(<TaskSheet {...props()} />);
  expect(hasRow(root, 'Details')).toBe(false);

  press(root, 'row-plan');
  press(root, 'Plain');
  press(root, 'page-save');
  expect(hasRow(root, 'Details')).toBe(false);

  press(root, 'row-plan');
  press(root, 'Reading');
  press(root, 'page-save');
  expect(hasRow(root, 'Details')).toBe(true);
});

test('occurrence scope saves the edited time as a single block', () => {
  const day = new Date();
  day.setDate(day.getDate() + 2);
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const task = { id: 't1', planId: 'p1', title: 'Long run', startTime: '07:00 AM', endTime: '08:00 AM', slots: [{ startTime: '07:00 AM', endTime: '08:00 AM' }] } as unknown as TaskSheetProps['task'];
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ mode: 'edit', task, occurrenceDateISO: iso, canEditOccurrence: true, onSave })} />);
  pressText(root, 'This day only');
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  const data = onSave.mock.calls[0][0];
  expect(data.scope).toBe('occurrence');
  expect(data.taskDraft.startTime).toBe('07:00 AM');
});

test('switching Custom to Range carries the window start into the date, and back', () => {
  const base = emptyDraft({ activeDay: 'monday', todayISO: '2026-12-07' }).schedule;
  const custom = { ...base, mode: 'custom' as const, startISO: '2026-12-14', groups: [{ id: 'g1', days: ['monday' as const], allDay: false, slots: [] }] };
  const range = switchMode(custom, 'range');
  expect(range.dateISO).toBe('2026-12-14');
  expect(range.groups).toEqual([]);
  expect(switchMode(range, 'custom').startISO).toBe('2026-12-14');
});

test('the title is kept when a sub-page is opened and left', () => {
  const root = render(<TaskSheet {...props()} />);
  typeTitle(root, 'Evening run');
  press(root, 'row-more');
  press(root, 'Back');
  const input = root.root.find((n) => n.props.accessibilityLabel === 'Task name' && typeof n.props.onChangeText === 'function');
  // Uncontrolled: the remounted field is handed the typed text as its default, never a `value`.
  expect(input.props.defaultValue).toBe('Evening run');
  expect(input.props.value).toBeUndefined();
});

test('type pills appear for a group with children', () => {
  const health: TaskCategory = { id: 'c-health', title: 'Health', icon: 'heart', color: 'rose', fieldKind: 'none' };
  const cardio: TaskCategory = { id: 'c-cardio', title: 'Cardio', icon: 'run', color: 'orange', fieldKind: 'none', parentId: 'c-health' };
  const yoga: TaskCategory = { id: 'c-yoga', title: 'Yoga', icon: 'yoga', color: 'violet', fieldKind: 'none', parentId: 'c-health' };
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ categories: [plain, health, cardio, yoga], onSave, initialStartTime: '19:00', initialEndTime: '20:00' })} />);
  typeTitle(root, 'Evening run');

  press(root, 'row-plan');
  // Only top-level categories are tiles; a group with no children shows no pills.
  expect(hasRow(root, 'Cardio')).toBe(false);
  press(root, 'Plain');
  expect(hasRow(root, 'Type (Health)')).toBe(false);

  press(root, 'Health');
  expect(hasRow(root, 'Type (Health)')).toBe(true);
  expect(hasRow(root, 'Cardio')).toBe(true);
  expect(hasRow(root, 'Yoga')).toBe(true);

  // Picking a type stores it; tapping it again falls back to the group.
  press(root, 'Cardio');
  press(root, 'Cardio');
  press(root, 'Yoga');
  press(root, 'page-save');
  expect(rowValue(root, 'Plan & category')).toContain('Yoga');

  // Re-opening shows the group selected with its type; another group clears it.
  press(root, 'row-plan');
  expect(byLabel(root, 'Yoga')[0].props.accessibilityState.selected).toBe(true);
  press(root, 'Plain');
  expect(hasRow(root, 'Type (Health)')).toBe(false);
  press(root, 'Health');
  expect(byLabel(root, 'Yoga')[0].props.accessibilityState.selected).toBe(false);
  press(root, 'Yoga');
  press(root, 'page-save');

  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave.mock.calls[0][0].taskDraft.categoryId).toBe('c-yoga');
});

test('any time toggle hides time slots and enables Create', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave })} />);
  typeTitle(root, 'Conference');
  // No time yet: a timed task cannot be created.
  expect(saveButton(root).props.accessibilityState.disabled).toBe(true);

  press(root, 'row-schedule');
  expect(hasRow(root, 'Add new time slot')).toBe(true);
  const toggle = () => byLabel(root, 'Any time').find((n) => n.props.accessibilityRole === 'switch')!;
  expect(toggle().props.accessibilityState.checked).toBe(false);
  ReactTestRenderer.act(() => toggle().props.onPress());
  settle();
  expect(toggle().props.accessibilityState.checked).toBe(true);
  expect(hasRow(root, 'Add new time slot')).toBe(false);

  press(root, 'page-save');
  expect(rowValue(root, 'Schedule')).toContain('Any time');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave.mock.calls[0][0].taskDraft.allDay).toBe(true);
});

test("a Custom group's Any time sets perDayAllDay for that group's days only", () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, preferences: {} as TaskSheetProps['preferences'] })} />);
  typeTitle(root, 'Mixed week');
  press(root, 'row-schedule');
  pressText(root, 'Custom');

  // Group one (Monday) stays timed, with one slot.
  press(root, 'Add new time slot');
  const free = root.root.findAll((n) => typeof n.props.onPress === 'function' && /AM|PM/.test(textOf(n)) && /–/.test(textOf(n)))[0];
  ReactTestRenderer.act(() => free.props.onPress());
  settle();
  press(root, 'slot-save');

  // Group two (Tuesday) is all day.
  pressText(root, 'Add group');
  const tuesday = byLabel(root, 'Tuesday').filter((n) => typeof n.props.onPress === 'function');
  ReactTestRenderer.act(() => tuesday[tuesday.length - 1].props.onPress());
  settle();
  // Wrapper layers repeat the props; count each switch once, outermost first.
  const switches = byLabel(root, 'Any time').filter((n) => n.props.accessibilityRole === 'switch' && typeof n.props.onPress === 'function' && n.parent?.props.accessibilityLabel !== 'Any time');
  expect(switches).toHaveLength(2);
  ReactTestRenderer.act(() => switches[1].props.onPress());
  settle();

  press(root, 'page-save');
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave).toHaveBeenCalledTimes(1);
  const data = onSave.mock.calls[0][0];
  expect(data.perDayAllDay).toEqual({ tuesday: true });
  expect(Object.keys(data.perDaySlots)).toEqual(['monday', 'tuesday']);
  expect(data.perDaySlots.monday).toHaveLength(1);
});

test('month repeat shows day of month and hides weekdays', () => {
  const base = emptyDraft({ activeDay: 'monday', todayISO: '2026-12-07' });
  const draft = { ...base, schedule: { ...base.schedule, mode: 'repeat' as const, dateISO: '2026-12-31', every: { unit: 'month' as const } } };
  const env = { todayISO: '2026-12-07', freeSlotsOn: () => undefined };
  const root = render(<DayAllocationPage draft={draft} env={env} onCommit={() => {}} onBack={() => {}} />);

  expect(hasRow(root, 'Repeat every, Month')).toBe(true);
  expect(root.root.findAll((n) => typeof n.props.children === 'string' && n.props.children === 'Day 31 of the month').length).toBeGreaterThan(0);
  expect(byLabel(root, 'Monday').length).toBe(0);

  // Week units bring the weekday circles back.
  const week = { ...draft, schedule: { ...draft.schedule, every: { unit: 'week' as const, interval: 6 } } };
  ReactTestRenderer.act(() => root.unmount());
  const weekly = render(<DayAllocationPage draft={week} env={env} onCommit={() => {}} onBack={() => {}} />);
  expect(hasRow(weekly, 'Repeat every, 6 weeks')).toBe(true);
  expect(byLabel(weekly, 'Monday').length).toBeGreaterThan(0);
  expect(textOf(weekly.root)).not.toContain('of the month');
});

test('switching to Custom drops a day or month rule back to weeks', () => {
  const base = emptyDraft({ activeDay: 'monday', todayISO: '2026-12-07' }).schedule;
  const month = { ...base, mode: 'repeat' as const, every: { unit: 'month' as const } };
  expect(switchMode(month, 'custom').every).toEqual({ unit: 'week', interval: 1 });
  expect(switchMode({ ...month, every: { unit: 'day', interval: 2 } }, 'range').every).toEqual({ unit: 'day', interval: 2 });
});

test('a commitment keeps its category when edited, and picks it on a plan-less page', () => {
  const task = { id: 't1', title: 'Lunch', startTime: '12:00 PM', endTime: '1:00 PM', planId: '', taskType: 'commitment', categoryId: 'c-plain', recurrence: { type: 'once', dateISO: '2026-12-09' } } as unknown as TaskSheetProps['task'];
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ mode: 'edit', task, onSave })} />);
  expect(hasRow(root, 'Category')).toBe(true);
  // The main page's label says Edit, not Add.
  expect(root.root.findAll((n) => n.props.accessibilityHint === 'Edit').length).toBeGreaterThan(0);

  press(root, 'row-plan');
  expect(byLabel(root, 'Plan').length).toBe(0);
  press(root, 'page-save');
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave.mock.calls[0][0].taskDraft.categoryId).toBe('c-plain');
  expect(onSave.mock.calls[0][0].taskDraft.planId).toBe('');
});

test('a task can be saved without a plan, and so can a block', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, initialStartTime: '19:00', initialEndTime: '20:00' })} />);
  typeTitle(root, 'Evening run');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  // There is a plan to pick, but the task isn't filed into it unasked.
  expect(onSave.mock.calls[0][0].taskDraft).toMatchObject({ taskType: 'task', planId: '' });

  press(root, 'Block');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave.mock.calls[1][0].taskDraft).toMatchObject({ taskType: 'commitment', planId: '' });
});

test('"This day only" on an all-day task stays all-day, with no slot and its stored bounds untouched', () => {
  const day = new Date();
  day.setDate(day.getDate() + 2);
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const task = { id: 't1', planId: 'p1', title: 'Errand', startTime: '05:00 AM', endTime: '09:00 PM', allDay: true } as unknown as TaskSheetProps['task'];
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ mode: 'edit', task, occurrenceDateISO: iso, canEditOccurrence: true, onSave })} />);
  pressText(root, 'This day only');
  expect(root.root.findAll((n) => n.props.accessibilityLabel === 'Any time' && n.props.accessibilityState?.checked === true).length).toBeGreaterThan(0);
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  const data = onSave.mock.calls[0][0];
  expect(data.scope).toBe('occurrence');
  expect([data.taskDraft.startTime, data.taskDraft.endTime]).toEqual(['05:00 AM', '09:00 PM']);
});

test('a range with a day or month rule has no weekday toggle', () => {
  const base = emptyDraft({ activeDay: 'monday', todayISO: '2026-12-07' });
  const range = { ...base.schedule, mode: 'range' as const, untilISO: '2027-01-31' };
  const env = { todayISO: '2026-12-07', freeSlotsOn: () => undefined };
  const weekly = render(<DayAllocationPage draft={{ ...base, schedule: range }} env={env} onCommit={() => {}} onBack={() => {}} />);
  expect(textOf(weekly.root)).toContain('Repeat within range');
  ReactTestRenderer.act(() => weekly.unmount());
  const monthly = render(<DayAllocationPage draft={{ ...base, schedule: { ...range, every: { unit: 'month' as const } } }} env={env} onCommit={() => {}} onBack={() => {}} />);
  expect(textOf(monthly.root)).not.toContain('Repeat within range');
});

test('a task that ended with its paused plan shows that it has ended and an empty end date, and saving keeps it', () => {
  for (const [label, over] of [['End repeat on', {}], ['Range end', { activeFrom: '2026-11-03' }]] as const) {
    const task = { id: 't1', title: 'Lift', startTime: '7:00 AM', endTime: '8:00 AM', planId: '', routineId: 'rt_p1', activeUntil: NEVER_EXPECTED, ...over } as Task;
    const onSave = jest.fn();
    const root = render(<TaskSheet {...props({ mode: 'edit', task, onSave })} />);
    expect(textOf(root.root)).toContain('Ended');
    press(root, 'row-schedule');
    expect(byLabel(root, label).some((n) => /Select date|End date/.test(n.props.accessibilityHint))).toBe(true);
    expect(textOf(root.root)).not.toContain('1970');
    press(root, 'page-save');
    ReactTestRenderer.act(() => saveButton(root).props.onPress());
    expect(onSave.mock.calls[0][0].taskDraft.activeUntil).toBe(NEVER_EXPECTED);
    ReactTestRenderer.act(() => root.unmount());
  }
});
