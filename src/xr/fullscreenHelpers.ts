export interface FullscreenDocumentLike {
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  exitFullscreen?: () => Promise<void> | void;
  webkitExitFullscreen?: () => Promise<void> | void;
}

export interface FullscreenElementLike {
  requestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
  webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
}

export interface LockableOrientationLike {
  lock?: (orientation: 'landscape' | 'portrait' | 'any') => Promise<void>;
  unlock?: () => void;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export function readViewportSize(win: {
  innerWidth?: number;
  innerHeight?: number;
  visualViewport?: { width: number; height: number } | null;
}): ViewportSize {
  const vv = win.visualViewport;
  const width = Math.max(1, Math.round(vv?.width || win.innerWidth || 1));
  const height = Math.max(1, Math.round(vv?.height || win.innerHeight || 1));
  return { width, height };
}

export function isDocumentFullscreen(doc?: FullscreenDocumentLike): boolean {
  if (!doc) return false;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export async function requestBorderlessFullscreen(
  el?: FullscreenElementLike | null,
  orientation?: LockableOrientationLike | null
): Promise<boolean> {
  let entered = false;
  try {
    if (el && typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      entered = true;
    } else if (el && typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      entered = true;
    }
  } catch (err) {
    // Fullscreen may be denied by browser policy/iframe; continue without blanking.
    console.warn('[ErrantRealm Fullscreen] Fullscreen request declined; continuing:', err);
  }

  try {
    if (orientation && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
    }
  } catch {
    // Silently ignore orientation lock failures.
  }

  return entered;
}

export async function exitBorderlessFullscreen(
  doc?: FullscreenDocumentLike | null,
  orientation?: LockableOrientationLike | null
): Promise<void> {
  try {
    if (doc?.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (doc?.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // ignore exit errors
  }

  try {
    orientation?.unlock?.();
  } catch {
    // silently ignore unlock failures
  }
}
