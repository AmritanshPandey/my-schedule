/**
 * @format
 */

import React from 'react';
import { DeviceEventEmitter, Dimensions, StyleSheet } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DAYS } from '@planr/core/lib/scheduleConstants';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import AssistantView from '../src/components/assistant/AssistantView';
import { footerLift, footerSink } from '../src/lib/keyboard';

jest.useFakeTimers();

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

test('the composer is lifted by the keyboard, less the home indicator inset it no longer needs', () => {
  expect(footerSink(34)).toBe(22);
  expect(footerSink(0)).toBe(0);
  expect(footerLift(336, 34)).toBe(314);
  expect(footerLift(260, 0)).toBe(260);
  expect(footerLift(0, 34)).toBe(0);
});

test('the Assistant says it can make mistakes, and its conversation ends above the open keyboard', () => {
  const none = () => {};
  const schedule = { goals: [], plans: [], progressTrackers: [], metricEntries: [], milestones: [], routines: [], categories: [], activities: Object.fromEntries(DAYS.map((d) => [d, []])), preferences: {} } as unknown as Schedule;
  let root!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={metrics}>
        <AssistantView
          open onClose={none} schedule={schedule} setSchedule={none} onOpenPlan={none} onEditTask={none} onEditNew={none}
          onPlanWeek={none} onNavigate={none} onToast={none}
        />
      </SafeAreaProvider>,
    );
  });
  // Always on screen, whatever the step.
  expect(root.root.findAll((n) => n.props.children === 'Can make mistakes. Check its answers.').length).toBeGreaterThan(0);

  const bodyHeight = () => StyleSheet.flatten(root.root.findAllByProps({ testID: 'assistant-body' })[0].props.style).height;
  const keyboard = (event: string, height: number) =>
    ReactTestRenderer.act(() => {
      DeviceEventEmitter.emit(event, { duration: 250, easing: 'keyboard', endCoordinates: { screenX: 0, screenY: 844 - height, width: 390, height } });
    });

  const full = Dimensions.get('window').height - 47 - 10;
  expect(bodyHeight()).toBe(full);
  keyboard('keyboardWillShow', 336);
  expect(bodyHeight()).toBe(full - 314);
  keyboard('keyboardWillShow', 380); // the emoji keyboard is taller
  expect(bodyHeight()).toBe(full - 358);
  keyboard('keyboardWillHide', 0);
  expect(bodyHeight()).toBe(full);
  ReactTestRenderer.act(() => root.unmount());
});
