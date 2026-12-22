/**
 * @format
 */

import React from 'react';
import { AccessibilityInfo } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { TaskCategory } from '@planr/core/lib/scheduleTypes';
import type { SubtaskDraft } from '@planr/core/lib/subtaskDraft';
import { emptyDraft } from '@planr/core/lib/taskDraft/index';
import { setCategorySubtaskFields } from '@planr/core/lib/subtaskLine';
import { subtaskFieldsFor, taskFieldTemplate } from '@planr/core/lib/taskFields';
import SubtasksPage from '../src/components/task/sheet/SubtasksPage';
import { SheetScrollContext } from '../src/components/ui/BottomSheet';
import { SheetFooterContext } from '../src/components/task/sheet/SheetSlots';

// Subtasks are typed as one line and read by the task's category, and each is
// one line until it's opened.

jest.useFakeTimers();

const gym: TaskCategory = { id: 'gym', title: 'Gym', icon: 'barbell', color: 'emerald' };
const shop: TaskCategory = { id: 'shop', title: 'Shopping', icon: 'coin', color: 'blue' };
const lunge: SubtaskDraft = { id: 'a', title: 'Lunge' };
const row: SubtaskDraft = { id: 'b', title: 'Row', targets: { sets: 3, reps: 8 } };

const metrics = { frame: { x: 0, y: 0, width: 440, height: 956 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } };
type Root = ReactTestRenderer.ReactTestRenderer;
let mounted: Root | null = null;
let footer: React.ReactElement<{ primary: { onPress: () => void } }> | null = null;
const onCommit = jest.fn();
afterEach(() => {
  ReactTestRenderer.act(() => mounted?.unmount());
  mounted = null;
  onCommit.mockClear();
  onSetFields.mockClear();
});

// The sheet pins the page's footer itself; here it is only caught, to press Save.
const footers = { set: (_: symbol, node: React.ReactNode) => { if (node) footer = node as typeof footer; } } as unknown as React.ContextType<typeof SheetFooterContext>;

const onSetFields = jest.fn();
const scrollToEnd = jest.fn();

/** The page with a live category, as the app gives it: a change comes back in. */
function Page({ category: initial, subtasks }: { category: TaskCategory | undefined; subtasks: SubtaskDraft[] }) {
  const [category, setCategory] = React.useState(initial);
  const [draft] = React.useState(() => ({ ...emptyDraft({ activeDay: 'monday', todayISO: '2026-12-07' }), categoryId: initial?.id ?? '', subtasks }));
  return (
    <SubtasksPage
      draft={draft}
      fieldTemplate={category ? taskFieldTemplate({ categoryId: category.id }, [category]) : null}
      categoryFields={subtaskFieldsFor(category)}
      category={category}
      allottedMinutes={60}
      onSetCategorySubtaskFields={(id, fields) => {
        onSetFields(id, fields);
        setCategory((c) => c && setCategorySubtaskFields([c], id, fields)[0]);
      }}
      onCommit={onCommit}
      onBack={() => {}}
    />
  );
}

function open(category: TaskCategory | undefined, subtasks: SubtaskDraft[] = [lunge, row]): Root {
  let root!: Root;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={metrics}>
        <SheetFooterContext.Provider value={footers}>
          <SheetScrollContext.Provider value={scrollToEnd}>
            <Page category={category} subtasks={subtasks} />
          </SheetScrollContext.Provider>
        </SheetFooterContext.Provider>
      </SafeAreaProvider>,
    );
  });
  mounted = root;
  return root;
}

const labelled = (root: Root, label: string) => root.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.type === 'string');
const input = (root: Root, label: string) => root.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0];
const press = (root: Root, label: string) =>
  ReactTestRenderer.act(() => {
    const node = root.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
    if (!node) throw new Error(`nothing to press labelled "${label}"`);
    node.props.onPress();
  });
type Node = ReactTestRenderer.ReactTestInstance;
const textOf = (node: Node): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const pressText = (root: Root, text: string) =>
  ReactTestRenderer.act(() => {
    const node = root.root.findAll((n) => typeof n.props.onPress === 'function' && textOf(n) === text)[0];
    if (!node) throw new Error(`nothing to press with text "${text}"`);
    node.props.onPress();
  });
const type = (root: Root, label: string, text: string) => ReactTestRenderer.act(() => input(root, label).props.onChangeText(text));
const submit = (root: Root, label: string) => ReactTestRenderer.act(() => input(root, label).props.onSubmitEditing({ nativeEvent: { text: input(root, label).props.value } }));

test('typed line becomes an item', () => {
  const root = open(gym);
  expect(input(root, 'Add exercise').props.placeholder).toBe('Squat 3x10 60kg');
  type(root, 'Add exercise', 'Squat 3x10 60kg');
  submit(root, 'Add exercise');
  expect(labelled(root, 'Edit Squat, 3 × 10 · 60 kg').length).toBeGreaterThan(0);
  expect(input(root, 'Add exercise').props.value).toBe('');
  // Return keeps the keyboard up for the next one.
  expect(input(root, 'Add exercise').props.submitBehavior).toBe('submit');
});

test('save adds leftover text', () => {
  const root = open(gym);
  type(root, 'Add exercise', 'Bench 3x8');
  ReactTestRenderer.act(() => footer!.props.primary.onPress());
  const [draft, listChanged] = onCommit.mock.calls[0];
  expect(draft.subtasks).toHaveLength(3);
  expect(draft.subtasks[2]).toMatchObject({ title: 'Bench', targets: { sets: 3, reps: 8 } });
  expect(listChanged).toBe(true);
});

test('save with nothing typed changes nothing', () => {
  const root = open(gym);
  type(root, 'Add exercise', '  ');
  ReactTestRenderer.act(() => footer!.props.primary.onPress());
  expect(onCommit.mock.calls[0][0].subtasks).toEqual([lunge, row]);
  expect(onCommit.mock.calls[0][1]).toBe(false);
});

test('one item open at a time, with its actions inside', () => {
  const root = open(gym);
  for (const l of ['Exercise name', 'Move exercise up', 'Duplicate exercise', 'Delete exercise']) expect(labelled(root, l)).toHaveLength(0);
  press(root, 'Edit Lunge');
  type(root, 'Sets', '4');
  for (const l of ['Move exercise up', 'Duplicate exercise', 'Delete exercise']) expect(labelled(root, l).length).toBeGreaterThan(0);
  press(root, 'Edit Row, 3 × 8');
  expect(input(root, 'Exercise name').props.value).toBe('Row');
  expect(labelled(root, 'Edit Lunge, 4 sets').length).toBeGreaterThan(0);
  pressText(root, 'Done');
  expect(labelled(root, 'Exercise name')).toHaveLength(0);
});

test('pasted lines are read', () => {
  const root = open(shop, []);
  pressText(root, 'Paste a list');
  type(root, 'Paste items, one per line', '- Milk 2 $4\nBread\n2 cups flour');
  pressText(root, 'Add 3 items');
  for (const l of ['Edit Milk, 2 · 4', 'Edit Bread', 'Edit flour, 2 cups']) expect(labelled(root, l).length).toBeGreaterThan(0);
});

test('without a category they are subtasks', () => {
  const root = open(undefined);
  type(root, 'Add subtask', 'Call the bank 10min');
  submit(root, 'Add subtask');
  expect(labelled(root, 'Edit Call the bank, 10m').length).toBeGreaterThan(0);
});

test('a field added once can be shown for the whole category, and undone', () => {
  const root = open(gym);
  press(root, 'Edit Lunge');
  press(root, 'Add field');
  pressText(root, 'Detail');
  pressText(root, 'Show for all Gym exercises');
  expect(onSetFields).toHaveBeenLastCalledWith('gym', ['time', 'setsReps', 'weight', 'rest', 'progression', 'detail']);
  expect(JSON.stringify(root.toJSON())).toContain('Shown for all Gym exercises');
  pressText(root, 'Undo');
  expect(onSetFields).toHaveBeenLastCalledWith('gym', undefined);
  expect(labelled(root, 'Exercise detail').length).toBeGreaterThan(0);
  pressText(root, 'Show for all Gym exercises');
  press(root, 'Edit Row, 3 × 8');
  expect(labelled(root, 'Exercise detail').length).toBeGreaterThan(0);
});

test('nothing to show for all without a category', () => {
  const root = open(undefined);
  press(root, 'Edit Lunge');
  press(root, 'Add field');
  pressText(root, 'Detail');
  expect(JSON.stringify(root.toJSON())).not.toContain('Show for all');
});

test('save adds a pasted list not yet added', () => {
  const root = open(shop, []);
  pressText(root, 'Paste a list');
  type(root, 'Paste items, one per line', 'Milk 2 $4\nBread');
  ReactTestRenderer.act(() => footer!.props.primary.onPress());
  expect(onCommit.mock.calls[0][0].subtasks).toMatchObject([{ title: 'Milk', quantity: '2', cost: 4 }, { title: 'Bread' }]);
});

test("a time that can't be read leaves the saved one alone", () => {
  const root = open(gym, [{ id: 'p', title: 'Plank', timeMinutes: 20 }]);
  press(root, 'Edit Plank, 20m');
  type(root, 'Exercise time (minutes or hours)', 'abc');
  expect(labelled(root, 'Edit Plank, 20m').length).toBeGreaterThan(0);
  type(root, 'Exercise time (minutes or hours)', '');
  expect(labelled(root, 'Edit Plank').length).toBeGreaterThan(0);
});

test('VoiceOver hears what was added, and what was shown for all', () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  const root = open(gym);
  type(root, 'Add exercise', 'Squat 3x10');
  submit(root, 'Add exercise');
  expect(announce).toHaveBeenLastCalledWith('Added Squat, 3 × 10');
  press(root, 'Edit Lunge');
  press(root, 'Add field');
  pressText(root, 'Detail');
  pressText(root, 'Show for all Gym exercises');
  expect(announce).toHaveBeenLastCalledWith('Shown for all Gym exercises');
  announce.mockRestore();
});

// Typed faster than the screen redraws: Return carries the whole line, though the page last drew half of it.
test('return adds what the field holds, not what was last drawn', () => {
  const root = open(gym, []);
  type(root, 'Add exercise', 'Warm up ');
  const stale = input(root, 'Add exercise').props.onSubmitEditing;
  ReactTestRenderer.act(() => {
    stale({ nativeEvent: { text: 'Warm up 10min' } });
    stale({ nativeEvent: { text: 'Swim 400m' } });
  });
  ReactTestRenderer.act(() => footer!.props.primary.onPress());
  expect(onCommit.mock.calls[0][0].subtasks).toMatchObject([{ title: 'Warm up', timeMinutes: 10 }, { title: 'Swim 400m' }]);
  expect(onCommit.mock.calls[0][0].subtasks).toHaveLength(2);
});

test('the add box stays in view as the list grows', () => {
  const root = open(gym);
  const moved = () => ReactTestRenderer.act(() => root.root.findAll((n) => n.props.testID === 'subtask-add')[0].props.onLayout());
  scrollToEnd.mockClear();
  moved();
  expect(scrollToEnd).not.toHaveBeenCalled();
  type(root, 'Add exercise', 'Squat 3x10');
  submit(root, 'Add exercise');
  moved();
  moved();
  expect(scrollToEnd).toHaveBeenCalledTimes(1);
});

// iOS drops a clear that arrives after the next letter, so the field still holds the line just added.
test('a line already added is not added again with the next', () => {
  const root = open(gym, []);
  const enter = (text: string) => ReactTestRenderer.act(() => input(root, 'Add exercise').props.onSubmitEditing({ nativeEvent: { text } }));
  type(root, 'Add exercise', 'Warm up 10min');
  enter('Warm up 10min');
  type(root, 'Add exercise', 'Warm up 10minS');
  expect(input(root, 'Add exercise').props.value).toBe('S');
  enter('Warm up 10minSwim 400m');
  type(root, 'Add exercise', 'Warm up 10minSwim 400mRow');
  expect(input(root, 'Add exercise').props.value).toBe('Row');
  expect(labelled(root, 'Edit Swim 400m').length).toBeGreaterThan(0);
  enter('Row');
  // The same line again, typed afresh, is a new one.
  jest.advanceTimersByTime(2000);
  type(root, 'Add exercise', 'Rowing 8min');
  expect(input(root, 'Add exercise').props.value).toBe('Rowing 8min');
});
