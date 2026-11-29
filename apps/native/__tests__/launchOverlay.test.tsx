/**
 * @format
 */

import React from 'react';
import { AccessibilityInfo } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import LaunchOverlay, { SWEEP_MS } from '../src/components/ui/LaunchOverlay';

let mounted: ReactTestRenderer.ReactTestRenderer | null = null;

async function render(ready: boolean) {
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(<LaunchOverlay ready={ready} />);
  });
  mounted = root;
  return root;
}

const overlay = (root: ReactTestRenderer.ReactTestRenderer) => root.root.findAll((n) => n.props.testID === 'launch-overlay');

// Unmounting stops the sweep, so no animation outlives its test.
afterEach(() => {
  ReactTestRenderer.act(() => mounted?.unmount());
  mounted = null;
  jest.restoreAllMocks();
});

test('the sweep fits the 0.6–1s launch budget', () => {
  expect(SWEEP_MS).toBeGreaterThanOrEqual(600);
  expect(SWEEP_MS).toBeLessThanOrEqual(1000);
});

test('holds the launch screen until the app is ready', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const root = await render(false);
  expect(overlay(root).length).toBeGreaterThan(0);
});

test('with Reduce Motion on, a ready app is shown at once', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const root = await render(false);
  expect(overlay(root).length).toBeGreaterThan(0);
  await ReactTestRenderer.act(async () => {
    root.update(<LaunchOverlay ready />);
  });
  expect(overlay(root)).toHaveLength(0);
});
