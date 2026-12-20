import * as THREE from 'three';
import {
  PALETTE,
  clamp,
  createRenderer,
  damp,
  guardContext,
  isCompactViewport,
  makeGlowTexture,
  observeSize,
  observeVisibility,
} from '../core/gl.js';
import { SIMPLEX_3D } from '../core/glsl.js';

/* ───────────────────────── Shaders ───────────────────────── */

const ORB_VERT = /* glsl */ `
varying vec3 vNormalV;
varying vec3 vViewDir;
varying vec3 vPos;

void main() {
  vPos = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const ORB_FRAG = /* glsl */ `
uniform float uTime;
uniform float uFlare;
uniform vec3 uDeep;
uniform vec3 uEmber;
uniform vec3 uHot;
uniform vec3 uBone;

varying vec3 vNormalV;
varying vec3 vViewDir;
varying vec3 vPos;

${SIMPLEX_3D}

void main() {
  vec3 N = normalize(vNormalV);
  vec3 V = normalize(vViewDir);
  float facing = clamp(dot(N, V), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.3);

  vec3 dir = normalize(vPos);
  float turb = snoise(dir * 3.1 + vec3(0.0, uTime * 0.15, 0.0));
  float turb2 = snoise(dir * 6.2 + vec3(uTime * 0.1, 2.0, 0.0));
  float swirl = snoise(dir * 2.1 + vec3(uTime * 0.05, 0.0, uTime * 0.04));

  // Hotter on the upper-right limb, like a backlit eclipse.
  float limb = 0.28 + 0.72 * smoothstep(-0.9, 1.1, N.x * 0.72 + N.y * 0.62);
  float ring = rim * limb * (0.82 + 0.2 * turb + 0.12 * turb2);
  ring += pow(rim, 4.2) * 0.65 * limb;
  ring *= 1.0 + uFlare * 0.55;

  vec3 col = uDeep * (0.72 + 0.32 * swirl);
  col += uEmber * smoothstep(0.1, 0.85, swirl * 0.5 + 0.5) * (1.0 - facing) * 0.5;
  col += mix(uEmber, uHot, smoothstep(0.2, 0.9, limb + turb * 0.18)) * ring * 1.95;
  col += uBone * pow(ring, 3.2) * 0.55;
  col += uHot * uFlare * pow(1.0 - facing, 1.8) * 0.28;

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
 * Contact "Eclipse" — a shader orb with a fiery rim, additive halo, orbit ring
 * and satellite, plus drifting dust. Pointer parallax + scroll lift.
 */
export function initContactEclipse(canvas, { ticker, reduceMotion }) {
  const noop = { dispose() {} };
  if (!canvas) return noop;

  const section = canvas.closest('section') || canvas.parentElement;
  const compact = isCompactViewport();
  const rand = mulberry32(5502);

  const renderer = createRenderer(canvas, {
    alpha: true,
    antialias: true,
    dprCap: compact ? 1.5 : 1.75,
    clearAlpha: 0,
  });
  if (!renderer) return noop;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 160);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);

  const glowTexture = makeGlowTexture(128);

  /* ── Orb group ── */
  const orbGroup = new THREE.Group();
  scene.add(orbGroup);
  const orb = new THREE.Group();
  orbGroup.add(orb);

  // Soft halo behind the disc
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(PALETTE.vermilion),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  halo.scale.setScalar(10.5);
  halo.renderOrder = 0;
  orb.add(halo);

  const haloInner = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(0xffb38e),
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  haloInner.scale.setScalar(5.2);
  haloInner.renderOrder = 1;
  orb.add(haloInner);

  const orbMaterial = new THREE.ShaderMaterial({
    vertexShader: ORB_VERT,
    fragmentShader: ORB_FRAG,
    // Transparent so the renderer draws the halo sprites (renderOrder 0–1)
    // underneath the disc (renderOrder 2) instead of glowing over its face.
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uFlare: { value: 0 },
      uDeep: { value: new THREE.Color(0x130805) },
      uEmber: { value: new THREE.Color(0xc4340e) },
      uHot: { value: new THREE.Color(0xff5a28) },
      uBone: { value: new THREE.Color(0xffe3cc) },
    },
  });
  const orbMesh = new THREE.Mesh(new THREE.SphereGeometry(2.0, 96, 72), orbMaterial);
  orbMesh.renderOrder = 2;
  orb.add(orbMesh);

  // Thin bone limb highlight sprite for a photographic ring accent
  const ringSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(0xfff0e2),
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  ringSprite.scale.setScalar(6.4);
  ringSprite.renderOrder = 3;
  orb.add(ringSprite);

  /* ── Orbit ring + satellite ── */
  const orbit = new THREE.Group();
  orbit.rotation.set(1.16, -0.18, 0.42);
  orbGroup.add(orbit);

  const orbitRing = new THREE.Mesh(
    new THREE.TorusGeometry(3.15, 0.012, 6, 240),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.bone),
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    })
  );
  orbitRing.renderOrder = 5;
  orbit.add(orbitRing);

  const orbitRingFar = new THREE.Mesh(
    new THREE.TorusGeometry(3.75, 0.008, 6, 240),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.bone),
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
    })
  );
  orbitRingFar.rotation.set(0.3, 0.3, 0);
  orbitRingFar.renderOrder = 1;
  orbit.add(orbitRingFar);

  const satellite = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5a2c) })
  );
  satellite.renderOrder = 6;
  orbit.add(satellite);

  const satelliteGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(PALETTE.vermilion),
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  satelliteGlow.scale.setScalar(0.62);
  satelliteGlow.renderOrder = 6;
  orbit.add(satelliteGlow);

  /* ── Drifting dust ── */
  const dustCount = compact ? 60 : 120;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustColors = new Float32Array(dustCount * 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < dustCount; i++) {
    const radius = 2.6 + rand() * 6.5;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    dustPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    dustPositions[i * 3 + 1] = radius * Math.cos(phi) * 0.72;
    dustPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta) * 0.5 - 1.2;
    tmp
      .copy(rand() < 0.24 ? new THREE.Color(PALETTE.vermilion) : new THREE.Color(PALETTE.bone))
      .multiplyScalar(0.4 + rand() * 0.55);
    dustColors[i * 3] = tmp.r;
    dustColors[i * 3 + 1] = tmp.g;
    dustColors[i * 3 + 2] = tmp.b;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeo.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));
  const dustMaterial = new THREE.PointsMaterial({
    map: glowTexture,
    size: 0.2,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dust = new THREE.Points(dustGeo, dustMaterial);
  dust.renderOrder = 7;
  orbGroup.add(dust);

  /* ── Layout + state ── */
  const base = { x: 0, y: 0, scale: 0.4, parallax: 0.2, lift: 0.4 };
  const pointerTarget = { x: 0, y: 0 };
  const pointer = { x: 0, y: 0 };
  let sizeKnown = false;
  let elapsed = 0;
  let scrollLift = 0;
  let flare = 0;
  let orbitPhase = 0;

  const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(35 / 2));
  const ORB_RADIUS = 2.0;

  /**
   * The canvas spans the whole contact section, which can be much taller than
   * the viewport. Map desired *pixel* positions (relative to the canvas'
   * top-left) onto the camera's z = 0 plane so the orb frames consistently on
   * any section height or viewport width.
   */
  function layout(w, h) {
    const ppu = h / 2 / (camera.position.z * TAN_HALF_FOV); // px per world unit
    const narrow = w < 760;
    let cx;
    let cy;
    let radiusPx;
    if (narrow) {
      radiusPx = Math.min(w * 0.29, 150);
      cx = w * 0.5;
      cy = Math.min(w * 0.62, h * 0.2);
    } else {
      radiusPx = Math.min(w * 0.13, 230);
      cx = w * 0.76;
      cy = Math.min(w * 0.35, h * 0.32);
    }
    base.x = (cx - w / 2) / ppu;
    base.y = (h / 2 - cy) / ppu;
    base.scale = radiusPx / (ORB_RADIUS * ppu);
    base.parallax = ORB_RADIUS * base.scale * 0.5;
    base.lift = ORB_RADIUS * base.scale * 1.15;
    orbGroup.position.set(base.x, base.y, 0);
    orbGroup.scale.setScalar(base.scale);
  }

  /* ── Render helpers ── */
  function renderFrame() {
    if (!sizeKnown) return;
    renderer.render(scene, camera);
  }

  function renderStatic() {
    elapsed = 9.4;
    flare = 0;
    orbitPhase = elapsed * 0.24;
    scrollLift = 0;
    pointer.x = 0.2;
    pointer.y = 0.12;
    applyStatic();
    orbMaterial.uniforms.uTime.value = elapsed;
    orbMaterial.uniforms.uFlare.value = 0;
    updateOrbit();
    renderFrame();
  }

  function applyStatic() {
    orbGroup.position.set(base.x + base.parallax * 0.4, base.y + base.parallax * 0.25, 0);
    orbGroup.scale.setScalar(base.scale);
    orbGroup.rotation.y = 0.06;
    orbGroup.rotation.x = -0.04;
  }

  function updateOrbit() {
    const angle = orbitPhase;
    satellite.position.set(Math.cos(angle) * 3.15, Math.sin(angle) * 3.15, 0);
    satelliteGlow.position.copy(satellite.position);
    orbit.rotation.z = 0.42 + Math.sin(elapsed * 0.2) * 0.08;
  }

  function resize(w, h) {
    sizeKnown = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    layout(w, h);
    if (reduceMotion) renderStatic();
  }

  /* ── Pointer ── */
  function onPointerMove(event) {
    pointerTarget.x = clamp((event.clientX / window.innerWidth) * 2 - 1, -1, 1);
    pointerTarget.y = clamp(-(event.clientY / window.innerHeight) * 2 + 1, -1, 1);
  }
  if (!reduceMotion) window.addEventListener('pointermove', onPointerMove, { passive: true });

  /* ── Ticker ── */
  const task = ticker.add((dt) => {
    elapsed += dt;
    flare *= Math.exp(-2.1 * dt);
    orbitPhase += dt * (0.24 + flare * 2.8);

    pointer.x = damp(pointer.x, pointerTarget.x, 2.6, dt);
    pointer.y = damp(pointer.y, pointerTarget.y, 2.6, dt);

    // Scroll lift: orb rises gently as the section travels through the viewport.
    const rect = section.getBoundingClientRect();
    const progress = clamp((window.innerHeight - rect.top) / (window.innerHeight + rect.height), 0, 1);
    scrollLift = damp(scrollLift, (progress - 0.5) * base.lift, 4, dt);

    orbGroup.position.x = damp(orbGroup.position.x, base.x + pointer.x * base.parallax, 3.2, dt);
    orbGroup.position.y = damp(
      orbGroup.position.y,
      base.y + pointer.y * base.parallax * 0.65 + scrollLift,
      3.2,
      dt
    );
    orbGroup.scale.setScalar(base.scale);
    orbGroup.rotation.y = damp(orbGroup.rotation.y, pointer.x * 0.22, 3, dt);
    orbGroup.rotation.x = damp(orbGroup.rotation.x, -pointer.y * 0.16, 3, dt);

    orbMaterial.uniforms.uTime.value = elapsed;
    orbMaterial.uniforms.uFlare.value = flare;
    orbMesh.rotation.y = Math.sin(elapsed * 0.12) * 0.08 + flare * 0.16;
    halo.scale.setScalar(10.5 + flare * 1.0);
    halo.material.opacity = 0.38 + 0.06 * Math.sin(elapsed * 0.7) + flare * 0.22;
    haloInner.material.opacity = 0.3 + 0.06 * Math.sin(elapsed * 1.1 + 1.0) + flare * 0.2;
    ringSprite.material.opacity = 0.16 + 0.06 * Math.sin(elapsed * 0.9 + 0.5) + flare * 0.16;
    dust.rotation.y = elapsed * 0.03;
    dustMaterial.opacity = 0.42 + 0.12 * Math.sin(elapsed * 0.9);

    updateOrbit();
    renderFrame();
  });

  observeVisibility(section, (visible) => {
    task.setActive(visible && !reduceMotion);
    if (visible && reduceMotion) renderStatic();
  });

  guardContext(canvas, { onLost: () => task.setActive(false) });

  observeSize(canvas.parentElement || canvas, resize);

  if (reduceMotion) {
    task.setActive(false);
    if (sizeKnown) renderStatic();
  }

  return {
    react() {
      if (reduceMotion) return;
      flare = 1;
    },
    dispose() {
      task.remove();
      window.removeEventListener('pointermove', onPointerMove);
      scene.traverse((object) => {
        object.geometry?.dispose?.();
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) material.dispose?.();
        }
      });
      glowTexture.dispose();
      renderer.dispose();
    },
  };
}
