import * as THREE from 'three';
import { PALETTE, makeGlowTexture } from '../../core/gl.js';
import { SIMPLEX_3D } from '../../core/glsl.js';
import { createArtifactStage } from './common.js';

/* Core shader — a molten, noise-displaced sphere with a hot fresnel rim. */
const CORE_VERT = /* glsl */ `
uniform float uTime;

varying vec3 vNormalV;
varying vec3 vViewDir;
varying float vNoise;

${SIMPLEX_3D}

void main() {
  vec3 dir = normalize(position);
  float n1 = snoise(dir * 1.7 + vec3(0.0, uTime * 0.16, 0.0));
  float n2 = snoise(dir * 3.7 + vec3(uTime * 0.12, 4.0, 0.0));
  float disp = 1.0 + n1 * 0.16 + n2 * 0.05;
  vec3 p = dir * (1.08 * disp);
  vNoise = n1 * 0.65 + n2 * 0.35;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const CORE_FRAG = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uEmber;
uniform vec3 uHot;
uniform float uTime;

varying vec3 vNormalV;
varying vec3 vViewDir;
varying float vNoise;

${SIMPLEX_3D}

void main() {
  vec3 N = normalize(vNormalV);
  vec3 V = normalize(vViewDir);
  float facing = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - facing, 2.3);

  float swirl = snoise(N * 2.4 + vec3(vNoise * 0.8, uTime * 0.2, 0.0));
  float veins = smoothstep(0.2, 0.8, swirl * 0.5 + 0.5 + vNoise * 0.4);
  float hot = smoothstep(0.1, 0.92, fres + (veins - 0.55) * 0.42);

  vec3 col = mix(uDeep, uEmber, veins * 0.6);
  col = mix(col, uHot, hot);
  col += uHot * pow(fres, 3.6) * 0.95;
  col += vec3(1.0, 0.58, 0.34) * smoothstep(0.8, 1.0, veins) * 0.45;

  gl_FragColor = vec4(col, 1.0);
}
`;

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

/**
 * Vault (FShare) — a wireframe icosahedron shell and orbiting rings around a
 * glowing molten core. Drag to spin.
 */
export function initVault(canvas, { ticker, reduceMotion }) {
  const noop = { dispose() {} };
  if (!canvas) return noop;

  const rand = mulberry32(4107);
  const glowTexture = makeGlowTexture(128);

  const world = new THREE.Group();
  let coreMaterial = null;
  let core = null;
  let coreGlow = null;
  const shells = [];
  const rings = [];
  let dust = null;
  let dustMaterial = null;
  let pulse = 0;
  let burst = null;
  let burstLife = 0;

  const stage = createArtifactStage(canvas, {
    ticker,
    reduceMotion,
    autoSpeed: 0.2,
    fov: 36,
    initialRotation: { x: 0.2, y: 0.3 },
    onResize(w, h, camera) {
      camera.position.z = 8.0 * Math.max(1, 1.16 / (w / h));
    },
    onUpdate(dt, state) {
      if (!core || !coreMaterial) return;
      world.rotation.y = state.rotation.y;
      world.rotation.x = (state.rotation.x - 0.2) * 0.62;
      world.position.x = state.pointer.x * 0.2;
      world.position.y = state.pointer.y * 0.14 + 0.05;

      pulse *= Math.exp(-2.2 * dt);
      const t = state.time;
      coreMaterial.uniforms.uTime.value = t;
      core.rotation.y = t * 0.12;
      core.rotation.x = Math.sin(t * 0.2) * 0.2;
      core.scale.setScalar(1 + pulse * 0.08);

      shells[0].rotation.y = -t * 0.22 - pulse * 1.1;
      shells[0].rotation.x = Math.sin(t * 0.16) * 0.12 + pulse * 0.35;
      shells[1].rotation.y = t * 0.12 + pulse * 0.8;
      shells[1].rotation.z = t * 0.07 - pulse * 0.6;

      for (const ring of rings) {
        ring.angle += dt * ring.speed * (1 + pulse * 2.2);
        ring.sat.position.set(Math.cos(ring.angle) * ring.radius, Math.sin(ring.angle) * ring.radius, 0);
        ring.satGlow.position.copy(ring.sat.position);
        const satPulse = 1 + 0.16 * Math.sin(t * 3.2 + ring.phase);
        ring.sat.scale.setScalar(ring.baseScale * satPulse);
      }

      if (dust) {
        dust.rotation.y = t * 0.045;
        dustMaterial.opacity = 0.42 + 0.14 * Math.sin(t * 1.1);
      }

      if (coreGlow) {
        coreGlow.scale.setScalar(5.4 + pulse * 1.4);
        coreGlow.material.opacity = 0.32 + 0.08 * Math.sin(t * 0.9) + pulse * 0.36;
      }

      if (burst) {
        if (burstLife > 0) {
          burstLife = Math.max(0, burstLife - dt * 1.5);
          const phase = 1 - burstLife;
          burst.visible = true;
          burst.scale.setScalar(1.4 + phase * 4.6);
          burst.material.opacity = Math.sin(phase * Math.PI) * 0.58;
          burst.rotation.z = t * 0.1;
        } else if (burst.visible) {
          burst.visible = false;
        }
      }
    },
  });
  if (!stage) {
    glowTexture.dispose();
    return noop;
  }

  const { scene, camera } = stage;
  camera.position.set(0, 0.1, 8.0);
  camera.lookAt(0, 0, 0);
  scene.add(world);

  const bone = new THREE.Color(PALETTE.bone);
  const vermilion = new THREE.Color(PALETTE.vermilion);

  /* ── Warm bloom behind the core ── */
  coreGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: vermilion,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  coreGlow.scale.setScalar(5.4);
  coreGlow.renderOrder = 0;
  world.add(coreGlow);

  /* ── Molten core ── */
  coreMaterial = new THREE.ShaderMaterial({
    vertexShader: CORE_VERT,
    fragmentShader: CORE_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(0x1c0b06) },
      uEmber: { value: new THREE.Color(0xd63a12) },
      uHot: { value: new THREE.Color(0xff5a28) },
    },
  });
  core = new THREE.Mesh(new THREE.SphereGeometry(1.1, 96, 72), coreMaterial);
  core.renderOrder = 1;
  world.add(core);

  /* ── Expanding lock pulse ring (triggered by project link hover) ── */
  burst = new THREE.Mesh(
    new THREE.RingGeometry(1, 1.055, 72),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff7a4a),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    })
  );
  burst.renderOrder = 3;
  burst.visible = false;
  world.add(burst);

  /* ── Wireframe shells ── */
  const shellGeo = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(2.04, 1));
  const shellMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(PALETTE.bone).multiplyScalar(0.8),
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const shell = new THREE.LineSegments(shellGeo, shellMat);
  shell.renderOrder = 2;
  world.add(shell);

  const cageGeo = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(2.42, 0));
  const cageMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(PALETTE.bone).multiplyScalar(0.55),
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const cage = new THREE.LineSegments(cageGeo, cageMat);
  cage.renderOrder = 2;
  world.add(cage);
  shells.push(shell, cage);

  /* ── Orbiting rings + satellites ── */
  const ringDefs = [
    { radius: 2.52, tube: 0.011, tilt: [1.2, 0.0, 0.34], speed: 0.46, phase: 0.0, hot: true },
    { radius: 2.88, tube: 0.009, tilt: [1.06, 0.72, -0.52], speed: -0.32, phase: 2.1, hot: false },
    { radius: 3.2, tube: 0.008, tilt: [1.42, -0.5, 0.92], speed: 0.21, phase: 4.2, hot: true },
  ];
  const satBaseScale = (hot) => (hot ? 0.1 : 0.075);
  const satGeo = new THREE.OctahedronGeometry(1, 0);

  for (const def of ringDefs) {
    const group = new THREE.Group();
    group.rotation.set(def.tilt[0], def.tilt[1], def.tilt[2]);

    const torus = new THREE.Mesh(
      new THREE.TorusGeometry(def.radius, def.tube, 6, 220),
      new THREE.MeshBasicMaterial({
        color: bone,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      })
    );
    torus.renderOrder = 2;
    group.add(torus);

    const color = def.hot ? vermilion : bone;
    const sat = new THREE.Mesh(
      satGeo,
      new THREE.MeshBasicMaterial({ color: color.clone(), transparent: true, opacity: 0.95 })
    );
    sat.scale.setScalar(satBaseScale(def.hot));
    sat.renderOrder = 4;
    group.add(sat);

    const satGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: color.clone(),
        transparent: true,
        opacity: def.hot ? 0.6 : 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    satGlow.scale.setScalar(def.hot ? 0.64 : 0.44);
    satGlow.renderOrder = 3;
    group.add(satGlow);

    world.add(group);
    rings.push({
      radius: def.radius,
      speed: def.speed,
      phase: def.phase,
      angle: def.phase,
      baseScale: satBaseScale(def.hot),
      sat,
      satGlow,
    });
  }

  /* ── Drifting dust ── */
  const dustCount = 110;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustColors = new Float32Array(dustCount * 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < dustCount; i++) {
    const radius = 2.75 + rand() * 2.3;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    dustPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    dustPositions[i * 3 + 1] = radius * Math.cos(phi) * 0.8;
    dustPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    tmp.copy(rand() < 0.22 ? vermilion : bone).multiplyScalar(0.5 + rand() * 0.5);
    dustColors[i * 3] = tmp.r;
    dustColors[i * 3 + 1] = tmp.g;
    dustColors[i * 3 + 2] = tmp.b;
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeometry.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));
  dustMaterial = new THREE.PointsMaterial({
    map: glowTexture,
    size: 0.17,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  dust = new THREE.Points(dustGeometry, dustMaterial);
  dust.renderOrder = 5;
  world.add(dust);

  return {
    react() {
      if (reduceMotion) return;
      pulse = 1;
      burstLife = 1;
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
