import type * as THREE from 'three';
import * as xb from 'xrblocks';

import { DemoOrbitControls } from './demoOrbitControls.ts';
import {
  XR_STATUS_CHECKING,
  XR_STATUS_ENDED,
  XR_UNSUPPORTED_MESSAGE,
  checkImmersiveARSupport,
  extractErrorDetail,
  formatXRErrorMessage,
  requestARSessionWithFallback,
} from './xrSessionHelpers.ts';

type XRStatusTone = 'info' | 'warn' | 'error' | 'ok';

export interface XREntryControllerOptions {
  onEnableDemoMode: () => void;
  onUserGestureEnter?: () => Promise<void> | void;
  onDemoModeChanged?: () => void;
}

/**
 * Owns the resilient WebXR entry flow, status UI, feature fallback chain,
 * automatic Demo Mode fallback on unsupported browsers/devices, and safe
 * landing-UI hide/restore strictly bound to XR session presentation state.
 */
export class XREntryController {
  private landingEl: HTMLDivElement;
  private statusEl: HTMLDivElement;
  private enterBtn: HTMLButtonElement;
  private demoBtn: HTMLButtonElement;
  private exitBtn: HTMLButtonElement;
  private overlayRoot: HTMLDivElement;
  private orbitControls: DemoOrbitControls | null = null;

  private activeSession: XRSession | null = null;
  private isStarting = false;
  private isDemoActive = false;
  private hasHadError = false;
  private disposed = false;

  constructor(private readonly opts: XREntryControllerOptions) {
    // Dedicated DOM overlay container so WebXR dom-overlay never conflicts with canvas
    this.overlayRoot = document.createElement('div');
    this.overlayRoot.id = 'er-xr-dom-overlay';

    // Compact landing launch bar positioned low-center so it stays clear of HUD/board/boss
    this.landingEl = document.createElement('div');
    this.landingEl.id = 'er-xr-landing';
    this.landingEl.className = 'er-xr-landing';
    this.landingEl.setAttribute('data-xr-state', 'checking');

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'er-xr-status';
    this.statusEl.setAttribute('role', 'status');
    this.statusEl.setAttribute('aria-live', 'polite');

    const btnRow = document.createElement('div');
    btnRow.className = 'er-xr-actions';

    this.enterBtn = document.createElement('button');
    this.enterBtn.type = 'button';
    this.enterBtn.className = 'er-btn-primary er-xr-enter-btn';
    this.enterBtn.textContent = 'Enter XR';
    this.enterBtn.addEventListener('click', () => {
      void this.handleEnterXRClick();
    });

    this.demoBtn = document.createElement('button');
    this.demoBtn.type = 'button';
    this.demoBtn.className = 'er-btn-gold er-xr-demo-btn';
    this.demoBtn.textContent = 'Demo Mode';
    this.demoBtn.addEventListener('click', () => {
      void this.handleDemoButtonClick();
    });

    btnRow.append(this.enterBtn, this.demoBtn);
    this.landingEl.append(this.statusEl, btnRow);

    // Compact Exit XR button shown ONLY while presenting in WebXR
    this.exitBtn = document.createElement('button');
    this.exitBtn.type = 'button';
    this.exitBtn.id = 'er-xr-exit';
    this.exitBtn.className = 'er-btn-primary er-xr-exit-btn';
    this.exitBtn.textContent = 'Exit XR';
    this.exitBtn.hidden = true;
    this.exitBtn.addEventListener('click', () => {
      void this.endActiveSession();
    });

    this.overlayRoot.append(this.exitBtn);
    document.body.append(this.landingEl, this.overlayRoot);

    this.attachRendererXREvents();
    this.initOrbitControls();
  }

  private attachRendererXREvents(): void {
    const xrManager = xb.core.renderer?.xr as
      | (THREE.WebXRManager & {
          addEventListener?: (type: string, fn: () => void) => void;
          removeEventListener?: (type: string, fn: () => void) => void;
        })
      | undefined;

    xrManager?.addEventListener?.('sessionstart', this.onRendererSessionStart);
    xrManager?.addEventListener?.('sessionend', this.onRendererSessionEnd);
  }

  private detachRendererXREvents(): void {
    const xrManager = xb.core.renderer?.xr as
      | (THREE.WebXRManager & {
          removeEventListener?: (type: string, fn: () => void) => void;
        })
      | undefined;

    xrManager?.removeEventListener?.('sessionstart', this.onRendererSessionStart);
    xrManager?.removeEventListener?.('sessionend', this.onRendererSessionEnd);
  }

  private initOrbitControls(): void {
    const domElement = xb.core.renderer?.domElement;
    if (!domElement) return;
    this.orbitControls = new DemoOrbitControls({
      targetElement: domElement,
      getCamera: () => xb.core.camera,
      isActive: () => this.isDemoActive && !this.isPresenting(),
      isSimulatorHandlingMouse: () => Boolean(xb.core.simulatorRunning),
    });
  }

  private isPresenting(): boolean {
    return Boolean(xb.core.renderer?.xr?.isPresenting);
  }

  private setStatus(message: string, tone: XRStatusTone = 'info', stateAttr?: string): void {
    this.statusEl.textContent = message;
    this.statusEl.dataset.tone = tone;
    if (stateAttr) {
      this.landingEl.dataset.xrState = stateAttr;
    }

    if (tone === 'error') {
      console.error('[ErrantRealm XR]', message);
    } else if (tone === 'warn') {
      console.warn('[ErrantRealm XR]', message);
    } else {
      console.info('[ErrantRealm XR]', message);
    }
  }

  private setLandingHidden(hidden: boolean): void {
    this.landingEl.hidden = hidden;
    this.landingEl.style.display = hidden ? 'none' : '';
    this.exitBtn.hidden = !hidden;
    document.body.dataset.xrPresenting = hidden ? 'true' : 'false';
  }

  private setButtonsBusy(busy: boolean): void {
    this.enterBtn.disabled = busy;
    this.demoBtn.disabled = false;
    if (busy) {
      this.enterBtn.textContent = 'Starting...';
    } else {
      this.enterBtn.textContent = this.hasHadError ? 'Try Again' : 'Enter XR';
    }
  }

  private onRendererSessionStart = (): void => {
    if (this.disposed) return;
    // Only hide the landing UI once WebXR is genuinely presenting.
    if (this.isPresenting()) {
      this.setLandingHidden(true);
      this.setStatus('XR session active.', 'ok', 'presenting');
    }
  };

  private onRendererSessionEnd = (): void => {
    if (this.disposed) return;
    this.handleSessionEnded();
  };

  private onNativeSessionEnd = (): void => {
    if (this.disposed) return;
    this.handleSessionEnded();
  };

  private handleSessionEnded(): void {
    if (this.activeSession) {
      this.activeSession.removeEventListener('end', this.onNativeSessionEnd);
      this.activeSession = null;
    }
    const mgr = xb.core.webXRSessionManager;
    if (mgr && mgr.currentSession) {
      mgr.currentSession = undefined;
      mgr.dispatchEvent({ type: 'sessionend' } as unknown as never);
    }
    this.isStarting = false;
    this.setButtonsBusy(false);
    this.setLandingHidden(false);
    this.setStatus(XR_STATUS_ENDED, 'info', 'ready');
    void this.ensureDemoPreviewRunning();
  }

  /**
   * Checks navigator.xr and immersive-ar support on load.
   * On unsupported browsers/devices, keeps the landing UI visible, displays the
   * required plain-language notice, and automatically starts Demo Mode.
   */
  public async initialize(): Promise<void> {
    this.setLandingHidden(false);
    this.setButtonsBusy(true);
    this.setStatus(XR_STATUS_CHECKING, 'info', 'checking');

    const support = await checkImmersiveARSupport(navigator.xr);
    if (this.disposed) return;

    this.setButtonsBusy(false);

    if (!support.supported) {
      if (support.detail) {
        console.info('[ErrantRealm XR] Support check detail:', support.detail);
      }
      await this.activateDemoMode(XR_UNSUPPORTED_MESSAGE, 'unsupported');
      return;
    }

    this.setStatus(support.message, 'ok', 'ready');
  }

  private async activateDemoMode(
    statusMessage: string,
    stateAttr: string = 'demo'
  ): Promise<void> {
    this.isDemoActive = true;
    this.demoBtn.classList.add('is-active');
    this.demoBtn.textContent = 'Demo Mode: On';
    this.setLandingHidden(false);
    this.setStatus(statusMessage, stateAttr === 'unsupported' ? 'warn' : 'info', stateAttr);

    try {
      this.opts.onEnableDemoMode();
    } catch (err) {
      console.warn('[ErrantRealm XR] Failed to switch scene to Demo Mode:', err);
    }
    this.opts.onDemoModeChanged?.();

    await this.ensureDemoPreviewRunning();
  }

  public isDemoModeActive(): boolean {
    return this.isDemoActive;
  }

  public isPresentingXR(): boolean {
    return this.isPresenting();
  }

  public restoreLandingUI(): void {
    if (this.disposed || this.isPresenting()) return;
    this.setLandingHidden(false);
    this.setButtonsBusy(false);
  }

  private async handleDemoButtonClick(): Promise<void> {
    // Request fullscreen synchronously inside the Demo Mode tap gesture; continue if denied.
    void this.opts.onUserGestureEnter?.();
    await this.activateDemoMode('Demo mode is on. Drag or use WASD to explore.');
  }

  private async ensureDemoPreviewRunning(): Promise<void> {
    if (this.disposed) return;
    // Keep the normal XR Blocks render loop alive and ensure the room preview runs
    try {
      if (!xb.core.simulatorRunning && xb.core.options?.enableSimulator) {
        await xb.core.startSimulator();
      }
    } catch (err) {
      // Never blank the screen if the optional simulator backdrop cannot load
      console.warn(
        '[ErrantRealm XR] Simulator unavailable; keeping base tavern render loop running:',
        extractErrorDetail(err)
      );
    }
  }

  private async handleEnterXRClick(): Promise<void> {
    if (this.disposed || this.isStarting) return;

    if (this.activeSession) {
      await this.endActiveSession();
      return;
    }

    // Request fullscreen synchronously inside the Enter XR tap gesture; continue if denied.
    void this.opts.onUserGestureEnter?.();
    await this.startXRSession();
  }

  public async startXRSession(): Promise<void> {
    if (this.disposed || this.isStarting) return;
    this.isStarting = true;
    this.hasHadError = false;
    this.setButtonsBusy(true);
    // Never hide landing UI before sessionstart / isPresenting is true
    this.setLandingHidden(false);

    // 1. Re-verify navigator.xr & immersive-ar support before requesting a session
    this.setStatus(XR_STATUS_CHECKING, 'info', 'checking');
    const support = await checkImmersiveARSupport(navigator.xr);
    if (this.disposed) return;

    if (!support.supported) {
      this.isStarting = false;
      this.setButtonsBusy(false);
      await this.activateDemoMode(XR_UNSUPPORTED_MESSAGE, 'unsupported');
      return;
    }

    // 2. Request session with fallback ['local-floor'] -> ['local'] -> ['viewer']
    //    and all extra capabilities strictly in optionalFeatures.
    let obtainedSession: XRSession | null = null;
    try {
      const xr = navigator.xr!;
      const result = await requestARSessionWithFallback(
        xr,
        this.overlayRoot,
        (msg, level) => this.setStatus(msg, level, 'starting')
      );

      obtainedSession = result.session;
      this.setStatus(
        `Starting session (${result.referenceSpaceType} tracking)...`,
        'info',
        'starting'
      );

      if (this.disposed) {
        await obtainedSession.end().catch(() => {});
        return;
      }

      obtainedSession.addEventListener('end', this.onNativeSessionEnd);

      const renderer = xb.core.renderer;
      if (!renderer?.xr) {
        throw new Error('XR renderer is not ready.');
      }

      // Keep Three.js referenceSpaceType aligned with whichever fallback succeeded
      if ('setReferenceSpaceType' in renderer.xr && typeof renderer.xr.setReferenceSpaceType === 'function') {
        renderer.xr.setReferenceSpaceType(result.referenceSpaceType);
      }

      const mgr = xb.core.webXRSessionManager;
      mgr?.dispatchEvent({
        type: 'beforesessionstart',
        session: obtainedSession,
      } as unknown as never);

      await renderer.xr.setSession(obtainedSession);

      if (this.disposed) {
        obtainedSession.removeEventListener('end', this.onNativeSessionEnd);
        await obtainedSession.end().catch(() => {});
        return;
      }

      this.activeSession = obtainedSession;
      if (mgr) {
        mgr.currentSession = obtainedSession;
        mgr.dispatchEvent({
          type: 'sessionstart',
          session: obtainedSession,
        } as unknown as never);
      }

      // 3. Only hide the landing UI AFTER session successfully started & presenting
      if (this.isPresenting()) {
        this.setLandingHidden(true);
        this.setStatus('XR session active.', 'ok', 'presenting');
      } else {
        this.setStatus('Waiting for XR headset display...', 'info', 'starting');
      }
    } catch (err) {
      // Clean up any half-started session safely
      if (obtainedSession) {
        obtainedSession.removeEventListener('end', this.onNativeSessionEnd);
        try {
          await obtainedSession.end();
        } catch {
          // ignore cleanup failure
        }
        if (this.activeSession === obtainedSession) {
          this.activeSession = null;
        }
      }

      this.hasHadError = true;
      this.setLandingHidden(false);
      this.setStatus(formatXRErrorMessage(err), 'error', 'error');
      // Always keep the tavern visible and interactive after an XR failure
      await this.ensureDemoPreviewRunning();
    } finally {
      this.isStarting = false;
      this.setButtonsBusy(false);
    }
  }

  public async endActiveSession(): Promise<void> {
    const session = this.activeSession;
    if (!session) {
      this.handleSessionEnded();
      return;
    }
    try {
      await session.end();
    } catch (err) {
      console.warn('[ErrantRealm XR] Error while ending session:', extractErrorDetail(err));
      this.handleSessionEnded();
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachRendererXREvents();
    this.orbitControls?.dispose();
    this.orbitControls = null;
    if (this.activeSession) {
      this.activeSession.removeEventListener('end', this.onNativeSessionEnd);
      void this.activeSession.end().catch(() => {});
      this.activeSession = null;
    }
    this.landingEl.remove();
    this.overlayRoot.remove();
  }
}
