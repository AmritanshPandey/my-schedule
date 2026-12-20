/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Milestone, Plan, Schedule } from '@planr/core/lib/scheduleTypes';
import EditPlanSheet from '../src/components/plan/EditPlanSheet';
import MilestoneSheet from '../src/components/plan/MilestoneSheet';

// Sync and housekeeping replace the plan and its milestones while a form is
// open. What the user typed stays; fields they left alone follow the new values,
// so saving never undoes a change made elsewhere.

jest.useFakeTimers();

const plan = { id: 'race', title: 'Sample race', description: 'Old', emoji: 'run', color: 'emerald', startDate: '2026-12-01', endDate: '2027-01-31', items: [] } as unknown as Plan;
const milestone = (id: string, over: Partial<Milestone> = {}) =>
  ({
    id,
    planId: 'race',
    title: `Week ${id}`,
    sortOrder: 0,
    startDate: '2026-12-05',
    plannedDurationDays: 7,
    plannedEndDate: '2026-12-11',
    status: 'upcoming',
    linkedActivities: [],
    linkedTrackers: [],
    ...over,
  } as unknown as Milestone);
const scheduleWith = (p: Plan) => ({ goals: [], plans: [p], activities: {}, milestones: [], progressTrackers: [] } as unknown as Schedule);

const metrics = { frame: { x: 0, y: 0, width: 440, height: 956 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } };
const inApp = (element: React.ReactElement) => <SafeAreaProvider initialMetrics={metrics}>{element}</SafeAreaProvider>;

let root: ReactTestRenderer.ReactTestRenderer | null = null;
afterEach(() => {
  ReactTestRenderer.act(() => root?.unmount());
  root = null;
  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(5000);
  });
});

/** Mounts the form, or gives the mounted one new props. */
function show(element: React.ReactElement) {
  ReactTestRenderer.act(() => {
    if (root) root.update(inApp(element));
    else root = ReactTestRenderer.create(inApp(element));
  });
  ReactTestRenderer.act(() => {
    jest.runOnlyPendingTimers();
  });
}
const field = (placeholder: string) => root!.root.findAll((n) => n.props.placeholder === placeholder && typeof n.props.onChangeText === 'function')[0];
const type = (placeholder: string, text: string) => ReactTestRenderer.act(() => field(placeholder).props.onChangeText(text));
/** The sheet takes its action bar as a prop, which the test renderer doesn't draw. */
const press = (label: string) =>
  ReactTestRenderer.act(() => root!.root.findAll((n) => n.props.footer?.props?.primary?.label === label)[0].props.footer.props.primary.onPress());

describe('Edit plan', () => {
  let stored: Schedule;
  const form = (p: Plan) => (
    <EditPlanSheet planId={p.id} plan={p} setSchedule={(update) => (stored = update(stored))} onClose={() => {}} schedule={scheduleWith(p)} />
  );

  test('a replaced plan keeps the typed title, and saving keeps a description changed elsewhere', () => {
    show(form(plan));
    type('Plan title', 'My title');
    const changed = { ...plan, title: 'Renamed elsewhere', description: 'New' };
    stored = scheduleWith(changed);
    show(form(changed));
    expect(field('Plan title').props.value).toBe('My title');
    press('Save changes');
    expect(stored.plans[0]).toMatchObject({ title: 'My title', description: 'New' });
  });

  test('opening a different plan fills the form with that plan', () => {
    show(form(plan));
    type('Plan title', 'My title');
    show(form({ ...plan, id: 'other', title: 'Other plan' }));
    expect(field('Plan title').props.value).toBe('Other plan');
  });
});

describe('Milestone', () => {
  const TITLE = 'e.g. Build Running Habit';
  const onSave = jest.fn();
  beforeEach(() => onSave.mockClear());
  const form = (over: Partial<React.ComponentProps<typeof MilestoneSheet>>) => (
    <MilestoneSheet mode="edit" milestones={[]} trackers={[]} goals={[]} planStartDate="2026-12-01" isOpen onClose={() => {}} onSave={onSave} {...over} />
  );

  test('replaced milestones keep the typed title, and saving keeps what changed elsewhere', () => {
    const first = milestone('one');
    show(form({ milestone: first, milestones: [first] }));
    type(TITLE, 'My milestone');
    // The page holds on to the milestone it opened; only the list is replaced.
    const changed = milestone('one', { title: 'Renamed elsewhere', startDate: '2026-12-08', plannedEndDate: '2026-12-14', status: 'completed', actualCompletedDate: '2026-12-13' });
    show(form({ milestone: first, milestones: [changed] }));
    expect(field(TITLE).props.value).toBe('My milestone');
    press('Save changes');
    expect(onSave.mock.calls[0][0]).toMatchObject({ title: 'My milestone', startDate: '2026-12-08', status: 'completed', actualCompletedDate: '2026-12-13' });
  });

  test('a new milestone keeps its typed title and still starts after the last one', () => {
    const last = milestone('one');
    show(form({ mode: 'create', milestones: [last] }));
    type(TITLE, 'My milestone');
    show(form({ mode: 'create', milestones: [{ ...last, plannedEndDate: '2026-12-20' }] }));
    expect(field(TITLE).props.value).toBe('My milestone');
    press('Add milestone');
    expect(onSave.mock.calls[0][0]).toMatchObject({ title: 'My milestone', startDate: '2026-12-21' });
  });

  test('closing and reopening, or opening another milestone, fills the form again', () => {
    const list = [milestone('one'), milestone('two', { sortOrder: 1 })];
    show(form({ milestone: list[0], milestones: list }));
    type(TITLE, 'Abandoned');
    show(form({ milestone: list[0], milestones: list, isOpen: false }));
    show(form({ milestone: list[0], milestones: list }));
    expect(field(TITLE).props.value).toBe('Week one');
    type(TITLE, 'Abandoned');
    show(form({ milestone: list[1], milestones: list }));
    expect(field(TITLE).props.value).toBe('Week two');
  });
});
