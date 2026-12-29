import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TOUCH_JOYSTICK_DEADZONE_PX,
  TOUCH_PITCH_MAX,
  TOUCH_PITCH_MIN,
  TouchSlotTracker,
  clampPitch,
  computeCameraRelativeMove,
  computeJoystickVector,
  isEmulatedMouseEvent,
} from './touchControlsHelpers.ts';

test('joystick respects 14px deadzone and scales analog speed smoothly', () => {
  const inside = computeJoystickVector(10, 9);
  assert.equal(inside.x, 0);
  assert.equal(inside.y, 0);
  assert.equal(inside.magnitude, 0);

  const mid = computeJoystickVector(0, -(TOUCH_JOYSTICK_DEADZONE_PX + 21));
  assert.ok(mid.y < -0.45 && mid.y > -0.55);
  assert.equal(mid.x, 0);

  const max = computeJoystickVector(120, 0);
  assert.equal(max.magnitude, 1);
  assert.equal(max.x, 1);
  assert.equal(max.knobX, 56);
});

test('pitch clamp prevents camera flipping upside down', () => {
  assert.equal(clampPitch(3.0), TOUCH_PITCH_MAX);
  assert.equal(clampPitch(-3.0), TOUCH_PITCH_MIN);
  assert.equal(clampPitch(0.25), 0.25);
});

test('camera-relative movement computes forward/back/strafe accurately', () => {
  const fwd = computeCameraRelativeMove(0, -1, 0);
  assert.ok(Math.abs(fwd.dx) < 1e-6);
  assert.ok(Math.abs(fwd.dz + 1) < 1e-6);

  const right = computeCameraRelativeMove(1, 0, 0);
  assert.ok(Math.abs(right.dx - 1) < 1e-6);
  assert.ok(Math.abs(right.dz) < 1e-6);

  const turnedFwd = computeCameraRelativeMove(0, -1, Math.PI / 2);
  assert.ok(Math.abs(turnedFwd.dx + 1) < 1e-6);
  assert.ok(Math.abs(turnedFwd.dz) < 1e-6);
});

test('left thumb only moves, right thumb only rotates, both together work, releasing one preserves the other', () => {
  const tracker = new TouchSlotTracker();
  const width = 1000;

  // Left drag only
  assert.equal(tracker.startTouch(1, 200, 400, width, 100)?.role, 'move');
  tracker.moveTouch(1, 200, 350);
  const leftOnly = tracker.consumeStep();
  assert.ok(leftOnly.joystick.y < 0);
  assert.equal(leftOnly.lookDx, 0);
  assert.equal(leftOnly.lookDy, 0);

  // Add right drag simultaneously
  assert.equal(tracker.startTouch(2, 750, 400, width, 120)?.role, 'look');
  tracker.moveTouch(1, 230, 340);
  tracker.moveTouch(2, 810, 370);
  const both = tracker.consumeStep();
  assert.ok(both.joystick.magnitude > 0);
  assert.equal(both.lookDx, 60);
  assert.equal(both.lookDy, -30);

  // Third extra thumb is ignored
  assert.equal(tracker.startTouch(3, 820, 420, width, 130), null);
  assert.equal(tracker.activeCount, 2);

  // Releasing left keeps right look alive
  const leftEnd = tracker.endTouch(1, 500);
  assert.equal(leftEnd?.isTap, false);
  tracker.moveTouch(2, 850, 380);
  const rightOnly = tracker.consumeStep();
  assert.equal(rightOnly.joystick.magnitude, 0);
  assert.equal(rightOnly.lookDx, 40);
  assert.equal(rightOnly.lookDy, 10);
});

test('two-finger pinch on right half produces zoom scale and short touch classifies as tap', () => {
  const tracker = new TouchSlotTracker();
  const width = 1000;

  // Short tap
  tracker.startTouch(10, 600, 300, width, 1000);
  tracker.moveTouch(10, 603, 304);
  const tapRes = tracker.endTouch(10, 1120);
  assert.equal(tapRes?.isTap, true);
  tracker.consumeStep();

  // Right-half pinch zoom
  tracker.startTouch(20, 700, 400, width, 2000);
  tracker.startTouch(21, 800, 400, width, 2010);
  tracker.moveTouch(21, 900, 400); // Fingers moved farther apart => zoom in (scale < 1)
  const pinch = tracker.consumeStep();
  assert.ok(pinch.pinchScale !== null && pinch.pinchScale < 1);
  assert.equal(pinch.lookDx, 0);
});

test('emulated mouse guard suppresses mouse events while touch active or within guard window', () => {
  assert.equal(isEmulatedMouseEvent(1000, 0, 1), true);
  assert.equal(isEmulatedMouseEvent(1200, 1000, 0), true);
  assert.equal(isEmulatedMouseEvent(1600, 1000, 0), false);
});
