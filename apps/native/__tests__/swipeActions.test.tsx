import { IconCheck, IconX } from '@tabler/icons-react-native';
import { Text, View } from 'react-native';
import ReactTestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';
import SwipeActions from '../src/components/ui/SwipeActions';

// Jest swaps Animated for a mock whose springs finish at once; these tests are
// about a spring cut short, so they need the real one.
jest.mock('react-native/Libraries/Utilities/Platform', () => {
  const actual = jest.requireActual('react-native/Libraries/Utilities/Platform');
  Object.defineProperty(actual.default, 'isDisableAnimations', { value: false });
  return actual;
});

jest.useFakeTimers();

const onMissed = jest.fn();
const onDone = jest.fn();

let clock = 1000;
/** A one-finger touch at `pageX`, shaped the way PanResponder reads it. */
function touch(pageX: number, startX: number, active = true) {
  clock += 16;
  const point = {
    touchActive: active,
    startPageX: startX,
    startPageY: 0,
    startTimeStamp: 1,
    currentPageX: pageX,
    currentPageY: 0,
    currentTimeStamp: clock,
    previousPageX: startX,
    previousPageY: 0,
    previousTimeStamp: clock - 16,
  };
  return {
    nativeEvent: { touches: active ? [{}] : [], pageX, pageY: 0 },
    touchHistory: { touchBank: [point], numberActiveTouches: active ? 1 : 0, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: clock },
  };
}

function render() {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(
      <SwipeActions
        left={{ label: 'Missed', icon: IconX, tone: 'missed', onCommit: onMissed }}
        right={{ label: 'Done', icon: IconCheck, tone: 'done', onCommit: onDone }}
      >
        <Text>Card</Text>
      </SwipeActions>,
    );
  });
  const card = () => tree.root.findAll((n: ReactTestInstance) => !!n.props.onResponderGrant)[0].props;
  const clipped = () => /overflow-hidden/.test(tree.root.findByType(SwipeActions).findAllByType(View)[0].props.className);
  const grab = () =>
    act(() => {
      card().onStartShouldSetResponderCapture(touch(200, 200));
      card().onResponderGrant(touch(200, 200));
    });
  const drag = (dx: number) => act(() => card().onResponderMove(touch(200 + dx, 200)));
  const release = () => act(() => card().onResponderRelease(touch(200, 200, false)));
  return { clipped, grab, drag, release };
}

const wait = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

describe('SwipeActions clipping', () => {
  it.each([-50, 50])('clips the card while it is held at %i, and lets go once it is back', (dx) => {
    const row = render();
    expect(row.clipped()).toBe(false);
    row.grab();
    row.drag(dx);
    expect(row.clipped()).toBe(true);
    row.release();
    wait(2000);
    expect(row.clipped()).toBe(false);
  });

  // The preset's native animation module reports a spring done after 16ms, so
  // 10ms in is mid-spring.
  it.each([-50, 50])('stays clipped when the card is caught mid-spring and held at %i', (dx) => {
    const row = render();
    row.grab();
    row.drag(dx);
    row.release();
    wait(10);
    row.grab();
    row.drag(dx);
    wait(2000);
    expect(row.clipped()).toBe(true);
    row.release();
    wait(2000);
    expect(row.clipped()).toBe(false);
  });

  it('stays clipped when the card is caught mid-spring before the finger moves again', () => {
    const row = render();
    row.grab();
    row.drag(-50);
    row.release();
    wait(10);
    row.grab();
    wait(2000);
    expect(row.clipped()).toBe(true);
  });
});
