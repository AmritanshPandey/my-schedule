/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { emptySchedule } from '@planr/core/lib/scheduleMigrate';
import AssistantView from '../src/components/assistant/AssistantView';
import { storage } from '../src/storage/mmkv';

const mockAsk = jest.fn();
jest.mock('../src/lib/ai/assistantSession', () => ({
  ...jest.requireActual('../src/lib/ai/assistantSession'),
  useConversation: () => ({ ask: mockAsk, askOnce: mockAsk, cancel: () => {}, reset: () => {}, streaming: null }),
}));
jest.mock('../src/lib/ai/onDeviceAI', () => ({
  ...jest.requireActual('../src/lib/ai/onDeviceAI'),
  useOnDeviceAI: () => ({ ready: true, enabled: true, availability: 'available', message: null }),
}));

// The iOS sheet is the system's own, which Jest doesn't have.
jest.mock('../src/components/ui/BottomSheet', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => (
      <View>
        {children}
        {footer}
      </View>
    ),
    SheetHeaderSlotContext: jest.requireActual('react').createContext(null),
  };
});

jest.useFakeTimers();

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
let root: ReactTestRenderer.ReactTestRenderer;
type Node = ReactTestRenderer.ReactTestInstance;
const textOf = (node: Node): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const act = (fn: () => void) =>
  ReactTestRenderer.act(async () => {
    fn();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    jest.advanceTimersByTime(3000);
  });
const button = (label: string) => root.root.findAll((n) => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || textOf(n) === label))[0];
const tap = (label: string) => act(() => button(label).props.onPress());
const send = (text: string) => act(() => root.root.find((n) => n.props.testID === 'assistant-input' && typeof n.type !== 'string').props.onSubmitEditing({ nativeEvent: { text } }));
/** The draft on screen, as it's kept between visits. */
const convo = () => JSON.parse(storage.getString('planr:assistant:v2') ?? '{}');
/** Its last message in full: on screen it types itself in. */
const said = (): string => convo().messages.at(-1).text;

const draft = (weeks: number, start: number, goal: number, over = {}) => ({
  ok: true,
  value: { goalTitle: 'Get leaner', planTitle: 'Lean plan', summary: 'Eat well and move.', weeks, icon: 'run', measure: { label: 'Body weight', unit: 'kg', start, goal }, ...over },
});

async function open(...answers: unknown[]) {
  storage.clearAll();
  mockAsk.mockReset();
  mockAsk.mockResolvedValueOnce({ ok: true, value: { questions: [] } });
  for (const a of answers) mockAsk.mockResolvedValueOnce(a);
  await act(() => {
    root = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={metrics}>
        <AssistantView open onClose={() => {}} schedule={emptySchedule()} setSchedule={() => {}} onOpenPlan={() => {}} onEditTask={() => {}} onEditNew={() => {}} onPlanWeek={() => {}} onNavigate={() => {}} onToast={() => {}} />
      </SafeAreaProvider>,
    );
  });
}
afterEach(() => ReactTestRenderer.act(() => root.unmount()));

test('a drafted target that is too fast for their deadline is refused', async () => {
  await open(draft(6, 90, 70));
  await send('Get fit in 6 weeks');
  expect(convo().goal).toBeUndefined();
  expect(said()).toContain("Losing 20 kg in 6 weeks isn't safe");
});

test('with no deadline, a drafted target gets the shortest safe length', async () => {
  await open(draft(6, 90, 70));
  await send('Get fit and healthy');
  expect(convo().goal.weeks).toBe(20);
});

test('an edit that asks for too much keeps the card as it was', async () => {
  await open(draft(10, 90, 85), draft(10, 90, 60));
  await send('Get fit in 10 weeks');
  expect(convo().measure.goal).toBe(85);
  await send('make it lose 30 kg');
  expect(said()).toContain("Losing 30 kg in 10 weeks isn't safe");
  expect(said()).toContain('I kept the plan as it was.');
  expect(convo().measure.goal).toBe(85);
});

test('a card edited by hand is checked before moving on', async () => {
  await open(draft(6, 90, 85));
  await send('Get fit in 6 weeks');
  await tap('Body weight: 90 → 85 kgTracked as you go');
  for (let i = 0; i < 4; i++) await tap('Less goal');
  expect(convo().measure.goal).toBe(83);
  await tap('Looks good');
  expect(convo().stage).toBe('goal');
  expect(said()).toContain('Give it at least 7 weeks');
  await tap('Body weight: 90 → 83 kgTracked as you go');
  for (let i = 0; i < 4; i++) await tap('More goal');
  await tap('Looks good');
  expect(convo().stage).toBe('prefs');
});
