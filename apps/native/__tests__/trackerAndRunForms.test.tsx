/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DAYS } from '@planr/core/lib/scheduleConstants';
import type { Schedule, Session } from '@planr/core/lib/scheduleTypes';
import PlanDetailView from '../src/components/plan/PlanDetailView';
import LogRunSheet from '../src/components/session/LogRunSheet';

// The iOS sheet is the system's own, which Jest doesn't have.
jest.mock('../src/components/ui/BottomSheet', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ children, footer, open }: { children: React.ReactNode; footer: React.ReactNode; open: boolean }) =>
      open ? (
        <View>
          {children}
          <View testID="footer">{footer}</View>
        </View>
      ) : null,
    SheetHeaderSlotContext: jest.requireActual('react').createContext(null),
  };
});

jest.useFakeTimers();

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
let root: ReactTestRenderer.ReactTestRenderer;
function render(element: React.ReactElement) {
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={metrics}>{element}</SafeAreaProvider>);
  });
}
afterEach(() => ReactTestRenderer.act(() => root.unmount()));

type Node = ReactTestRenderer.ReactTestInstance;
const textOf = (node: Node): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const field = (label: string) => root.root.find((n) => (n.props.accessibilityLabel === label || n.props.label === label) && typeof n.props.onChangeText === 'function' && typeof n.type !== 'string');
const type = (label: string, text: string) => ReactTestRenderer.act(() => field(label).props.onChangeText(text));
const footer = () => root.root.findAllByProps({ testID: 'footer' })[0];
const press = (label: string, within = root.root) =>
  ReactTestRenderer.act(() => within.findAll((n) => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || textOf(n) === label))[0].props.onPress());

test("return on a new tracker's name only closes the keyboard", () => {
  const onAddTracker = jest.fn();
  const none = () => {};
  const plan = { id: 'p1', title: 'Cut', items: [], endDate: '2027-03-01' };
  const schedule = { goals: [], plans: [plan], progressTrackers: [], metricEntries: [], milestones: [], routines: [], categories: [], activities: Object.fromEntries(DAYS.map((d) => [d, []])), preferences: {} } as unknown as Schedule;
  render(
    <PlanDetailView
      plan={schedule.plans[0]} schedule={schedule} milestones={[]} onAddTracker={onAddTracker}
      onAddTask={none} onEditTask={none} onDeleteLinkedTask={none} onDeleteTaskSlot={none} onUpdateTracker={none} onDeleteTracker={none}
      onOpenAddEntry={none} onDeleteEntry={none} onAddMilestone={none} onUpdateMilestone={none} onDeleteMilestone={none} onMoveMilestone={none} onCompleteMilestone={none}
    />,
  );
  press('Add tracker');
  type('Tracker name', 'Weight');
  ReactTestRenderer.act(() => field('Tracker name').props.onSubmitEditing?.());
  expect(onAddTracker).not.toHaveBeenCalled();
  press('Create tracker', footer()); // the plan page has a button of the same name
  expect(onAddTracker).toHaveBeenCalledTimes(1);
});

test("a run that can't be saved says why beside the save button", () => {
  const onSave = jest.fn();
  const session = { id: 's1', title: 'Easy run', tasks: [] } as unknown as Session;
  render(<LogRunSheet open session={session} onSave={onSave} onClose={() => {}} />);
  type('Distance (km)', '');
  expect(textOf(footer())).not.toContain('Enter');
  press('Save run', footer());
  expect(textOf(footer())).toContain('Enter how far you ran.');
  type('Distance (km)', '5');
  expect(textOf(footer())).toContain('Enter how long it took.');
  type('Minutes', '30');
  expect(textOf(footer())).not.toContain('Enter');
  press('Save run', footer());
  expect(onSave).toHaveBeenCalledTimes(1);
});
