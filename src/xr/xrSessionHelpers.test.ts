import assert from 'node:assert/strict';
import test from 'node:test';

import {
  XR_OPTIONAL_FEATURES,
  XR_UNSUPPORTED_MESSAGE,
  buildXRSessionAttempts,
  checkImmersiveARSupport,
  formatXRErrorMessage,
  requestARSessionWithFallback,
} from './xrSessionHelpers.ts';

test('checkImmersiveARSupport returns unsupported message when navigator.xr is absent', async () => {
  const res = await checkImmersiveARSupport(undefined);
  assert.equal(res.supported, false);
  assert.equal(res.message, XR_UNSUPPORTED_MESSAGE);
});

test('checkImmersiveARSupport handles false and rejected isSessionSupported', async () => {
  const falseRes = await checkImmersiveARSupport({
    isSessionSupported: async () => false,
  });
  assert.equal(falseRes.supported, false);
  assert.equal(falseRes.message, XR_UNSUPPORTED_MESSAGE);

  const errRes = await checkImmersiveARSupport({
    isSessionSupported: async () => {
      throw new Error('XR runtime unavailable');
    },
  });
  assert.equal(errRes.supported, false);
  assert.equal(errRes.message, XR_UNSUPPORTED_MESSAGE);
  assert.match(errRes.detail ?? '', /XR runtime unavailable/);

  const okRes = await checkImmersiveARSupport({
    isSessionSupported: async (mode) => mode === 'immersive-ar',
  });
  assert.equal(okRes.supported, true);
});

test('buildXRSessionAttempts uses local-floor -> local -> viewer and puts extra features in optionalFeatures', () => {
  const attempts = buildXRSessionAttempts(null);
  assert.deepEqual(
    attempts.map((a) => a.referenceSpaceType),
    ['local-floor', 'local', 'viewer']
  );

  for (const attempt of attempts) {
    assert.deepEqual(attempt.init.requiredFeatures, [attempt.referenceSpaceType]);
    for (const opt of XR_OPTIONAL_FEATURES) {
      assert.ok(
        attempt.init.optionalFeatures?.includes(opt),
        `Expected optionalFeatures to include ${opt}`
      );
    }
  }
});

test('requestARSessionWithFallback falls back from local-floor to local to viewer', async () => {
  const seenRequired: string[][] = [];
  const fakeSession = { end: async () => {} } as unknown as XRSession;

  const result = await requestARSessionWithFallback({
    requestSession: async (_mode, init) => {
      seenRequired.push([...(init?.requiredFeatures ?? [])]);
      if (init?.requiredFeatures?.includes('local-floor')) {
        const e = new Error('local-floor unavailable');
        e.name = 'NotSupportedError';
        throw e;
      }
      if (init?.requiredFeatures?.includes('local')) {
        const e = new Error('local unavailable');
        e.name = 'NotSupportedError';
        throw e;
      }
      return fakeSession;
    },
  });

  assert.equal(result.session, fakeSession);
  assert.equal(result.referenceSpaceType, 'viewer');
  assert.equal(result.attemptsMade, 3);
  assert.deepEqual(seenRequired, [['local-floor'], ['local'], ['viewer']]);
});

test('requestARSessionWithFallback does not retry NotAllowedError', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      requestARSessionWithFallback({
        requestSession: async () => {
          calls++;
          const e = new Error('User dismissed permission prompt');
          e.name = 'NotAllowedError';
          throw e;
        },
      }),
    /User dismissed permission prompt/
  );
  assert.equal(calls, 1);
});

test('formatXRErrorMessage produces plain-language messages with details', () => {
  const denied = new Error('Permission denied');
  denied.name = 'NotAllowedError';
  assert.match(formatXRErrorMessage(denied), /permission was denied/i);
  assert.match(formatXRErrorMessage(denied), /Demo Mode/i);

  const notSupported = new Error('No AR device');
  notSupported.name = 'NotSupportedError';
  assert.match(formatXRErrorMessage(notSupported), /could not start an AR session/i);
  assert.match(formatXRErrorMessage(notSupported), /No AR device/);
});
