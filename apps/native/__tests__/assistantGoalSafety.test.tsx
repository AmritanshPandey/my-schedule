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

const milestones = (weeks: number) => ({ ok: true, value: { milestones: [1, 2, 3].map((i) => ({ title: `Checkpoint ${i}`, week: Math.round((weeks * i) / 3) })) } });
const phases = { ok: true, value: { phases: [1, 2, 3].map(() => ({ sessions: [{ title: 'Brisk walk', sessionsPerWeek: 3, minutes: 30 }] })) } };
// Days and time said up front, so the app has nothing of its own to ask.
const SAID = ', 3 mornings a week';

test('a drafted target that is too fast for their deadline is refused', async () => {
  await open(draft(6, 90, 70));
  await send(`Get fit in 6 weeks${SAID}`);
  expect(convo().goal).toBeUndefined();
  expect(said()).toContain("Losing 20 kg in 6 weeks isn't safe");
});

test('with no deadline, a drafted target gets the shortest safe length', async () => {
  await open(draft(6, 90, 70), milestones(20), phases);
  await send(`Get fit and healthy${SAID}`);
  expect(convo().stage).toBe('plan');
  expect(convo().goal.weeks).toBe(20);
  expect(convo().milestones.at(-1).week).toBe(20);
});

test('an edit that asks for too much keeps the card as it was', async () => {
  await open(draft(10, 90, 85), milestones(10), phases, draft(10, 90, 60));
  await send(`Get fit in 10 weeks${SAID}`);
  expect(convo().measure.goal).toBe(85);
  await send('make it lose 30 kg');
  expect(said()).toContain("Losing 30 kg in 10 weeks isn't safe");
  expect(said()).toContain('I kept the plan as it was.');
  expect(convo().measure.goal).toBe(85);
});

test('a card edited by hand is checked before the plan is created', async () => {
  await open(draft(6, 90, 85), milestones(6), phases);
  await send(`Get fit in 6 weeks${SAID}`);
  await tap('Body weight: 90 → 85 kgTracked as you go');
  for (let i = 0; i < 4; i++) await tap('Less goal');
  expect(convo().measure.goal).toBe(83);
  await tap('Create plan');
  expect(convo().stage).toBe('plan');
  expect(said()).toContain('Give it at least 7 weeks');
  await tap('Body weight: 90 → 83 kgTracked as you go');
  for (let i = 0; i < 4; i++) await tap('More goal');
  await tap('Create plan');
  expect(convo().stage).toBe('start');
  expect(said()).toMatch(/^Created “Lean plan”/);
});

test('one message, no taps in between: questions only for what was left out, then the whole draft', async () => {
  await open(milestones(15), phases);
  mockAsk.mockReset();
  // The model asks the deadline and target again; both were said, so neither is shown.
  mockAsk.mockResolvedValueOnce({ ok: true, value: { questions: [{ question: 'When is the wedding?', kind: 'text' }, { question: 'How much weight do you want to lose?', kind: 'number', unit: 'kg' }, { question: 'Any injuries?', kind: 'text' }] } });
  mockAsk.mockResolvedValueOnce(draft(15, 80, 75));
  mockAsk.mockResolvedValueOnce(milestones(15));
  mockAsk.mockResolvedValueOnce(phases);
  await send('Lose 5 kg before my wedding in April, 3 mornings a week');
  expect(said()).toContain('Any injuries?');
  expect(convo().intake.map((q: { question: string }) => q.question)).toEqual(['Any injuries?']);
  await send('None');
  expect(convo().stage).toBe('plan');
  expect(convo().prefs).toEqual({ daysPerWeek: 3, partOfDay: 'morning' });
  expect(convo().phases[0].sessions[0].startTime).toMatch(/AM$/);
  expect(mockAsk).toHaveBeenCalledTimes(4);
});

test('days and time not said: the app asks them with chips', async () => {
  await open();
  mockAsk.mockReset();
  mockAsk.mockResolvedValueOnce({ ok: true, value: { questions: [] } });
  mockAsk.mockResolvedValueOnce(draft(12, 80, 75));
  mockAsk.mockResolvedValueOnce(milestones(12));
  mockAsk.mockResolvedValueOnce(phases);
  await send('Lose 5 kg in 12 weeks');
  expect(said()).toContain('How many days a week can you give it?');
  await tap('4 days');
  expect(said()).toBe('What time of day suits you?');
  await tap('Evenings');
  expect(convo().stage).toBe('plan');
  expect(convo().prefs).toEqual({ daysPerWeek: 4, partOfDay: 'evening' });
});
