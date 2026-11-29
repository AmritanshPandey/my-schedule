/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import TimingChip from '../src/components/task/TimingChip';

test('the chip says what the title set, and ✕ hands it back', () => {
  const onUndo = jest.fn();
  let root!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<TimingChip label="6:00–7:00 AM · Mo We Fr" onUndo={onUndo} />);
  });
  expect(JSON.stringify(root.toJSON())).toContain('6:00–7:00 AM · Mo We Fr');
  const undo = root.root.find((n) => n.props.accessibilityLabel === 'Undo time from title' && typeof n.props.onPress === 'function');
  ReactTestRenderer.act(() => undo.props.onPress());
  expect(onUndo).toHaveBeenCalledTimes(1);
});
