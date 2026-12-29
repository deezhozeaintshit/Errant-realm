import * as THREE from 'three';

const DEFAULT_TARGET = new THREE.Vector3(0, 0.02, -1.3);
const MIN_RADIUS = 0.85;
const MAX_RADIUS = 3.6;
const MIN_POLAR = 0.35;
const MAX_POLAR = Math.PI * 0.56;
const DRAG_THRESHOLD_PX = 6;

export interface DemoOrbitOptions {
  targetElement: HTMLElement;
  getCamera: () => THREE.Camera | undefined;
  isActive: () => boolean;
  isSimulatorHandlingMouse: () => boolean;
}

interface ActivePointer {
  id: number;
  type: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  dragging: boolean;
}

/**
 * Lightweight mouse/touch orbit controls active only in Demo Mode (never while
 * presenting in WebXR). Small taps/clicks (< 6px drag) pass through untouched
 * so quest cards, chest, Garrick, and boss interactions stay responsive.
 */
export class DemoOrbitControls {
  private readonly target = DEFAULT_TARGET.clone();
  private readonly offset = new THREE.Vector3();
  private readonly spherical = new THREE.Spherical();
  private readonly pointers = new Map<number, ActivePointer>();
  private lastPinchDistance: number | null = null;
  private disposed = false;

  constructor(private readonly opts: DemoOrbitOptions) {
    const el = opts.targetElement;
    el.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointermove', this.onPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this.onPointerUp, { passive: true });
    el.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private canControl(pointerType: string): boolean {
    if (this.disposed || !this.opts.isActive()) return false;
    // Touch is owned exclusively by DemoTouchControls; ignore emulated mouse events too.
    if (pointerType === 'touch') return false;
    const guard = (window as Window & { __erTouchGuard?: () => boolean }).__erTouchGuard;
    if (guard?.()) return false;
    return !this.opts.isSimulatorHandlingMouse();
  }

  private onPointerDown = (ev: PointerEvent): void => {
    if (!this.canControl(ev.pointerType)) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0 && ev.button !== 2) return;
    // Ignore drags starting on interactive DOM overlays
    if (ev.target instanceof Element && ev.target.closest('button, a, input, select, .er-signin-overlay, .er-xr-landing, .er-overlay-controls, .er-fs-corner, .er-touch-buttons')) {
      return;
    }

    this.pointers.set(ev.pointerId, {
      id: ev.pointerId,
      type: ev.pointerType,
      startX: ev.clientX,
      startY: ev.clientY,
      lastX: ev.clientX,
      lastY: ev.clientY,
      dragging: false,
    });

    if (this.pointers.size === 2) {
      this.lastPinchDistance = this.measurePinchDistance();
    }
  };

  private onPointerMove = (ev: PointerEvent): void => {
    const ptr = this.pointers.get(ev.pointerId);
    if (!ptr) return;
    if (!this.canControl(ptr.type)) {
      this.pointers.delete(ev.pointerId);
      return;
    }

    const totalDx = ev.clientX - ptr.startX;
    const totalDy = ev.clientY - ptr.startY;
    if (!ptr.dragging && Math.hypot(totalDx, totalDy) >= DRAG_THRESHOLD_PX) {
      ptr.dragging = true;
    }

    if (this.pointers.size === 2) {
      ptr.lastX = ev.clientX;
      ptr.lastY = ev.clientY;
      const dist = this.measurePinchDistance();
      if (this.lastPinchDistance !== null && dist > 0) {
        const scale = this.lastPinchDistance / dist;
        this.applyZoom(scale);
        if (ev.cancelable) ev.preventDefault();
      }
      this.lastPinchDistance = dist;
      return;
    }

    if (!ptr.dragging) return;

    const dx = ev.clientX - ptr.lastX;
    const dy = ev.clientY - ptr.lastY;
    ptr.lastX = ev.clientX;
    ptr.lastY = ev.clientY;

    this.applyOrbitDelta(dx, dy);
    if (ev.cancelable) ev.preventDefault();
  };

  private onPointerUp = (ev: PointerEvent): void => {
    this.pointers.delete(ev.pointerId);
    if (this.pointers.size < 2) {
      this.lastPinchDistance = null;
    }
  };

  private onWheel = (ev: WheelEvent): void => {
    if (!this.canControl('mouse')) return;
    if (ev.target instanceof Element && ev.target.closest('.er-signin-overlay, .er-xr-landing, .er-overlay-controls')) {
      return;
    }
    const factor = ev.deltaY > 0 ? 1.08 : 0.92;
    this.applyZoom(factor);
    if (ev.cancelable) ev.preventDefault();
  };

  private measurePinchDistance(): number {
    const [a, b] = Array.from(this.pointers.values());
    if (!a || !b) return 0;
    return Math.hypot(a.lastX - b.lastX, a.lastY - b.lastY);
  }

  private applyOrbitDelta(dx: number, dy: number): void {
    const camera = this.opts.getCamera();
    if (!camera) return;

    this.offset.copy(camera.position).sub(this.target);
    if (this.offset.lengthSq() < 1e-4) this.offset.set(0, 0.25, 1.45);
    this.spherical.setFromVector3(this.offset);

    this.spherical.theta -= dx * 0.0055;
    this.spherical.phi = THREE.MathUtils.clamp(
      this.spherical.phi - dy * 0.0045,
      MIN_POLAR,
      MAX_POLAR
    );
    this.spherical.radius = THREE.MathUtils.clamp(
      this.spherical.radius,
      MIN_RADIUS,
      MAX_RADIUS
    );

    this.offset.setFromSpherical(this.spherical);
    camera.position.copy(this.target).add(this.offset);
    camera.lookAt(this.target);
  }

  private applyZoom(factor: number): void {
    const camera = this.opts.getCamera();
    if (!camera) return;

    this.offset.copy(camera.position).sub(this.target);
    if (this.offset.lengthSq() < 1e-4) this.offset.set(0, 0.25, 1.45);
    this.spherical.setFromVector3(this.offset);
    this.spherical.radius = THREE.MathUtils.clamp(
      this.spherical.radius * factor,
      MIN_RADIUS,
      MAX_RADIUS
    );

    this.offset.setFromSpherical(this.spherical);
    camera.position.copy(this.target).add(this.offset);
    camera.lookAt(this.target);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const el = this.opts.targetElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    el.removeEventListener('wheel', this.onWheel);
    this.pointers.clear();
  }
}
