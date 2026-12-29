export const TOUCH_JOYSTICK_DEADZONE_PX = 14;
export const TOUCH_JOYSTICK_MAX_RADIUS_PX = 56;
export const TOUCH_TAP_MAX_MOVE_PX = 12;
export const TOUCH_TAP_MAX_DURATION_MS = 320;
export const TOUCH_PITCH_MIN = -0.95;
export const TOUCH_PITCH_MAX = 0.95;
export const TOUCH_ZOOM_MIN_RADIUS = 0.85;
export const TOUCH_ZOOM_MAX_RADIUS = 3.6;
export const EMULATED_MOUSE_GUARD_MS = 500;

export type TouchZone = 'left' | 'right';

export interface JoystickVector {
  /** Strafe axis in [-1, 1], negative = left, positive = right */
  x: number;
  /** Forward/back axis in [-1, 1], negative = forward (thumb up), positive = backward (thumb down) */
  y: number;
  magnitude: number;
  knobX: number;
  knobY: number;
}

export function classifyTouchZone(clientX: number, viewportWidth: number): TouchZone {
  return clientX < viewportWidth * 0.5 ? 'left' : 'right';
}

export function clampPitch(pitchRad: number): number {
  if (pitchRad < TOUCH_PITCH_MIN) return TOUCH_PITCH_MIN;
  if (pitchRad > TOUCH_PITCH_MAX) return TOUCH_PITCH_MAX;
  return pitchRad;
}

export function computeJoystickVector(
  dx: number,
  dy: number,
  deadzonePx = TOUCH_JOYSTICK_DEADZONE_PX,
  maxRadiusPx = TOUCH_JOYSTICK_MAX_RADIUS_PX
): JoystickVector {
  const dist = Math.hypot(dx, dy);
  if (dist <= 0) {
    return { x: 0, y: 0, magnitude: 0, knobX: 0, knobY: 0 };
  }

  const clampedDist = Math.min(dist, maxRadiusPx);
  const nx = dx / dist;
  const ny = dy / dist;
  const knobX = nx * clampedDist;
  const knobY = ny * clampedDist;

  if (dist <= deadzonePx) {
    return { x: 0, y: 0, magnitude: 0, knobX, knobY };
  }

  const span = Math.max(1, maxRadiusPx - deadzonePx);
  const mag = Math.min(1, (clampedDist - deadzonePx) / span);
  return {
    x: nx * mag,
    y: ny * mag,
    magnitude: mag,
    knobX,
    knobY,
  };
}

/**
 * Computes horizontal world-space movement delta relative to camera yaw.
 * Three.js cameras look down -Z when yaw === 0.
 * joyY < 0 (thumb pushed up) moves forward; joyX > 0 moves right.
 */
export function computeCameraRelativeMove(
  joyX: number,
  joyY: number,
  yawRad: number
): { dx: number; dz: number } {
  const forwardX = -Math.sin(yawRad);
  const forwardZ = -Math.cos(yawRad);
  const rightX = Math.cos(yawRad);
  const rightZ = -Math.sin(yawRad);
  const forwardInput = -joyY;
  return {
    dx: forwardX * forwardInput + rightX * joyX,
    dz: forwardZ * forwardInput + rightZ * joyX,
  };
}

export function isEmulatedMouseEvent(
  nowMs: number,
  lastTouchMs: number,
  activeTouchCount: number,
  guardMs = EMULATED_MOUSE_GUARD_MS
): boolean {
  if (activeTouchCount > 0) return true;
  if (lastTouchMs <= 0) return false;
  return nowMs - lastTouchMs < guardMs;
}

export interface TrackedTouch {
  id: number;
  role: 'move' | 'look' | 'pinch';
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startTime: number;
  movedDistance: number;
}

export interface TouchFrameStep {
  joystick: JoystickVector;
  lookDx: number;
  lookDy: number;
  pinchScale: number | null;
}

/**
 * Tracks up to two active touch identifiers strictly independently:
 * - Left-half touch owns 'move' (virtual joystick).
 * - Right-half touch owns 'look' (yaw/pitch) and optional second right-half touch owns 'pinch'.
 * - Any extra thumbs beyond two active tracked touches are ignored.
 * - Releasing one thumb never cancels the other.
 */
export class TouchSlotTracker {
  private readonly slots = new Map<number, TrackedTouch>();
  private lastPinchDistance: number | null = null;
  private pendingLookDx = 0;
  private pendingLookDy = 0;
  private pendingPinchScale: number | null = null;

  public get activeCount(): number {
    return this.slots.size;
  }

  public getMoveTouch(): TrackedTouch | undefined {
    for (const t of this.slots.values()) {
      if (t.role === 'move') return t;
    }
    return undefined;
  }

  public getLookTouch(): TrackedTouch | undefined {
    for (const t of this.slots.values()) {
      if (t.role === 'look') return t;
    }
    return undefined;
  }

  public getPinchTouch(): TrackedTouch | undefined {
    for (const t of this.slots.values()) {
      if (t.role === 'pinch') return t;
    }
    return undefined;
  }

  public startTouch(
    id: number,
    clientX: number,
    clientY: number,
    viewportWidth: number,
    nowMs: number
  ): TrackedTouch | null {
    // Ignore extra thumbs beyond two active touches
    if (this.slots.has(id) || this.slots.size >= 2) {
      return null;
    }

    const zone = classifyTouchZone(clientX, viewportWidth);
    let role: TrackedTouch['role'] | null = null;

    if (zone === 'left' && !this.getMoveTouch()) {
      role = 'move';
    } else if (zone === 'right') {
      if (!this.getLookTouch()) {
        role = 'look';
      } else if (!this.getPinchTouch()) {
        role = 'pinch';
      }
    }

    if (!role) return null;

    const tracked: TrackedTouch = {
      id,
      role,
      startX: clientX,
      startY: clientY,
      lastX: clientX,
      lastY: clientY,
      startTime: nowMs,
      movedDistance: 0,
    };
    this.slots.set(id, tracked);

    const look = this.getLookTouch();
    const pinch = this.getPinchTouch();
    if (look && pinch) {
      this.lastPinchDistance = Math.hypot(
        look.lastX - pinch.lastX,
        look.lastY - pinch.lastY
      );
    }

    return tracked;
  }

  public moveTouch(id: number, clientX: number, clientY: number): TrackedTouch | null {
    const t = this.slots.get(id);
    if (!t) return null;

    const dx = clientX - t.lastX;
    const dy = clientY - t.lastY;
    t.lastX = clientX;
    t.lastY = clientY;
    t.movedDistance = Math.max(
      t.movedDistance,
      Math.hypot(clientX - t.startX, clientY - t.startY)
    );

    const look = this.getLookTouch();
    const pinch = this.getPinchTouch();
    if (look && pinch && (t.role === 'look' || t.role === 'pinch')) {
      const dist = Math.hypot(look.lastX - pinch.lastX, look.lastY - pinch.lastY);
      if (this.lastPinchDistance && this.lastPinchDistance > 0 && dist > 0) {
        const scale = this.lastPinchDistance / dist;
        this.pendingPinchScale = (this.pendingPinchScale ?? 1) * scale;
      }
      this.lastPinchDistance = dist;
      return t;
    }

    if (t.role === 'look') {
      this.pendingLookDx += dx;
      this.pendingLookDy += dy;
    }

    return t;
  }

  public endTouch(
    id: number,
    nowMs: number
  ): { ended: TrackedTouch; isTap: boolean } | null {
    const t = this.slots.get(id);
    if (!t) return null;
    this.slots.delete(id);

    if (t.role === 'look') {
      const pinch = this.getPinchTouch();
      if (pinch) {
        pinch.role = 'look';
      }
      this.lastPinchDistance = null;
    } else if (t.role === 'pinch') {
      this.lastPinchDistance = null;
    }

    const duration = nowMs - t.startTime;
    const isTap =
      t.movedDistance <= TOUCH_TAP_MAX_MOVE_PX &&
      duration <= TOUCH_TAP_MAX_DURATION_MS;

    if (isTap && t.role === 'look') {
      this.pendingLookDx = 0;
      this.pendingLookDy = 0;
    }

    return { ended: t, isTap };
  }

  public consumeStep(): TouchFrameStep {
    const move = this.getMoveTouch();
    const joystick = move
      ? computeJoystickVector(move.lastX - move.startX, move.lastY - move.startY)
      : { x: 0, y: 0, magnitude: 0, knobX: 0, knobY: 0 };

    const step: TouchFrameStep = {
      joystick,
      lookDx: this.pendingLookDx,
      lookDy: this.pendingLookDy,
      pinchScale: this.pendingPinchScale,
    };

    this.pendingLookDx = 0;
    this.pendingLookDy = 0;
    this.pendingPinchScale = null;
    return step;
  }

  public reset(): void {
    this.slots.clear();
    this.lastPinchDistance = null;
    this.pendingLookDx = 0;
    this.pendingLookDy = 0;
    this.pendingPinchScale = null;
  }
}
