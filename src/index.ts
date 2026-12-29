import * as xb from 'xrblocks';
import { ErrantRealmScript } from './game/errantRealm.ts';
import { FullscreenController } from './xr/fullscreenController.ts';
import { DemoTouchControls } from './xr/touchControls.ts';
import { XREntryController } from './xr/xrSessionController.ts';
import { XR_OPTIONAL_FEATURES } from './xr/xrSessionHelpers.ts';

class TouchControlsTickScript extends xb.Script {
  private lastTimeMs = 0;
  public touchControls: DemoTouchControls | null = null;

  override update(): void {
    if (!this.touchControls) return;
    const now = performance.now();
    const dt = this.lastTimeMs > 0 ? (now - this.lastTimeMs) / 1000 : 0.016;
    this.lastTimeMs = now;
    this.touchControls.update(dt);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const options = new xb.Options();
  options.setAppTitle('Errant Realm');
  options.xrButton.enabled = false;
  options.xrButton.alwaysAutostartSimulator = false;
  options.fallbackToVR = false;
  options.webxrRequiredFeatures = [];
  options.webxrOptionalFeatures = [
    ...XR_OPTIONAL_FEATURES,
    'local-floor',
    'local',
    'bounded-floor',
    'unbounded',
  ];
  options.enablePlaneDetection();
  options.enableHands();
  options.enableHandRays();

  const game = new ErrantRealmScript();
  const touchTick = new TouchControlsTickScript();
  xb.add(game);
  xb.add(touchTick);

  let xrController: XREntryController | null = null;
  let fsController: FullscreenController | null = null;
  let touchControls: DemoTouchControls | null = null;
  try {
    await xb.init(options);
    xrController = new XREntryController({
      onEnableDemoMode: () => game.enableDemoMode(),
      onUserGestureEnter: () => fsController?.enterFromUserGesture(),
      onDemoModeChanged: () => {
        fsController?.syncDemoVisibility();
        touchControls?.syncVisibility();
      },
    });
    fsController = new FullscreenController({
      isDemoMode: () => xrController?.isDemoModeActive() ?? false,
      isPresentingXR: () => xrController?.isPresentingXR() ?? false,
      onFullscreenExit: () => {
        xrController?.restoreLandingUI();
        touchControls?.syncVisibility();
      },
    });
    const canvas = xb.core.renderer?.domElement;
    if (canvas) {
      touchControls = new DemoTouchControls({
        canvas,
        getCamera: () => xb.core.camera,
        isActive: () =>
          Boolean(xrController?.isDemoModeActive()) &&
          !Boolean(xrController?.isPresentingXR()),
        onTapInteract: (ndcX, ndcY) => game.interactAtNDC(ndcX, ndcY),
        onAction: () => game.triggerPrimaryAction(),
        onOpenMenu: () => xrController?.restoreLandingUI(),
      });
      touchTick.touchControls = touchControls;
    }
    await xrController.initialize();
    fsController.syncDemoVisibility();
    touchControls?.syncVisibility();
  } catch (err) {
    console.error('[ErrantRealm XR] Startup error:', err);
  }

  window.addEventListener(
    'beforeunload',
    () => {
      touchTick.touchControls = null;
      touchControls?.dispose();
      fsController?.dispose();
      xrController?.dispose();
    },
    { once: true }
  );
});
