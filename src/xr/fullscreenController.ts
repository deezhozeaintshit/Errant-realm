import * as THREE from 'three';
import * as xb from 'xrblocks';

import {
  exitBorderlessFullscreen,
  isDocumentFullscreen,
  readViewportSize,
  requestBorderlessFullscreen,
} from './fullscreenHelpers.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface FullscreenControllerOptions {
  isDemoMode: () => boolean;
  isPresentingXR: () => boolean;
  onFullscreenExit: () => void;
}

/**
 * Manages Android borderless fullscreen, landscape orientation locking,
 * visualViewport/100dvh camera+renderer resizing, safe-area corner toggle,
 * Settings popover (with always-available Exit Fullscreen + PWA Install),
 * and automatic fullscreen re-entry when tapping the canvas.
 */
export class FullscreenController {
  private readonly cornerBar: HTMLDivElement;
  private readonly fsToggleBtn: HTMLButtonElement;
  private readonly settingsBtn: HTMLButtonElement;
  private readonly settingsPanel: HTMLDivElement;
  private readonly settingsFsBtn: HTMLButtonElement;
  private readonly installBtn: HTMLButtonElement;

  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  private settingsOpen = false;
  private suppressAutoReenter = false;
  private wasFullscreen = false;
  private disposed = false;

  constructor(private readonly opts: FullscreenControllerOptions) {
    this.cornerBar = document.createElement('div');
    this.cornerBar.id = 'er-fs-corner';
    this.cornerBar.className = 'er-fs-corner';

    this.fsToggleBtn = document.createElement('button');
    this.fsToggleBtn.type = 'button';
    this.fsToggleBtn.id = 'er-fs-toggle';
    this.fsToggleBtn.className = 'er-btn-subtle er-fs-toggle-btn';
    this.fsToggleBtn.setAttribute('aria-label', 'Toggle fullscreen');
    this.fsToggleBtn.addEventListener('click', () => {
      void this.toggleFullscreen();
    });

    this.settingsBtn = document.createElement('button');
    this.settingsBtn.type = 'button';
    this.settingsBtn.id = 'er-settings-toggle';
    this.settingsBtn.className = 'er-btn-subtle er-settings-toggle-btn';
    this.settingsBtn.textContent = 'Display';
    this.settingsBtn.setAttribute('aria-expanded', 'false');
    this.settingsBtn.setAttribute('aria-controls', 'er-settings-popover');
    this.settingsBtn.addEventListener('click', () => {
      this.setSettingsOpen(!this.settingsOpen);
    });

    this.settingsPanel = document.createElement('div');
    this.settingsPanel.id = 'er-settings-popover';
    this.settingsPanel.className = 'er-settings-popover';
    this.settingsPanel.hidden = true;

    const heading = document.createElement('div');
    heading.className = 'er-settings-heading';
    heading.textContent = 'DISPLAY SETTINGS';

    this.settingsFsBtn = document.createElement('button');
    this.settingsFsBtn.type = 'button';
    this.settingsFsBtn.id = 'er-settings-exit-fs';
    this.settingsFsBtn.className = 'er-btn-gold';
    this.settingsFsBtn.textContent = 'Exit Fullscreen';
    this.settingsFsBtn.addEventListener('click', () => {
      this.setSettingsOpen(false);
      void this.exitExplicitly();
    });

    const enterBtn = document.createElement('button');
    enterBtn.type = 'button';
    enterBtn.className = 'er-btn-subtle';
    enterBtn.textContent = 'Enter Fullscreen';
    enterBtn.addEventListener('click', () => {
      this.setSettingsOpen(false);
      void this.enterFromUserGesture();
    });

    this.installBtn = document.createElement('button');
    this.installBtn.type = 'button';
    this.installBtn.id = 'er-pwa-install-btn';
    this.installBtn.className = 'er-btn-primary';
    this.installBtn.textContent = 'Install App';
    this.installBtn.hidden = true;
    this.installBtn.addEventListener('click', () => {
      void this.triggerPWAInstall();
    });

    this.settingsPanel.append(heading, enterBtn, this.settingsFsBtn, this.installBtn);
    this.cornerBar.append(this.fsToggleBtn, this.settingsBtn, this.settingsPanel);
    document.body.appendChild(this.cornerBar);

    this.wasFullscreen = isDocumentFullscreen(document);
    this.syncFullscreenLabels();
    this.syncViewportSize();

    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', this.onFullscreenChange);
    window.addEventListener('resize', this.syncViewportSize);
    window.addEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.addEventListener('resize', this.syncViewportSize);
    window.addEventListener('beforeinstallprompt', this.onBeforeInstallPrompt);
    window.addEventListener('appinstalled', this.onAppInstalled);

    const canvas = xb.core.renderer?.domElement;
    canvas?.addEventListener('pointerup', this.onCanvasTap);
    document.addEventListener('pointerdown', this.onOutsidePointerDown);
  }

  private isStandaloneInstalled(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: fullscreen)').matches ||
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  }

  private onBeforeInstallPrompt = (ev: Event): void => {
    ev.preventDefault();
    this.deferredInstallPrompt = ev as BeforeInstallPromptEvent;
    if (!this.isStandaloneInstalled()) {
      this.installBtn.hidden = false;
    }
  };

  private onAppInstalled = (): void => {
    this.deferredInstallPrompt = null;
    this.installBtn.hidden = true;
  };

  private async triggerPWAInstall(): Promise<void> {
    if (!this.deferredInstallPrompt) return;
    try {
      await this.deferredInstallPrompt.prompt();
      await this.deferredInstallPrompt.userChoice;
    } catch {
      // ignore cancelled prompt
    } finally {
      this.deferredInstallPrompt = null;
      this.installBtn.hidden = true;
    }
  }

  private setSettingsOpen(open: boolean): void {
    this.settingsOpen = open;
    this.settingsPanel.hidden = !open;
    this.settingsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  private onOutsidePointerDown = (ev: PointerEvent): void => {
    if (!this.settingsOpen) return;
    if (ev.target instanceof Node && !this.cornerBar.contains(ev.target)) {
      this.setSettingsOpen(false);
    }
  };

  private onCanvasTap = (ev: PointerEvent): void => {
    if (this.disposed) return;
    if (this.suppressAutoReenter) return;
    if (this.opts.isPresentingXR()) return;
    if (!this.opts.isDemoMode()) return;
    if (isDocumentFullscreen(document)) return;
    if (ev.target !== xb.core.renderer?.domElement) return;
    void this.enterFromUserGesture();
  };

  private onOrientationChange = (): void => {
    this.syncViewportSize();
    window.setTimeout(() => this.syncViewportSize(), 120);
  };

  private onFullscreenChange = (): void => {
    if (this.disposed) return;
    const nowFs = isDocumentFullscreen(document);
    this.syncViewportSize();
    this.syncFullscreenLabels();

    if (this.wasFullscreen && !nowFs) {
      // Restore the landing UI cleanly whenever fullscreen exits
      this.opts.onFullscreenExit();
    }
    this.wasFullscreen = nowFs;
  };

  public syncViewportSize = (): void => {
    if (this.disposed) return;
    const { width, height } = readViewportSize(window);
    document.documentElement.style.setProperty('--er-vw', `${width}px`);
    document.documentElement.style.setProperty('--er-vh', `${height}px`);

    const renderer = xb.core.renderer;
    const camera = xb.core.camera;
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    if (renderer && !renderer.xr?.isPresenting) {
      renderer.setSize(width, height, true);
    }
  };

  private syncFullscreenLabels(): void {
    const fs = isDocumentFullscreen(document);
    document.body.dataset.fullscreen = fs ? 'true' : 'false';
    this.fsToggleBtn.textContent = fs ? 'Exit Fullscreen' : 'Fullscreen';
    this.fsToggleBtn.classList.toggle('is-active', fs);
    // Keep Exit Fullscreen visibly available inside settings at all times per spec
    this.settingsFsBtn.textContent = 'Exit Fullscreen';
    this.settingsFsBtn.disabled = !fs;
  }

  public syncDemoVisibility(): void {
    // Show the compact corner fullscreen toggle during demo mode (and keep Display settings accessible)
    const showFs = this.opts.isDemoMode() || isDocumentFullscreen(document);
    this.fsToggleBtn.hidden = !showFs;
    this.syncFullscreenLabels();
  }

  /**
   * Call synchronously inside user gesture handlers (Enter XR / Demo Mode / canvas tap).
   * Never throws or blocks startup if fullscreen or orientation lock is denied.
   */
  public async enterFromUserGesture(): Promise<void> {
    if (this.disposed) return;
    this.suppressAutoReenter = false;
    await requestBorderlessFullscreen(
      document.documentElement,
      screen?.orientation as never
    );
    this.syncViewportSize();
    this.syncFullscreenLabels();
  }

  public async exitExplicitly(): Promise<void> {
    if (this.disposed) return;
    this.suppressAutoReenter = true;
    await exitBorderlessFullscreen(document, screen?.orientation as never);
    this.syncViewportSize();
    this.syncFullscreenLabels();
    this.opts.onFullscreenExit();
  }

  public async toggleFullscreen(): Promise<void> {
    if (isDocumentFullscreen(document)) {
      await this.exitExplicitly();
    } else {
      await this.enterFromUserGesture();
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', this.onFullscreenChange);
    window.removeEventListener('resize', this.syncViewportSize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.syncViewportSize);
    window.removeEventListener('beforeinstallprompt', this.onBeforeInstallPrompt);
    window.removeEventListener('appinstalled', this.onAppInstalled);
    xb.core.renderer?.domElement?.removeEventListener('pointerup', this.onCanvasTap);
    document.removeEventListener('pointerdown', this.onOutsidePointerDown);
    this.cornerBar.remove();
  }
}
