export const XR_UNSUPPORTED_MESSAGE =
  'XR needs Android XR glasses or a headset in Chrome. Demo mode is on.';

export const XR_STATUS_CHECKING = 'Checking XR support...';
export const XR_STATUS_STARTING = 'Starting session...';
export const XR_STATUS_ENDED = 'XR session ended. Demo mode is ready.';

export const XR_OPTIONAL_FEATURES = [
  'hit-test',
  'anchors',
  'hand-tracking',
  'plane-detection',
  'dom-overlay',
] as const;

export const XR_REFERENCE_SPACE_FALLBACK_ORDER = [
  'local-floor',
  'local',
  'viewer',
] as const;

export type XRRefSpaceFallback = (typeof XR_REFERENCE_SPACE_FALLBACK_ORDER)[number];

export interface XRSessionAttempt {
  referenceSpaceType: XRRefSpaceFallback;
  init: XRSessionInit;
}

export interface XRNavigatorLike {
  isSessionSupported?: (mode: XRSessionMode) => Promise<boolean>;
  requestSession?: (mode: XRSessionMode, init?: XRSessionInit) => Promise<XRSession>;
}

export interface XRSupportCheckResult {
  supported: boolean;
  message: string;
  detail?: string;
}

export interface XRSessionFallbackSuccess {
  session: XRSession;
  referenceSpaceType: XRRefSpaceFallback;
  attemptsMade: number;
}

export function buildXRSessionAttempts(overlayRoot?: Element | null): XRSessionAttempt[] {
  return XR_REFERENCE_SPACE_FALLBACK_ORDER.map((refSpace) => {
    const optionalFeatures: string[] = [...XR_OPTIONAL_FEATURES];
    const init: XRSessionInit = {
      requiredFeatures: [refSpace],
      optionalFeatures,
    };
    if (overlayRoot) {
      (init as XRSessionInit & { domOverlay?: { root: Element } }).domOverlay = {
        root: overlayRoot,
      };
    }
    return {
      referenceSpaceType: refSpace,
      init,
    };
  });
}

export async function checkImmersiveARSupport(
  xr: XRNavigatorLike | undefined | null
): Promise<XRSupportCheckResult> {
  if (!xr || typeof xr.isSessionSupported !== 'function') {
    return {
      supported: false,
      message: XR_UNSUPPORTED_MESSAGE,
      detail: 'navigator.xr is unavailable in this browser.',
    };
  }

  try {
    const supported = await xr.isSessionSupported('immersive-ar');
    if (!supported) {
      return {
        supported: false,
        message: XR_UNSUPPORTED_MESSAGE,
        detail: 'immersive-ar is not supported on this device/browser.',
      };
    }
    return {
      supported: true,
      message: 'XR headset ready. Tap Enter XR to begin.',
    };
  } catch (err) {
    return {
      supported: false,
      message: XR_UNSUPPORTED_MESSAGE,
      detail: extractErrorDetail(err),
    };
  }
}

export function extractErrorDetail(error: unknown): string {
  if (error instanceof Error) {
    return error.message ? `${error.name}: ${error.message}` : error.name;
  }
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function isNonRetryableXRError(error: unknown): boolean {
  const name = error instanceof Error ? error.name : '';
  return name === 'NotAllowedError' || name === 'SecurityError';
}

export function formatXRErrorMessage(error: unknown): string {
  const detail = extractErrorDetail(error);
  const name = error instanceof Error ? error.name : '';

  if (name === 'NotAllowedError') {
    return `XR permission was denied or cancelled (${detail}). Try again or continue in Demo Mode.`;
  }
  if (name === 'SecurityError') {
    return `XR requires a secure HTTPS connection (${detail}). Demo Mode is ready.`;
  }
  if (name === 'InvalidStateError') {
    return `An XR session could not start right now (${detail}). Try again or use Demo Mode.`;
  }
  if (name === 'NotSupportedError') {
    return `This device could not start an AR session (${detail}). Use Demo Mode to explore the tavern.`;
  }
  return `Could not start XR session (${detail}). You can continue in Demo Mode or try again.`;
}

export async function requestARSessionWithFallback(
  xr: XRNavigatorLike,
  overlayRoot?: Element | null,
  onStatus?: (message: string, level: 'info' | 'warn') => void
): Promise<XRSessionFallbackSuccess> {
  if (typeof xr.requestSession !== 'function') {
    throw new Error('navigator.xr.requestSession is unavailable.');
  }

  const attempts = buildXRSessionAttempts(overlayRoot);
  let lastError: unknown;

  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    try {
      const label =
        i === 0
          ? XR_STATUS_STARTING
          : `Retrying XR with '${attempt.referenceSpaceType}' tracking...`;
      onStatus?.(label, 'info');

      const session = await xr.requestSession('immersive-ar', attempt.init);
      return {
        session,
        referenceSpaceType: attempt.referenceSpaceType,
        attemptsMade: i + 1,
      };
    } catch (err) {
      lastError = err;
      const detail = extractErrorDetail(err);
      if (isNonRetryableXRError(err)) {
        onStatus?.(`XR session blocked: ${detail}`, 'warn');
        throw err;
      }
      if (i < attempts.length - 1) {
        onStatus?.(
          `XR '${attempt.referenceSpaceType}' failed (${detail}); trying '${attempts[i + 1].referenceSpaceType}'...`,
          'warn'
        );
      }
    }
  }

  throw lastError ?? new Error('Unable to start an immersive-ar session.');
}
