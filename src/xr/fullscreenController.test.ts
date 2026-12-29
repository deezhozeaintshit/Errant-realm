import assert from 'node:assert/strict';
import test from 'node:test';

import {
  exitBorderlessFullscreen,
  readViewportSize,
  requestBorderlessFullscreen,
} from './fullscreenHelpers.ts';

test('readViewportSize prefers visualViewport dimensions and falls back to window inner size', () => {
  assert.deepEqual(
    readViewportSize({
      innerWidth: 800,
      innerHeight: 400,
      visualViewport: { width: 844.4, height: 390.2 } as VisualViewport,
    }),
    { width: 844, height: 390 }
  );

  assert.deepEqual(
    readViewportSize({
      innerWidth: 1280,
      innerHeight: 720,
      visualViewport: null,
    }),
    { width: 1280, height: 720 }
  );
});

test('requestBorderlessFullscreen hides navigation UI, locks landscape, and never throws on denial', async () => {
  const calls: string[] = [];
  const entered = await requestBorderlessFullscreen(
    {
      requestFullscreen: async (opts?: FullscreenOptions) => {
        calls.push(`fs:${opts?.navigationUI}`);
      },
    } as unknown as HTMLElement,
    {
      lock: async (dir: string) => {
        calls.push(`lock:${dir}`);
      },
    } as never
  );

  assert.equal(entered, true);
  assert.deepEqual(calls, ['fs:hide', 'lock:landscape']);

  const denied = await requestBorderlessFullscreen(
    {
      requestFullscreen: async () => {
        throw new Error('Permissions policy denied fullscreen');
      },
    } as unknown as HTMLElement,
    {
      lock: async () => {
        throw new Error('Orientation lock unsupported');
      },
    } as never
  );
  assert.equal(denied, false);
});

test('exitBorderlessFullscreen exits safely and unlocks orientation without throwing', async () => {
  const calls: string[] = [];
  await exitBorderlessFullscreen(
    {
      fullscreenElement: {},
      exitFullscreen: async () => {
        calls.push('exitFullscreen');
      },
    } as unknown as Document,
    {
      unlock: () => {
        calls.push('unlock');
      },
    } as never
  );
  assert.deepEqual(calls, ['exitFullscreen', 'unlock']);
});
