import * as xb from 'xrblocks';
import { ErrantRealmScript } from './game/errantRealm.ts';
import { FullscreenController } from './xr/fullscreenController.ts';
import { XREntryController } from './xr/xrSessionController.ts';
import { XR_OPTIONAL_FEATURES } from './xr/xrSessionHelpers.ts';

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
  xb.add(game);

  let xrController: XREntryController | null = null;
  let fsController: FullscreenController | null = null;
  try {
    await xb.init(options);
    xrController = new XREntryController({
      onEnableDemoMode: () => game.enableDemoMode(),
      onUserGestureEnter: () => fsController?.enterFromUserGesture(),
      onDemoModeChanged: () => fsController?.syncDemoVisibility(),
    });
    fsController = new FullscreenController({
      isDemoMode: () => xrController?.isDemoModeActive() ?? false,
      isPresentingXR: () => xrController?.isPresentingXR() ?? false,
      onFullscreenExit: () => xrController?.restoreLandingUI(),
    });
    await xrController.initialize();
    fsController.syncDemoVisibility();
  } catch (err) {
    console.error('[ErrantRealm XR] Startup error:', err);
  }

  window.addEventListener(
    'beforeunload',
    () => {
      fsController?.dispose();
      xrController?.dispose();
    },
    { once: true }
  );
});
