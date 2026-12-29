import * as THREE from 'three';

import {
  TOUCH_ZOOM_MAX_RADIUS,
  TOUCH_ZOOM_MIN_RADIUS,
  TouchSlotTracker,
  clampPitch,
  computeCameraRelativeMove,
  isEmulatedMouseEvent,
} from './touchControlsHelpers.ts';

const MOVE_SPEED_MPS = 1.65;
const LOOK_SENSITIVITY = 0.0048;
const ZOOM_TARGET = new THREE.Vector3(0, 0.02, -1.3);
const HINT_SHOWN_SESSION_KEY = 'er_touch_hint_shown_v1';

export interface DemoTouchControlsOptions {
  canvas: HTMLElement;
  getCamera: () => THREE.Camera | undefined;
  isActive: () => boolean;
  onTapInteract: (ndcX: number, ndcY: number) => boolean;
  onAction: () => void;
  onOpenMenu: () => void;
}

/**
 * Full Android phone touch controls active strictly in Demo / non-XR mode.
 * - Left half: virtual joystick spawned where the thumb lands (14px deadzone, analog speed).
 * - Right half: smooth yaw/pitch look (clamped pitch, zero flip).
 * - Two fingers on right half: clamped zoom in/out.
 * - Short tap on canvas: raycast & interact with tapped 3D object (same as XR pinch).
 * - Bottom-right 56px buttons: INTERACT (center crosshair), ORB (action), MENU.
 * - Tracks each touch strictly by identifier; extra thumbs beyond 2 are ignored.
 * - Prevents emulated mouse events from touch so desktop WASD + mouse stay untouched.
 */
export class DemoTouchControls {
  private readonly tracker = new TouchSlotTracker();
  private readonly joyBase: HTMLDivElement;
  private readonly joyKnob: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private readonly buttonBar: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;

  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly zoomOffset = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();

  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private eulerInitialized = false;

  private lastTouchMs = 0;
  private hintTimer: number | null = null;
  private hintShownThisSession = false;
  private disposed = false;

  constructor(private readonly opts: DemoTouchControlsOptions) {
    // 1. Virtual joystick (hidden until left thumb lands)
    this.joyBase = document.createElement('div');
    this.joyBase.id = 'er-joy-base';
    this.joyBase.className = 'er-joy-base';
    this.joyBase.hidden = true;

    this.joyKnob = document.createElement('div');
    this.joyKnob.className = 'er-joy-knob';
    this.joyBase.appendChild(this.joyKnob);

    // 2. Center-screen dot crosshair for INTERACT targeting in Demo Mode
    this.crosshair = document.createElement('div');
    this.crosshair.id = 'er-crosshair-dot';
    this.crosshair.className = 'er-crosshair-dot';
    this.crosshair.setAttribute('aria-hidden', 'true');

    // 3. Bottom-right on-screen buttons (56px minimum, safe-area aware)
    this.buttonBar = document.createElement('div');
    this.buttonBar.id = 'er-touch-buttons';
    this.buttonBar.className = 'er-touch-buttons';

    const interactBtn = this.makeActionButton('INTERACT', 'er-touch-interact', () => {
      this.pulseCrosshair();
      this.opts.onTapInteract(0, 0);
    });
    const orbBtn = this.makeActionButton('ORB', 'er-touch-orb', () => {
      this.opts.onAction();
    });
    const menuBtn = this.makeActionButton('MENU', 'er-touch-menu', () => {
      this.opts.onOpenMenu();
    });

    this.buttonBar.append(interactBtn, orbBtn, menuBtn);

    // 4. First-time touch device hint (3-second fade-out, shown once per session)
    this.hintEl = document.createElement('div');
    this.hintEl.id = 'er-touch-hint';
    this.hintEl.className = 'er-touch-hint';
    this.hintEl.textContent = 'Left thumb move, right thumb look, tap to interact.';
    this.hintEl.hidden = true;

    document.body.append(this.joyBase, this.crosshair, this.buttonBar, this.hintEl);

    try {
      this.hintShownThisSession =
        window.sessionStorage.getItem(HINT_SHOWN_SESSION_KEY) === '1';
    } catch {
      this.hintShownThisSession = false;
    }

    const canvas = opts.canvas;
    canvas.addEventListener('touchstart', this.onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.onTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.onTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', this.onTouchEnd, { passive: false });

    // Expose a shared emulated-mouse guard query on window for DemoOrbitControls
    (window as Window & { __erTouchGuard?: () => boolean }).__erTouchGuard = () =>
      isEmulatedMouseEvent(performance.now(), this.lastTouchMs, this.tracker.activeCount);

    this.syncVisibility();
  }

  private makeActionButton(
    label: string,
    id: string,
    onPress: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'er-touch-btn';
    btn.textContent = label;
    btn.setAttribute('aria-label', label);

    // Never allow button touches to leak to joystick, look drag, or canvas tap
    const stopAll = (ev: Event) => {
      ev.stopPropagation();
    };
    btn.addEventListener('touchstart', (ev) => {
      this.lastTouchMs = performance.now();
      ev.stopPropagation();
    }, { passive: true });
    btn.addEventListener('touchmove', stopAll, { passive: true });
    btn.addEventListener('touchend', (ev) => {
      this.lastTouchMs = performance.now();
      ev.stopPropagation();
    }, { passive: true });
    btn.addEventListener('pointerdown', stopAll);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!this.opts.isActive()) return;
      onPress();
    });
    return btn;
  }

  private pulseCrosshair(): void {
    this.crosshair.classList.remove('is-pulse');
    // Force reflow for repeatable pulse animation
    void this.crosshair.offsetWidth;
    this.crosshair.classList.add('is-pulse');
  }

  private isTouchDevice(): boolean {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }

  public syncVisibility(): void {
    const active = this.opts.isActive();
    this.crosshair.hidden = !active;
    this.buttonBar.hidden = !active;

    if (!active) {
      this.tracker.reset();
      this.joyBase.hidden = true;
      this.eulerInitialized = false;
      return;
    }

    if (this.isTouchDevice() && !this.hintShownThisSession) {
      this.showFirstTimeHint();
    }
  }

  private showFirstTimeHint(): void {
    this.hintShownThisSession = true;
    try {
      window.sessionStorage.setItem(HINT_SHOWN_SESSION_KEY, '1');
    } catch {
      // ignore storage failure
    }
    this.hintEl.hidden = false;
    this.hintEl.classList.remove('is-fading');

    if (this.hintTimer !== null) {
      window.clearTimeout(this.hintTimer);
    }
    this.hintTimer = window.setTimeout(() => {
      this.hintEl.classList.add('is-fading');
      this.hintTimer = window.setTimeout(() => {
        this.hintEl.hidden = true;
        this.hintTimer = null;
      }, 450);
    }, 3000);
  }

  private syncEulerFromCamera(camera: THREE.Camera): void {
    this.euler.setFromQuaternion(camera.quaternion, 'YXZ');
    this.yaw = this.euler.y;
    this.pitch = clampPitch(this.euler.x);
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
    this.eulerInitialized = true;
  }

  private isInsideUIControl(target: EventTarget | null): boolean {
    return (
      target instanceof Element &&
      Boolean(
        target.closest(
          'button, a, input, select, .er-signin-overlay, .er-xr-landing, .er-overlay-controls, .er-fs-corner, .er-touch-buttons'
        )
      )
    );
  }

  private onTouchStart = (ev: TouchEvent): void => {
    if (this.disposed || !this.opts.isActive()) return;
    if (this.isInsideUIControl(ev.target)) return;

    this.lastTouchMs = performance.now();
    const width = window.innerWidth || 1;
    const camera = this.opts.getCamera();

    for (let i = 0; i < ev.changedTouches.length; i++) {
      const touch = ev.changedTouches[i];
      const tracked = this.tracker.startTouch(
        touch.identifier,
        touch.clientX,
        touch.clientY,
        width,
        this.lastTouchMs
      );
      if (!tracked) continue;

      if (tracked.role === 'move') {
        this.joyBase.hidden = false;
        this.joyBase.style.left = `${touch.clientX}px`;
        this.joyBase.style.top = `${touch.clientY}px`;
        this.joyKnob.style.transform = 'translate(-50%, -50%)';
      } else if (tracked.role === 'look' && camera && !this.eulerInitialized) {
        this.syncEulerFromCamera(camera);
      }
    }
  };

  private onTouchMove = (ev: TouchEvent): void => {
    if (this.disposed || !this.opts.isActive()) return;
    // Prevent page scroll, pinch-zoom, and pull-to-refresh over the canvas
    if (ev.cancelable) ev.preventDefault();
    this.lastTouchMs = performance.now();

    for (let i = 0; i < ev.changedTouches.length; i++) {
      const touch = ev.changedTouches[i];
      this.tracker.moveTouch(touch.identifier, touch.clientX, touch.clientY);
    }

    const stepMove = this.tracker.getMoveTouch();
    if (stepMove) {
      const dx = stepMove.lastX - stepMove.startX;
      const dy = stepMove.lastY - stepMove.startY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, 56);
      const kx = dist > 0 ? (dx / dist) * clamped : 0;
      const ky = dist > 0 ? (dy / dist) * clamped : 0;
      this.joyKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
    }
  };

  private onTouchEnd = (ev: TouchEvent): void => {
    if (this.disposed) return;
    const now = performance.now();
    this.lastTouchMs = now;

    for (let i = 0; i < ev.changedTouches.length; i++) {
      const touch = ev.changedTouches[i];
      const result = this.tracker.endTouch(touch.identifier, now);
      if (!result) continue;

      if (result.ended.role === 'move') {
        this.joyBase.hidden = true;
        this.joyKnob.style.transform = 'translate(-50%, -50%)';
      }

      if (result.isTap && this.opts.isActive()) {
        const rect = this.opts.canvas.getBoundingClientRect();
        const ndcX = ((touch.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ndcY = -((touch.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
        this.opts.onTapInteract(ndcX, ndcY);
      }
    }
  };

  public update(deltaSeconds: number): void {
    if (this.disposed || !this.opts.isActive()) return;
    const dt = Math.min(0.05, Math.max(0.001, deltaSeconds || 0.016));
    const camera = this.opts.getCamera();
    if (!camera) return;

    const step = this.tracker.consumeStep();

    // Right thumb look (only when look delta arrived; zero effect on position)
    if (step.lookDx !== 0 || step.lookDy !== 0) {
      if (!this.eulerInitialized) this.syncEulerFromCamera(camera);
      this.targetYaw -= step.lookDx * LOOK_SENSITIVITY;
      this.targetPitch = clampPitch(this.targetPitch - step.lookDy * LOOK_SENSITIVITY);
    }

    // Smooth look interpolation only while a look touch has moved
    const yawDiff = this.targetYaw - this.yaw;
    const pitchDiff = this.targetPitch - this.pitch;
    if (this.eulerInitialized && (Math.abs(yawDiff) > 1e-5 || Math.abs(pitchDiff) > 1e-5)) {
      const blend = 1 - Math.exp(-22 * dt);
      this.yaw += yawDiff * blend;
      this.pitch = clampPitch(this.pitch + pitchDiff * blend);
      this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(this.euler);
    }

    // Left thumb virtual joystick move (camera-relative horizontal translation only)
    if (step.joystick.magnitude > 0) {
      const currentYaw = this.eulerInitialized
        ? this.yaw
        : this.euler.setFromQuaternion(camera.quaternion, 'YXZ').y;
      const move = computeCameraRelativeMove(step.joystick.x, step.joystick.y, currentYaw);
      camera.position.x += move.dx * MOVE_SPEED_MPS * dt;
      camera.position.z += move.dz * MOVE_SPEED_MPS * dt;
    }

    // Two-finger right-half pinch zoom (clamped distance from tavern focal center)
    if (step.pinchScale !== null && Number.isFinite(step.pinchScale)) {
      this.zoomOffset.copy(camera.position).sub(ZOOM_TARGET);
      const currentDist = this.zoomOffset.length();
      const targetDist = THREE.MathUtils.clamp(
        currentDist * step.pinchScale,
        TOUCH_ZOOM_MIN_RADIUS,
        TOUCH_ZOOM_MAX_RADIUS
      );
      if (currentDist > 1e-4) {
        this.zoomOffset.multiplyScalar(targetDist / currentDist);
        camera.position.copy(ZOOM_TARGET).add(this.zoomOffset);
      } else {
        camera.getWorldDirection(this.forwardVec);
        camera.position.copy(ZOOM_TARGET).addScaledVector(this.forwardVec, -targetDist);
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const canvas = this.opts.canvas;
    canvas.removeEventListener('touchstart', this.onTouchStart);
    canvas.removeEventListener('touchmove', this.onTouchMove);
    canvas.removeEventListener('touchend', this.onTouchEnd);
    canvas.removeEventListener('touchcancel', this.onTouchEnd);
    if (this.hintTimer !== null) {
      window.clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
    delete (window as Window & { __erTouchGuard?: () => boolean }).__erTouchGuard;
    this.joyBase.remove();
    this.crosshair.remove();
    this.buttonBar.remove();
    this.hintEl.remove();
  }
}
