import * as THREE from 'three';
import { PALETTE, isCompactViewport, makeGlowTexture } from '../../core/gl.js';
import { createArtifactStage } from './common.js';

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FACE_TONES = [
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z
  0.82, 0.5, 1.0, 0.32, 0.66, 0.42,
];

/** A unit box whose base sits on y = 0, with baked per-face shading. */
function makePillarGeometry() {
  const geometry = new THREE.BoxGeometry(0.36, 1, 0.36);
  geometry.translate(0, 0.5, 0);
  const colors = new Float32Array(24 * 3);
  for (let face = 0; face < 6; face++) {
    const tone = FACE_TONES[face];
    for (let v = 0; v < 4; v++) {
      const i = (face * 4 + v) * 3;
      colors[i] = tone;
      colors[i + 1] = tone;
      colors[i + 2] = tone;
    }
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/**
 * Threads (Breadit) — an isometric grid of pillars rising and falling in
 * slow radial waves, scattered with a few vermilion threads.
 */
export function initThreads(canvas, { ticker, reduceMotion }) {
  const noop = { dispose() {} };
  if (!canvas) return noop;

  const rand = mulberry32(7711);
  const compact = isCompactViewport();
  const N = compact ? 15 : 19;
  const spacing = compact ? 0.68 : 0.62;
  const offset = ((N - 1) / 2) * spacing;

  let ready = false;
  let pillars = null;
  let gridGroup = null;
  let dust = null;
  let dustMaterial = null;
  let rippleActive = false;
  let rippleRadius = 0;
  let rippleStrength = 0;
  const cells = [];

  const stage = createArtifactStage(canvas, {
    ticker,
    reduceMotion,
    autoSpeed: 0.09,
    orthographic: true,
    initialRotation: { x: 0.18, y: 0.0 },
    onResize(w, h, camera) {
      const aspect = w / h;
      const halfW = 8.1;
      camera.left = -halfW;
      camera.right = halfW;
      camera.top = halfW / aspect;
      camera.bottom = -halfW / aspect;
      camera.updateProjectionMatrix();
    },
    onUpdate(dt, state) {
      if (!ready) return;
      const t = state.time;

      gridGroup.rotation.y = state.rotation.y;
      gridGroup.rotation.x = (state.rotation.x - 0.18) * 0.16;
      gridGroup.position.x = state.pointer.x * 0.4;
      gridGroup.position.z = state.pointer.y * 0.28;

      if (rippleActive) {
        rippleRadius += dt * 9.2;
        rippleStrength = Math.max(0, 1 - rippleRadius / 10.5);
        if (rippleRadius > 10.5) {
          rippleActive = false;
          rippleStrength = 0;
        }
      }

      const dummy = dummyObject;
      const color = workColor;

      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const { x, z, radial, hot } = cell;

        const waveA = 0.5 + 0.5 * Math.sin(radial * 1.12 - t * 1.65 + 0.5);
        const waveB = 0.5 + 0.5 * Math.sin((x - z) * 0.7 + t * 0.95);
        const waveC = 0.5 + 0.5 * Math.sin((x * 0.6 + z) * 1.5 - t * 1.3);
        const falloff = 0.34 + 0.66 * Math.exp(-(radial * radial) / 46);
        let rippleLift = 0;
        let rippleHeat = 0;
        if (rippleActive) {
          const d = radial - rippleRadius;
          const band = Math.exp(-(d * d) / 2.2);
          rippleLift = Math.min(2.2, band * rippleStrength * 1.9);
          rippleHeat = band * rippleStrength;
        }
        const h =
          0.14 +
          (waveA * 1.02 * falloff + waveB * 0.34 + waveC * 0.16 * falloff) *
            (hot ? 1.28 : 1) +
          rippleLift;

        dummy.position.set(x, 0, z);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        pillars.setMatrixAt(i, dummy.matrix);

        const level = 0.3 + Math.min(h, 2.1) * 0.62;
        color
          .copy(baseColor)
          .lerp(hotColor, hot ? 1 : rippleHeat * 0.55)
          .multiplyScalar(level);
        pillars.setColorAt(i, color);
      }
      pillars.instanceMatrix.needsUpdate = true;
      pillars.instanceColor.needsUpdate = true;

      if (dust) {
        dust.position.y = Math.sin(t * 0.3) * 0.2;
        dustMaterial.opacity = 0.32 + 0.1 * Math.sin(t * 1.1);
      }
    },
  });
  if (!stage) return noop;

  const { scene, camera } = stage;
  camera.position.set(12.5, 11.2, 12.5);
  camera.lookAt(0, 0.25, 0);

  const boneColor = new THREE.Color(PALETTE.bone);
  const hotColor = new THREE.Color(PALETTE.vermilion);
  const baseColor = new THREE.Color(PALETTE.bone).multiplyScalar(0.86);
  const workColor = new THREE.Color();
  const dummyObject = new THREE.Object3D();
  const glowTexture = makeGlowTexture(96);

  gridGroup = new THREE.Group();
  scene.add(gridGroup);

  /* ── Pillars ── */
  const total = N * N;
  const pillarGeo = makePillarGeometry();
  pillars = new THREE.InstancedMesh(
    pillarGeo,
    new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }),
    total
  );
  pillars.frustumCulled = false;
  pillars.renderOrder = 3;
  gridGroup.add(pillars);

  let index = 0;
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const x = ix * spacing - offset;
      const z = iz * spacing - offset;
      const radial = Math.hypot(x * 0.92, z * 1.06);
      // A few scattered vermilion threads (deterministic, roughly 1 in 13).
      const r = rand();
      const hot = r < 0.07;
      cells.push({ x, z, radial, hot });
      pillars.setColorAt(index, hot ? hotColor : baseColor);
      index++;
    }
  }
  pillars.instanceColor.needsUpdate = true;

  /* ── Faint grid rails under the pillars ── */
  const railPoints = [];
  const edge = offset + spacing * 0.5;
  for (let i = 0; i <= N; i++) {
    const p = -edge + i * spacing;
    railPoints.push(new THREE.Vector3(p, -0.01, -edge), new THREE.Vector3(p, -0.01, edge));
    railPoints.push(new THREE.Vector3(-edge, -0.01, p), new THREE.Vector3(edge, -0.01, p));
  }
  const rails = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(railPoints),
    new THREE.LineBasicMaterial({
      color: new THREE.Color(PALETTE.bone).multiplyScalar(0.6),
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    })
  );
  rails.renderOrder = 0;
  gridGroup.add(rails);

  /* ── A few drifting motes above the grid ── */
  const dustCount = compact ? 26 : 44;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustColors = new Float32Array(dustCount * 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (rand() - 0.5) * 15;
    dustPositions[i * 3 + 1] = 1.2 + rand() * 4.2;
    dustPositions[i * 3 + 2] = (rand() - 0.5) * 15;
    tmp.copy(rand() < 0.25 ? hotColor : boneColor).multiplyScalar(0.4 + rand() * 0.5);
    dustColors[i * 3] = tmp.r;
    dustColors[i * 3 + 1] = tmp.g;
    dustColors[i * 3 + 2] = tmp.b;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeo.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));
  dustMaterial = new THREE.PointsMaterial({
    map: glowTexture,
    size: 0.32,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  dust = new THREE.Points(dustGeo, dustMaterial);
  dust.frustumCulled = false;
  dust.renderOrder = 5;
  scene.add(dust);

  ready = true;

  return {
    react() {
      if (reduceMotion) return;
      rippleActive = true;
      rippleRadius = 0;
      rippleStrength = 1;
    },
    dispose() {
      stage.dispose();
      glowTexture.dispose();
      scene.traverse((object) => {
        object.geometry?.dispose?.();
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) material.dispose?.();
        }
      });
    },
  };
}
