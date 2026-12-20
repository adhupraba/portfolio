import { initVault } from './vault.js';
import { initNetwork } from './network.js';
import { initThreads } from './threads.js';

const FACTORIES = {
  vault: initVault,
  network: initNetwork,
  threads: initThreads,
};

/**
 * Create one of the project "specimen" scenes on a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {'vault'|'network'|'threads'} kind
 * @param {{ ticker: object, reduceMotion: boolean }} options
 */
export function initArtifact(canvas, kind, options) {
  const factory = FACTORIES[kind];
  if (!factory) return { dispose() {} };
  return factory(canvas, options);
}
