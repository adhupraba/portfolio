import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  PALETTE,
  clamp,
  createRenderer,
  damp,
  guardContext,
  isCompactViewport,
  observeSize,
  observeVisibility,
} from '../core/gl.js';
import { SIMPLEX_3D } from '../core/glsl.js';

/* ───────────────────────── Shaders ───────────────────────── */

const LINE_VERT = /* glsl */ `
uniform float uTime;
uniform vec2 uPointer;
uniform float uPointerStrength;

attribute float aSeed;
attribute float aU;

varying float vCrest;
varying float vFade;
varying float vRipple;

${SIMPLEX_3D}

void main() {
  float x = position.x;
  float baseZ = position.z;

  // Each strand meanders in plan view so spacing breathes like contour lines.
  float z = baseZ
    + sin(x * 0.16 + aSeed * 6.2831 + uTime * 0.11) * 1.55
    + cos(x * 0.07 + aSeed * 3.1) * 0.9;

  // Layered terrain noise.
  float n1 = snoise(vec3(x * 0.085, z * 0.1, uTime * 0.045 + aSeed * 0.06));
  float n2 = snoise(vec3(x * 0.21 + 7.0, z * 0.22, uTime * 0.07 + 2.0));
  float n3 = snoise(vec3(x * 0.52 + 11.0, z * 0.48, uTime * 0.1 + 9.0));
  float h = n1 * 2.35 + n2 * 0.9 + n3 * 0.26;

  // A ridge to the right and a soft valley left of centre for composition.
  h += exp(-pow((x - 11.5) / 8.5, 2.0)) * 1.9 * (0.6 + 0.4 * n2);
  h -= exp(-pow((x + 5.0) / 7.0, 2.0)) * 0.85;

  // Pointer ripple — a travelling ring of displacement under the cursor.
  vec2 pd = vec2(x, z) - uPointer;
  float pl = length(pd);
  float ripple = exp(-pl * 0.17) * sin(pl * 1.75 - uTime * 3.0) * 1.15 * uPointerStrength;
  h += ripple;

  vec3 pos = vec3(x, h + 0.2, z);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;

  float fadeFar = smoothstep(-48.0, -33.0, z);
  float fadeNear = 1.0 - smoothstep(1.6, 8.2, z);
  float fadeSide = 1.0 - smoothstep(27.0, 43.0, abs(x));
  float fadeEdge = smoothstep(0.0, 0.045, aU) * (1.0 - smoothstep(0.955, 1.0, aU));

  vFade = fadeFar * fadeNear * fadeSide * fadeEdge;
  vCrest = smoothstep(0.55, 3.3, h + n2 * 0.55);
  vRipple = clamp(abs(ripple) * 1.6 + exp(-pl * 0.3) * 0.55 * uPointerStrength, 0.0, 1.5);
}
`;

const LINE_FRAG = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uHot;
uniform float uOpacity;

varying float vCrest;
varying float vFade;
varying float vRipple;

void main() {
  float crest = smoothstep(0.1, 0.95, vCrest);
  vec3 col = mix(uBase, uHot, crest);
  col = mix(col, uHot * 1.35, clamp(vRipple * 0.5, 0.0, 0.65));
  float brightness = 0.5 + crest * 1.05 + vRipple * 0.85;
  float alpha = uOpacity * vFade * (0.32 + 0.68 * crest);
  gl_FragColor = vec4(col * brightness * alpha, alpha);
}
`;

const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const GLOW_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uWarm;
uniform vec3 uHot;
uniform float uIntensity;
varying vec2 vUv;

void main() {
  vec2 p = (vUv - 0.5) * vec2(2.0, 1.62);
  float d = length(p);
  float breathe = 0.9 + 0.1 * sin(uTime * 0.35);
  float g = exp(-d * 3.1) * smoothstep(1.02, 0.5, d);
  float core = exp(-d * 8.0);
  vec3 col = mix(uWarm, uHot, clamp(core * 1.5, 0.0, 1.0));
  gl_FragColor = vec4(col * (g * 0.5 + core * 0.55) * uIntensity * breathe, 1.0);
}
`;

const DUST_VERT = /* glsl */ `
attribute float aSeed;
attribute float aSize;
attribute float aTone;

uniform float uTime;
uniform float uPixelRatio;

varying float vAlpha;
varying float vTone;

void main() {
  vec3 p = position;
  p.y = mod(p.y + uTime * (0.1 + aSeed * 0.2), 12.0) - 0.3;
  p.x += sin(uTime * 0.3 + aSeed * 21.0) * 0.8;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float tw = 0.5 + 0.5 * sin(uTime * (0.8 + aSeed * 1.8) + aSeed * 40.0);
  gl_PointSize = aSize * uPixelRatio * (30.0 / max(-mv.z, 1.0)) * (0.65 + 0.6 * tw);

  vAlpha = tw * smoothstep(-44.0, -28.0, p.z);
  vTone = aTone;
}
`;

const DUST_FRAG = /* glsl */ `
uniform vec3 uBone;
uniform vec3 uHot;

varying float vAlpha;
varying float vTone;

void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float m = smoothstep(1.0, 0.05, d);
  vec3 col = vTone > 0.8 ? uHot : uBone;
  float a = m * m * vAlpha * 0.72;
  gl_FragColor = vec4(col * a, a);
}
`;

/* ───────────────────────── Helpers ───────────────────────── */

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

function buildStrands(count, segments, rand) {
  const vertexCount = count * segments;
  const positions = new Float32Array(vertexCount * 3);
  const seeds = new Float32Array(vertexCount);
  const us = new Float32Array(vertexCount);
  const indices = new Uint32Array(count * (segments - 1) * 2);

  let n = 0;
  const zStart = -47;
  const zEnd = 8;
  const halfWidth = 46;

  for (let s = 0; s < count; s++) {
    const t = s / (count - 1);
    const z = zStart + (zEnd - zStart) * Math.pow(t, 1.06) + (rand() - 0.5) * 0.3;
    const seed = rand();
    const offset = s * segments;
    for (let k = 0; k < segments; k++) {
      const u = k / (segments - 1);
      const i = offset + k;
      positions[i * 3] = -halfWidth + halfWidth * 2 * u;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = z;
      seeds[i] = seed;
      us[i] = u;
    }
    for (let k = 0; k < segments - 1; k++) {
      indices[n++] = offset + k;
      indices[n++] = offset + k + 1;
    }
  }
  return { positions, seeds, us, indices };
}

/**
 * Hero "Field" — additive topographic strands over an ink horizon with
 * ember glow, floating dust and bloom. Returns `{ setScroll, dispose }`.
 */
export function initHeroField(canvas, { ticker, reduceMotion }) {
  const noop = { setScroll() {}, dispose() {} };
  if (!canvas) return noop;

  const section = canvas.closest('section') || canvas.parentElement;
  const compact = isCompactViewport();
  const strandCount = compact ? 78 : 138;
  const segments = compact ? 96 : 148;

  const rand = mulberry32(202603);
  const renderer = createRenderer(canvas, {
    alpha: false,
    antialias: false,
    dprCap: compact ? 1.5 : 1.75,
    clearColor: PALETTE.ink,
    clearAlpha: 1,
  });
  if (!renderer) return noop;

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 260);
  const camBase = new THREE.Vector3(2.9, 2.9, 14.4);
  const lookBase = new THREE.Vector3(0.7, 0.35, -8);
  const camTarget = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  camera.position.copy(camBase);
  camera.lookAt(lookBase);

  /* ── Terrain group ── */
  const terrain = new THREE.Group();
  terrain.position.set(1.6, 0, 0);
  terrain.rotation.y = -0.09;
  scene.add(terrain);

  const baseColor = new THREE.Color(PALETTE.bone).multiplyScalar(0.7);
  const hotColor = new THREE.Color(PALETTE.vermilion);
  const warmColor = new THREE.Color(0xa5300c);

  const uniforms = {
    uTime: { value: 0 },
    uPointer: { value: new THREE.Vector2(6.5, -3.2) },
    uPointerStrength: { value: 0.55 },
    uBase: { value: baseColor },
    uHot: { value: hotColor },
    uOpacity: { value: compact ? 0.74 : 0.68 },
  };

  const strandData = buildStrands(strandCount, segments, rand);
  const strandGeometry = new THREE.BufferGeometry();
  strandGeometry.setAttribute('position', new THREE.BufferAttribute(strandData.positions, 3));
  strandGeometry.setAttribute('aSeed', new THREE.BufferAttribute(strandData.seeds, 1));
  strandGeometry.setAttribute('aU', new THREE.BufferAttribute(strandData.us, 1));
  strandGeometry.setIndex(new THREE.BufferAttribute(strandData.indices, 1));
  strandGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -20), 90);

  const strandMaterial = new THREE.ShaderMaterial({
    vertexShader: LINE_VERT,
    fragmentShader: LINE_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const strands = new THREE.LineSegments(strandGeometry, strandMaterial);
  strands.frustumCulled = false;
  strands.renderOrder = 2;
  terrain.add(strands);

  /* ── Horizon glow ── */
  const glowUniforms = {
    uTime: uniforms.uTime,
    uWarm: { value: warmColor },
    uHot: { value: hotColor },
    uIntensity: { value: 0.6 },
  };
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(96, 40),
    new THREE.ShaderMaterial({
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: glowUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    })
  );
  glow.position.set(13, 3.2, -52);
  glow.renderOrder = 0;
  glow.frustumCulled = false;
  scene.add(glow);

  /* ── Dust ── */
  const dustCount = compact ? 90 : 230;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustSeeds = new Float32Array(dustCount);
  const dustSizes = new Float32Array(dustCount);
  const dustTones = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (rand() - 0.5) * 56;
    dustPositions[i * 3 + 1] = rand() * 11;
    dustPositions[i * 3 + 2] = -40 + rand() * 46;
    dustSeeds[i] = rand();
    dustSizes[i] = 4 + rand() * 9;
    dustTones[i] = rand() < 0.24 ? 1 : 0;
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeometry.setAttribute('aSeed', new THREE.BufferAttribute(dustSeeds, 1));
  dustGeometry.setAttribute('aSize', new THREE.BufferAttribute(dustSizes, 1));
  dustGeometry.setAttribute('aTone', new THREE.BufferAttribute(dustTones, 1));
  dustGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -15), 90);

  const dustUniforms = {
    uTime: uniforms.uTime,
    uPixelRatio: { value: renderer.getPixelRatio() },
    uBone: { value: new THREE.Color(PALETTE.bone) },
    uHot: { value: new THREE.Color(PALETTE.vermilion) },
  };
  const dust = new THREE.Points(
    dustGeometry,
    new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      uniforms: dustUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    })
  );
  dust.frustumCulled = false;
  dust.renderOrder = 4;
  scene.add(dust);

  /* ── Post-processing (bloom) ── */
  let composer = null;
  try {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.62, 0.2));
    composer.addPass(new OutputPass());
  } catch (error) {
    composer = null;
  }

  /* ── State ── */
  let sizeKnown = false;
  let elapsed = 0;
  let scrollProgress = 0;
  let scrollSmooth = 0;

  const pointerNdc = new THREE.Vector2(0.25, 0.1);
  const pointerSmooth = new THREE.Vector2(0.25, 0.1);
  const pointerWorld = new THREE.Vector2(6.5, -3.2);
  const pointerWorldTarget = new THREE.Vector2(6.5, -3.2);
  let pointerEnergy = 0.55;
  let pointerEnergyTarget = 0.55;
  let lastPointerAt = -10;

  const raycaster = new THREE.Raycaster();
  const planePoint = new THREE.Vector3();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.1);

  function pointerFocus(ndc) {
    if (!sizeKnown) return pointerWorldTarget;
    raycaster.setFromCamera(ndc, camera);
    if (!raycaster.ray.intersectPlane(plane, planePoint)) return pointerWorldTarget;
    terrain.updateMatrixWorld();
    const local = terrain.worldToLocal(planePoint.clone());
    pointerWorldTarget.set(clamp(local.x, -24, 30), clamp(local.z, -30, 2));
    return pointerWorldTarget;
  }

  function resize(w, h) {
    sizeKnown = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 1.75));
    dustUniforms.uPixelRatio.value = renderer.getPixelRatio();
    const aspect = w / h;
    camera.aspect = aspect;
    camera.fov = aspect < 1 ? 58 : aspect < 1.35 ? 50 : 44;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    if (composer) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    }
    if (reduceMotion) renderStatic();
  }

  /* ── Pointer listeners ── */
  function onPointerMove(event) {
    const rect = section.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    pointerNdc.x = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    pointerNdc.y = clamp(-((event.clientY - rect.top) / rect.height) * 2 + 1, -1, 1);
    pointerEnergyTarget = 1.15;
    lastPointerAt = elapsed;
  }
  function onPointerLeave() {
    pointerEnergyTarget = 0.5;
  }
  if (!reduceMotion) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
  }

  /* ── Render loop ── */
  function renderFrame() {
    if (!sizeKnown) return;
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  function updateCamera(dt) {
    scrollSmooth = dt > 0 ? damp(scrollSmooth, scrollProgress, 5, dt) : scrollProgress;
    if (dt > 0) {
      pointerSmooth.x = damp(pointerSmooth.x, pointerNdc.x, 2.4, dt);
      pointerSmooth.y = damp(pointerSmooth.y, pointerNdc.y, 2.4, dt);
    }
    camTarget.set(
      camBase.x + pointerSmooth.x * 0.75 - scrollSmooth * 1.2,
      camBase.y + pointerSmooth.y * 0.4 + scrollSmooth * 3.3,
      camBase.z + scrollSmooth * 5.8
    );
    lookTarget.set(lookBase.x + pointerSmooth.x * 0.35, lookBase.y + scrollSmooth * 1.35, lookBase.z);
    if (dt > 0) {
      camera.position.lerp(camTarget, 1 - Math.exp(-6 * dt));
    } else {
      camera.position.copy(camTarget);
    }
    camera.lookAt(lookTarget);
  }

  function renderStatic() {
    elapsed = 12.4;
    uniforms.uTime.value = elapsed;
    uniforms.uPointer.value.set(7.4, -3.6);
    uniforms.uPointerStrength.value = 0.55;
    pointerSmooth.set(0.2, 0.05);
    updateCamera(0);
    renderFrame();
  }

  const task = ticker.add((dt) => {
    elapsed += dt;
    uniforms.uTime.value = elapsed;

    if (elapsed - lastPointerAt > 2.2) pointerEnergyTarget = 0.5;
    pointerEnergy = damp(pointerEnergy, pointerEnergyTarget, 2.2, dt);
    uniforms.uPointerStrength.value = pointerEnergy;

    const targetWorld = pointerFocus(pointerSmooth);
    pointerWorld.x = damp(pointerWorld.x, targetWorld.x, 4.5, dt);
    pointerWorld.y = damp(pointerWorld.y, targetWorld.y, 4.5, dt);
    uniforms.uPointer.value.copy(pointerWorld);

    updateCamera(dt);
    dust.rotation.y = Math.sin(elapsed * 0.04) * 0.05;
    renderFrame();
  });

  observeVisibility(section, (visible) => {
    task.setActive(visible && !reduceMotion);
    if (visible && reduceMotion) renderStatic();
  });

  guardContext(canvas, { onLost: () => task.setActive(false) });

  observeSize(canvas.parentElement || canvas, resize);
  if (sizeKnown && !reduceMotion) pointerFocus(pointerSmooth);

  if (reduceMotion) {
    task.setActive(false);
    if (sizeKnown) renderStatic();
  }

  return {
    setScroll(p) {
      scrollProgress = clamp(p, 0, 1);
    },
    dispose() {
      task.remove();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      composer?.dispose?.();
      strandGeometry.dispose();
      strandMaterial.dispose();
      glow.geometry.dispose();
      glow.material.dispose();
      dustGeometry.dispose();
      dust.material.dispose();
      renderer.dispose();
    },
  };
}
