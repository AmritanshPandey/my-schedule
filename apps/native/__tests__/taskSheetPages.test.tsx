/**
 * @format
 */

import React from 'react';
import { Keyboard } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Goal, Plan, Task, TaskCategory } from '@planr/core/lib/scheduleTypes';
import { NEVER_EXPECTED } from '@planr/core/lib/planTaskWindow';
import { emptyDraft, switchMode } from '@planr/core/lib/taskDraft/index';
import { TaskSheet, type TaskSheetProps } from '../src/components/task/TaskSheet';
import DayAllocationPage from '../src/components/task/sheet/DayAllocationPage';

// The short sheet: a name and when, with the rest behind More options. Each
// option opens a sub-page that works on a copy until Save. Rendered as the full-page editor, which draws its own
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
const openAll = (root: Root) => press(root, 'More options');
const save = (root: Root) => ReactTestRenderer.act(() => saveButton(root).props.onPress());
const saveButton = (root: Root) => byTestId(root, 'task-save').find((n) => typeof n.props.onPress === 'function')!;

test('create button disabled until title', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, initialStartTime: '19:00', initialEndTime: '20:00' })} />);
  expect(saveButton(root).props.accessibilityState.disabled).toBe(true);
  expect(textOf(saveButton(root))).toBe('Add task');

  // A tap on it while it is not ready saves nothing.
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave).not.toHaveBeenCalled();

  typeTitle(root, 'Evening run');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave.mock.calls[0][0].taskDraft.title).toBe('Evening run');
});

/** "Custom…" in the Repeats menu: the full schedule page. */
const openSchedule = (root: Root) => {
  const menu = root.root.findAll((n) => /^Repeats, /.test(n.props.accessibilityLabel ?? '') && typeof n.props.onPress === 'function')[0];
  ReactTestRenderer.act(() => menu.props.onPress());
  settle();
  pressText(root, 'Custom…');
};

test('a name is enough: it lands on the day in view, any time', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave })} />);
  for (const row of ['Goal', 'Category', 'Steps', 'Note, reminder and streak']) expect(hasRow(root, row)).toBe(false);
  expect(byLabel(root, 'Just hold this time')).toHaveLength(0);
  typeTitle(root, 'Buy groceries');
  save(root);
  const data = onSave.mock.calls[0][0];
  expect(data.taskDraft).toMatchObject({ title: 'Buy groceries', allDay: true, planId: '', recurrence: { type: 'once' } });
  expect(data.addPlan).toBeUndefined();
  expect(data.addRoutine).toBeUndefined();
});

test('days and a time typed in the name set the When row', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave })} />);
  typeTitle(root, 'Gym Mon Wed Fri 7am');
  expect(hasRow(root, 'Time, 7:00 – 7:30 AM')).toBe(true);
  expect(hasRow(root, 'Repeats, Every Mon, Wed, Fri')).toBe(true);
  save(root);
  const data = onSave.mock.calls[0][0];
  expect(data.taskDraft).toMatchObject({ title: 'Gym', startTime: '07:00 AM', endTime: '07:30 AM' });
  expect(data.repeatDays).toEqual(['monday', 'wednesday', 'friday']);
});

test('changing a typed time by hand takes the typed words out of the name', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave })} />);
  typeTitle(root, 'Gym tomorrow 7am');
  press(root, 'Time, 7:00 – 7:30 AM');
  press(root, 'Set to any time');
  expect(hasRow(root, 'Time, Any time')).toBe(true);
  const input = root.root.find((n) => n.props.accessibilityLabel === 'Task name' && typeof n.props.onChangeText === 'function');
  expect(input.props.defaultValue).toBe('Gym');
  save(root);
  expect(onSave.mock.calls[0][0].taskDraft).toMatchObject({ title: 'Gym', allDay: true });
});

test('opening the menu, the time or more options puts the keyboard away: it would cover them', () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  const root = render(<TaskSheet {...props()} />);
  for (const control of ["Repeats, Doesn't repeat", 'Time, Any time', 'More options']) {
    dismiss.mockClear();
    press(root, control);
    expect(dismiss).toHaveBeenCalled();
  }
  dismiss.mockRestore();
});

test('More options stays open after a visit to the schedule', () => {
  const root = render(<TaskSheet {...props()} />);
  press(root, 'More options');
  openSchedule(root);
  press(root, 'page-save');
  expect(pressable(byLabel(root, 'Fewer options'))).toBeDefined();
});

test('held time asks for its time before saving', () => {
  const root = render(<TaskSheet {...props()} />);
  typeTitle(root, 'Commute');
  press(root, 'More options');
  press(root, 'Just hold this time');
  expect(textOf(root.root)).toContain('Set the time to hold.');
});

test('a free window picks the time in place', () => {
  const root = render(<TaskSheet {...props({ preferences: {} as TaskSheetProps['preferences'] })} />);
  pressText(root, 'Tomorrow');
  press(root, 'Time, Any time');
  const free = root.root.findAll((n) => typeof n.props.onPress === 'function' && /AM|PM/.test(textOf(n)) && /–/.test(textOf(n)))[0];
  ReactTestRenderer.act(() => free.props.onPress());
  settle();
  expect(root.root.findAll((n) => /^Time, .*(AM|PM)$/.test(n.props.accessibilityLabel ?? '')).length).toBeGreaterThan(0);
});

test('from a goal, the sheet says so and a repeating task starts a routine in it', () => {
  const goal = { id: 'g1', title: 'Get fit', status: 'active' } as unknown as Goal;
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, plans: [], goals: [goal], initialGoalId: 'g1' })} />);
  expect(rowValue(root, 'Goal')).toContain('Get fit');
  typeTitle(root, 'Stretch Mon Wed Fri 7am');
  save(root);
  expect(onSave.mock.calls[0][0].addRoutine).toMatchObject({ goalId: 'g1' });
});

test('one tap picks a goal, and a date after its end asks to move the end', () => {
  const goal = { id: 'g1', title: 'Get fit', status: 'active' } as unknown as Goal;
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const base = { id: 'p1', title: 'Get fit', emoji: '', color: 'emerald', items: [], goalId: 'g1', status: 'active', startDate: day(-30), endDate: day(2) } as unknown as Plan;
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, plans: [base], goals: [goal], occurrenceDateISO: day(9) })} />);
  typeTitle(root, 'Fitness test');
  openAll(root);
  press(root, 'row-goal');
  press(root, 'Get fit');
  expect(rowValue(root, 'Goal')).toContain('Get fit');
  expect(textOf(root.root)).toContain('This is after Get fit ends on');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(true);
  pressText(root, 'Move the end to');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  save(root);
  expect(onSave.mock.calls[0][0].planWindow).toBeDefined();
});

test('back discards sub-page changes', () => {
  const root = render(<TaskSheet {...props()} />);
  const typeNote = (text: string) => {
    const note = root.root.find((n) => n.props.accessibilityLabel === 'Task note' && typeof n.props.onChangeText === 'function');
    ReactTestRenderer.act(() => note.props.onChangeText(text));
    settle();
  };

  openAll(root);
  press(root, 'row-more');
  typeNote('Bring water');
  press(root, 'Back');
  // The options stay open: the row just left is still there to return to.
  expect(hasRow(root, 'Note, reminder and streak')).toBe(true);
  expect(rowValue(root, 'Note, reminder and streak')).toBeUndefined();

  // Opening it again starts from the draft, not from what was thrown away.
  press(root, 'row-more');
  const reopened = root.root.find((n) => n.props.accessibilityLabel === 'Task note' && typeof n.props.onChangeText === 'function');
  expect(reopened.props.value).toBe('');

  // Save commits.
  typeNote('Bring water');
  press(root, 'page-save');
  expect(rowValue(root, 'Note, reminder and streak')).toContain('Note');
});

test('held time has no goal and no steps', () => {
  const root = render(<TaskSheet {...props()} />);
  openAll(root);
  expect(hasRow(root, 'Goal')).toBe(true);
  expect(hasRow(root, 'Steps')).toBe(true);

  press(root, 'Just hold this time');
  for (const row of ['Goal', 'Steps', 'Details']) expect(hasRow(root, row)).toBe(false);
  expect(hasRow(root, 'Category')).toBe(true);
  expect(hasRow(root, 'Note and reminder')).toBe(true);
});

test('details row appears only for a category with fields', () => {
  const root = render(<TaskSheet {...props()} />);
  openAll(root);
  expect(hasRow(root, 'Details')).toBe(false);

  press(root, 'row-category');
  press(root, 'Plain');
  press(root, 'page-save');
  expect(hasRow(root, 'Details')).toBe(false);

  press(root, 'row-category');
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
  openAll(root);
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
  openAll(root);

  press(root, 'row-category');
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
  expect(rowValue(root, 'Category')).toContain('Yoga');

  // Re-opening shows the group selected with its type; another group clears it.
  press(root, 'row-category');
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

test("a Custom group's Any time sets perDayAllDay for that group's days only", () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, preferences: {} as TaskSheetProps['preferences'] })} />);
  typeTitle(root, 'Mixed week');
  openSchedule(root);
  pressText(root, 'Custom');

  // Group one (Monday) is given a time, with one slot.
  press(root, 'Any time');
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

test('a commitment keeps its category when edited, and keeps no plan', () => {
  const task = { id: 't1', title: 'Lunch', startTime: '12:00 PM', endTime: '1:00 PM', planId: '', taskType: 'commitment', categoryId: 'c-plain', recurrence: { type: 'once', dateISO: '2026-12-09' } } as unknown as TaskSheetProps['task'];
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ mode: 'edit', task, onSave })} />);
  expect(hasRow(root, 'Category')).toBe(true);
  // The main page's label says Edit, not Add.
  expect(root.root.findAll((n) => n.props.accessibilityHint === 'Edit').length).toBeGreaterThan(0);

  press(root, 'row-category');
  press(root, 'page-save');
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave.mock.calls[0][0].taskDraft.categoryId).toBe('c-plain');
  expect(onSave.mock.calls[0][0].taskDraft.planId).toBe('');
});

test('a task can be saved without a plan, and so can held time', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, initialStartTime: '19:00', initialEndTime: '20:00' })} />);
  typeTitle(root, 'Evening run');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  // There is a plan to pick, but the task isn't filed into it unasked.
  expect(onSave.mock.calls[0][0].taskDraft).toMatchObject({ taskType: 'task', planId: '' });

  openAll(root);
  press(root, 'Just hold this time');
  expect(saveButton(root).props.accessibilityState.disabled).toBe(false);
  ReactTestRenderer.act(() => saveButton(root).props.onPress());
  expect(onSave.mock.calls[1][0].taskDraft).toMatchObject({ taskType: 'commitment', planId: '' });
});

test('"This day only" on an any-time task stays any time, with no slot and its stored bounds untouched', () => {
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
    openSchedule(root);
    expect(byLabel(root, label).some((n) => /Select date|End date/.test(n.props.accessibilityHint))).toBe(true);
    expect(textOf(root.root)).not.toContain('1970');
    press(root, 'page-save');
    ReactTestRenderer.act(() => saveButton(root).props.onPress());
    expect(onSave.mock.calls[0][0].taskDraft.activeUntil).toBe(NEVER_EXPECTED);
    ReactTestRenderer.act(() => root.unmount());
  }
});
