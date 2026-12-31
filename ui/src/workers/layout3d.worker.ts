import { layoutGraph3d, type Layout3dRequest } from '../lib/layout3d.ts';

self.onmessage = (event: MessageEvent<Layout3dRequest>) => {
  self.postMessage(layoutGraph3d(event.data));
};
