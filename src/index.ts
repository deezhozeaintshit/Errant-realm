import * as xb from 'xrblocks';
import { ErrantRealmScript } from './game/errantRealm.ts';

document.addEventListener('DOMContentLoaded', () => {
  const options = new xb.Options();
  options.setAppTitle('Errant Realm');
  options.enablePlaneDetection();
  options.enableHands();
  options.enableHandRays();

  xb.add(new ErrantRealmScript());
  xb.init(options);
});
