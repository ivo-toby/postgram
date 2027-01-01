export type ProjectorMode = 'embedding' | 'graph';

const MODE_KEY = 'pgm_projector_mode';

export function readProjectorMode(): ProjectorMode {
  return localStorage.getItem(MODE_KEY) === 'graph' ? 'graph' : 'embedding';
}

export function storeProjectorMode(mode: ProjectorMode) {
  localStorage.setItem(MODE_KEY, mode);
}
