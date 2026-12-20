import * as THREE from 'three';
import {
  clamp,
  createRenderer,
  damp,
  guardContext,
  isCompactViewport,
  observeSize,
  observeVisibility,
} from '../../core/gl.js';

/**
 * Shared stage for the three drag-to-spin project specimens.
 *
 * Handles renderer creation, sizing, visibility pausing, pointer parallax,
 * drag-to-orbit with inertia and the reduced-motion static frame. Each scene
 * supplies `onUpdate(dt, state)` (state: { time, rotation, pointer, velocity,
 * dragging }) and an optional `onResize(w, h, camera)` hook.
 */
export function createArtifactStage(canvas, options) {
  const {
    ticker,
    reduceMotion = false,
    autoSpeed = 0.18,
    fov = 36,
    initialRotation = { x: 0.18, y: 0 },
    orthographic = false,
    onResize,
    onUpdate,
  } = options;

  if (!canvas) return null;
  const stage = canvas.closest('.project__stage') || canvas.parentElement || canvas;

  const renderer = createRenderer(canvas, {
    alpha: true,
    antialias: true,
    dprCap: isCompactViewport() ? 1.5 : 1.75,
    clearAlpha: 0,
  });
  if (!renderer) return null;

  const scene = new THREE.Scene();
  const camera = orthographic
    ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100)
    : new THREE.PerspectiveCamera(fov, 1, 0.1, 100);

  const rotation = { x: initialRotation.x, y: initialRotation.y };
  const velocity = { x: 0, y: 0 };
  const pointer = { x: 0, y: 0 };
  const pointerTarget = { x: 0, y: 0 };

  let dragging = false;
  let activePointer = null;
  let lastX = 0;
  let lastY = 0;
  let width = 0;
  let height = 0;
  let sizeKnown = false;
  let elapsed = 0;

  const state = {
    time: 0,
    rotation,
    velocity,
    pointer,
    get dragging() {
      return dragging;
    },
  };

  function renderFrame() {
    if (!sizeKnown) return;
    renderer.render(scene, camera);
  }

  function renderStatic() {
    if (!sizeKnown) return;
    elapsed = 6.4;
    state.time = elapsed;
    pointer.x = 0.18;
    pointer.y = 0.1;
    onUpdate(0, state);
    renderFrame();
  }

  function resize(w, h) {
    width = w;
    height = h;
    sizeKnown = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCompactViewport() ? 1.5 : 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    onResize?.(w, h, camera);
    if (reduceMotion) renderStatic();
  }

  /* ── Hover parallax ── */
  function onStagePointerMove(event) {
    const rect = stage.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    pointerTarget.x = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    pointerTarget.y = clamp(-((event.clientY - rect.top) / rect.height) * 2 + 1, -1, 1);
  }
  function onStagePointerLeave() {
    pointerTarget.x = 0;
    pointerTarget.y = 0;
  }

  /* ── Drag to spin ── */
  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragging = true;
    activePointer = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    velocity.x = 0;
    velocity.y = 0;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (error) {
      /* best-effort capture */
    }
  }

  function onPointerMove(event) {
    if (!dragging || event.pointerId !== activePointer) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    rotation.y += dx * 0.0078;
    rotation.x = clamp(rotation.x + dy * 0.0048, -0.95, 0.95);
    velocity.y = clamp(dx * 0.32, -3.2, 3.2);
    velocity.x = clamp(dy * 0.2, -2.0, 2.0);
  }

  function endDrag(event) {
    if (event.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
  }

  let task = null;

  if (!reduceMotion) {
    stage.addEventListener('pointermove', onStagePointerMove, { passive: true });
    stage.addEventListener('pointerleave', onStagePointerLeave);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);

    task = ticker.add((dt) => {
      elapsed += dt;
      state.time = elapsed;

      if (!dragging) {
        rotation.y += velocity.y * dt;
        rotation.x = clamp(rotation.x + velocity.x * dt, -0.95, 0.95);
        velocity.y = damp(velocity.y, autoSpeed, 1.0, dt);
        velocity.x = damp(velocity.x, 0, 2.8, dt);
      }

      pointer.x = damp(pointer.x, pointerTarget.x, 3.2, dt);
      pointer.y = damp(pointer.y, pointerTarget.y, 3.2, dt);

      onUpdate(dt, state);
      renderFrame();
    });
  }

  observeVisibility(stage, (visible) => {
    task?.setActive(visible && !reduceMotion);
    if (visible && reduceMotion) renderStatic();
  });

  guardContext(canvas, {
    onLost: () => task?.setActive(false),
  });

  // Defer the first size read so scenes can finish building their objects
  // after this function returns (the initial ResizeObserver emit is sync).
  queueMicrotask(() => {
    observeSize(canvas.parentElement || canvas, resize);
  });

  return {
    scene,
    camera,
    renderer,
    rotation,
    pointer,
    renderStatic,
    dispose() {
      task?.remove();
      stage.removeEventListener('pointermove', onStagePointerMove);
      stage.removeEventListener('pointerleave', onStagePointerLeave);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endDrag);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('lostpointercapture', endDrag);
      renderer.dispose();
    },
  };
}
