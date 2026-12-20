import * as THREE from 'three';
import {
  PALETTE,
  clamp,
  createRenderer,
  damp,
  guardContext,
  makeGlowTexture,
  observeSize,
  observeVisibility,
} from '../core/gl.js';

/* ───────────────────────── Textures ───────────────────────── */

function makeRingTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  // Outer ring
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = size * 0.028;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.42, 0, Math.PI * 2);
  ctx.stroke();

  // Inner dashed orbit ring
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = size * 0.012;
  ctx.setLineDash([size * 0.055, size * 0.05]);
  ctx.beginPath();
  ctx.arc(c, c, size * 0.32, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Four registration ticks
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i * Math.PI) / 2);
    ctx.fillRect(-size * 0.008, -size * 0.485, size * 0.016, size * 0.075);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/* ───────────────────────── Shaders ───────────────────────── */

const DOT_VERT = /* glsl */ `
attribute float aGlow;

uniform float uPixelRatio;

varying float vGlow;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (2.4 + aGlow * 2.8) * uPixelRatio * (9.0 / max(-mv.z, 2.5));
  vGlow = aGlow;
}
`;

const DOT_FRAG = /* glsl */ `
uniform vec3 uDim;
uniform vec3 uBright;
uniform vec3 uHot;

varying float vGlow;

void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float mask = smoothstep(1.0, 0.25, d);
  vec3 col = mix(uDim, uBright, smoothstep(0.25, 0.85, vGlow));
  col = mix(col, uHot, smoothstep(0.86, 1.0, vGlow));
  float alpha = mask * (0.42 + vGlow * 0.55);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

/* ───────────────────────── Terrain ───────────────────────── */

function terrainHeight(x, z) {
  return (
    Math.sin(x * 0.42 + 1.3) * 0.26 +
    Math.cos(z * 0.5 + x * 0.18) * 0.22 +
    Math.sin((x - z) * 0.24 + 0.6) * 0.18 -
    0.6
  );
}

function routePoints() {
  return [
    new THREE.Vector3(-3.7, 0.5, 0.75),
    new THREE.Vector3(-1.2, 1.25, -0.55),
    new THREE.Vector3(1.1, 2.08, 0.55),
    new THREE.Vector3(3.65, 3.0, -0.35),
  ];
}

/** Approximate distance from a terrain point to the route path in the XZ plane. */
function routeProximity(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const t = clamp(((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz), 0, 1);
    const dx = x - (a.x + abx * t);
    const dz = z - (a.z + abz * t);
    best = Math.min(best, dx * dx + dz * dz);
  }
  return Math.sqrt(best);
}

/**
 * Work "Trajectory" — a dotted terrain under an ascending vermilion route
 * with four career nodes. Drag to orbit; returns `{ setActiveStop, dispose }`.
 */
export function initWorkTrajectory(canvas, { ticker, reduceMotion, onSelectStop }) {
  const noop = { setActiveStop() {}, dispose() {} };
  if (!canvas) return noop;

  const stage = canvas.parentElement || canvas;
  const renderer = createRenderer(canvas, {
    alpha: true,
    antialias: true,
    dprCap: 1.75,
    clearAlpha: 0,
  });
  if (!renderer) return noop;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);

  const glowTexture = makeGlowTexture(128);
  const ringTexture = makeRingTexture(256);

  /* ── Dotted terrain ── */
  const route = routePoints();
  const cols = 50;
  const rows = 28;
  const spanX = 25;
  const spanZ = 15;
  const count = cols * rows;
  const positions = new Float32Array(count * 3);
  const glows = new Float32Array(count);
  let ptr = 0;
  for (let iz = 0; iz < rows; iz++) {
    for (let ix = 0; ix < cols; ix++) {
      const x = (ix / (cols - 1) - 0.5) * spanX;
      const z = (iz / (rows - 1) - 0.5) * spanZ;
      positions[ptr * 3] = x;
      positions[ptr * 3 + 1] = terrainHeight(x, z);
      positions[ptr * 3 + 2] = z;
      const prox = routeProximity(x, z, route);
      const glow = clamp(1 - prox / 4.2, 0, 1) * 0.85;
      glows[ptr] = glow;
      ptr++;
    }
  }
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrainGeo.setAttribute('aGlow', new THREE.BufferAttribute(glows, 1));
  terrainGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 40);

  const terrainUniforms = {
    uPixelRatio: { value: renderer.getPixelRatio() },
    uDim: { value: new THREE.Color(0x857e6d) },
    uBright: { value: new THREE.Color(PALETTE.bone) },
    uHot: { value: new THREE.Color(PALETTE.vermilion) },
  };
  const terrainPoints = new THREE.Points(
    terrainGeo,
    new THREE.ShaderMaterial({
      vertexShader: DOT_VERT,
      fragmentShader: DOT_FRAG,
      uniforms: terrainUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  terrainPoints.frustumCulled = false;
  scene.add(terrainPoints);

  /* ── Route spline ── */
  const curve = new THREE.CatmullRomCurve3(route, false, 'centripetal', 0.5);
  const vermilion = new THREE.Color(PALETTE.vermilion);
  const bone = new THREE.Color(PALETTE.bone);

  const routeHalo = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 200, 0.11, 8, false),
    new THREE.MeshBasicMaterial({
      color: vermilion,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  routeHalo.renderOrder = 1;
  scene.add(routeHalo);

  const routeTube = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 200, 0.03, 8, false),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff7a4a),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  routeTube.renderOrder = 2;
  scene.add(routeTube);

  /* ── Nodes ── */
  const nodeGeo = new THREE.SphereGeometry(1, 16, 16);
  const stopPoints = [0, 1 / 3, 2 / 3, 1].map((t) => curve.getPoint(t));
  const nodes = stopPoints.map((point, index) => {
    const group = new THREE.Group();
    group.position.copy(point);

    const glowMat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: bone.clone(),
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.setScalar(1);
    glowSprite.renderOrder = 6;
    group.add(glowSprite);

    const ringMat = new THREE.SpriteMaterial({
      map: ringTexture,
      color: bone.clone(),
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    const ringSprite = new THREE.Sprite(ringMat);
    ringSprite.scale.setScalar(0.5);
    ringSprite.renderOrder = 7;
    group.add(ringSprite);

    const coreMat = new THREE.MeshBasicMaterial({
      color: bone.clone(),
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
    });
    const core = new THREE.Mesh(nodeGeo, coreMat);
    core.scale.setScalar(0.085);
    core.renderOrder = 8;
    group.add(core);

    scene.add(group);

    // Grounding pin down to the terrain.
    const pinGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, terrainHeight(point.x, point.z) - point.y - 0.05, 0),
    ]);
    const pin = new THREE.Line(
      pinGeo,
      new THREE.LineBasicMaterial({
        color: bone,
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pin.position.copy(point);
    scene.add(pin);

    return {
      index,
      group,
      glowSprite,
      ringSprite,
      core,
      mix: index === 3 ? 1 : 0,
      target: index === 3 ? 1 : 0,
      screenX: 0,
      screenY: 0,
    };
  });

  /* ── Company tags: HTML labels pinned to each 3D node each frame ── */
  const tagEls = Array.from(stage.querySelectorAll('.route-tag'));
  const tagSizes = tagEls.map(() => ({ w: 112, h: 24 }));
  let stageW = 0;
  let stageH = 0;

  function measureTags() {
    tagEls.forEach((tag, i) => {
      tagSizes[i].w = tag.offsetWidth || 112;
      tagSizes[i].h = tag.offsetHeight || 24;
    });
  }

  /* ── Travelling pulse ── */
  const pulseGroup = new THREE.Group();
  const pulseGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(0xffd6c2),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  pulseGlow.scale.setScalar(0.78);
  pulseGlow.renderOrder = 5;
  pulseGroup.add(pulseGlow);
  scene.add(pulseGroup);

  /* ── Orbit camera state ── */
  const target = new THREE.Vector3(-0.05, 1.5, 0.1);
  const AUTO_SPEED = 0.07;
  let aspect = 1.4;
  let baseRadius = 9.2;
  let azimuth = -0.46;
  let polar = 1.1;
  let polarTarget = 1.1;
  let azVelocity = AUTO_SPEED;
  let dragging = false;
  let activePointer = null;
  let lastX = 0;
  let lastY = 0;
  let moved = false;
  let sizeKnown = false;
  let elapsed = 0;

  function applyCamera() {
    const sinP = Math.sin(polar);
    camera.position.set(
      target.x + baseRadius * sinP * Math.sin(azimuth),
      target.y + baseRadius * Math.cos(polar),
      target.z + baseRadius * sinP * Math.cos(azimuth)
    );
    camera.lookAt(target);
  }

  const projVec = new THREE.Vector3();

  /** Project each node to stage pixels and park its company tag beside it. */
  function updateTags() {
    if (!tagEls.length || !stageW || !stageH) return;
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    for (let i = 0; i < tagEls.length; i++) {
      const tag = tagEls[i];
      const node = nodes[Number(tag.dataset.tag)];
      if (!node) continue;
      projVec.copy(node.group.position).project(camera);
      const x = (projVec.x * 0.5 + 0.5) * stageW;
      const y = (-projVec.y * 0.5 + 0.5) * stageH;
      node.screenX = x;
      node.screenY = y;
      const tw = tagSizes[i].w;
      const th = tagSizes[i].h;
      let dx = 15;
      let dy = -th - 15;
      if (x + dx + tw > stageW - 10) dx = -tw - 15;
      if (y + dy < 8) dy = 17;
      if (y + dy + th > stageH - 10) dy = -th - 15;
      const px = clamp(x + dx, 8, Math.max(8, stageW - tw - 8));
      const py = clamp(y + dy, 8, Math.max(8, stageH - th - 8));
      tag.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
    }
  }

  function resize(w, h) {
    stageW = w;
    stageH = h;
    aspect = w / h;
    sizeKnown = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    terrainUniforms.uPixelRatio.value = renderer.getPixelRatio();
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    baseRadius = clamp(13.0 / aspect, 8.8, 14.6);
    applyCamera();
    measureTags();
    updateTags();
    if (reduceMotion) snapAndRender();
  }

  /* ── Pointer orbit + node selection ── */
  function nearestNode(clientX, clientY, threshold = 30) {
    const rect = stage.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = -1;
    let bestDist = threshold * threshold;
    for (const node of nodes) {
      const dx = node.screenX - x;
      const dy = node.screenY - y;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = node.index;
      }
    }
    return best;
  }

  function onPointerDown(event) {
    if (reduceMotion || (event.pointerType === 'mouse' && event.button !== 0)) return;
    canvas.style.cursor = '';
    dragging = true;
    moved = false;
    activePointer = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    azVelocity = 0;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (error) {
      /* capture is best-effort */
    }
  }

  function onPointerMove(event) {
    if (!dragging || event.pointerId !== activePointer) {
      if (!dragging) canvas.style.cursor = nearestNode(event.clientX, event.clientY, 26) >= 0 ? 'pointer' : '';
      return;
    }
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    lastX = event.clientX;
    lastY = event.clientY;
    azimuth -= dx * 0.0062;
    azVelocity = clamp(-dx * 0.24, -2.4, 2.4);
    polarTarget = clamp(polarTarget - dy * 0.0036, 0.74, 1.36);
  }

  function endDrag(event) {
    if (event.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
  }

  function onPointerUp(event) {
    if (event.pointerId !== activePointer) return;
    const clicked = !moved;
    dragging = false;
    activePointer = null;
    if (clicked) {
      const picked = nearestNode(event.clientX, event.clientY, 30);
      if (picked >= 0 && typeof onSelectStop === 'function') onSelectStop(picked);
    }
  }

  function onPointerLeave() {
    if (!dragging) canvas.style.cursor = '';
  }

  if (!reduceMotion) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', onPointerLeave);
  }

  /* ── Node styling ── */
  const tmpColor = new THREE.Color();

  function styleNode(node, mix, time) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.6 + node.index * 1.3);
    tmpColor.copy(bone).lerp(vermilion, mix);
    node.glowSprite.material.color.copy(tmpColor);
    node.glowSprite.material.opacity = 0.4 + mix * 0.5;
    node.glowSprite.scale.setScalar((0.62 + mix * 1.05) * (1 + pulse * 0.1 * mix));

    node.ringSprite.material.color.copy(tmpColor);
    node.ringSprite.material.opacity = 0.32 + mix * 0.66;
    node.ringSprite.scale.setScalar(0.4 + mix * 0.46 + pulse * 0.05 * mix);
    node.ringSprite.material.rotation = time * (node.index % 2 ? -0.35 : 0.35);

    node.core.material.color.copy(tmpColor);
    node.core.scale.setScalar(0.07 + mix * 0.05 + pulse * 0.014 * mix);
  }

  function applyNodes(instant) {
    for (const node of nodes) {
      if (instant) node.mix = node.target;
      styleNode(node, node.mix, elapsed);
    }
  }

  function renderFrame() {
    if (!sizeKnown) return;
    renderer.render(scene, camera);
  }

  function snapAndRender() {
    applyNodes(true);
    pulseGroup.position.copy(curve.getPoint((elapsed * 0.05) % 1));
    updateTags();
    renderFrame();
  }

  const task = ticker.add((dt) => {
    elapsed += dt;
    if (!dragging) azVelocity = damp(azVelocity, AUTO_SPEED, 0.85, dt);
    azimuth += azVelocity * dt;
    polar = damp(polar, polarTarget, 5, dt);
    applyCamera();
    updateTags();

    for (const node of nodes) {
      node.mix = damp(node.mix, node.target, 5.5, dt);
      styleNode(node, node.mix, elapsed);
    }

    const tp = (elapsed * 0.052) % 1;
    pulseGroup.position.copy(curve.getPoint(tp));
    const pulseScale = 0.62 + 0.26 * Math.sin(elapsed * 5.5);
    pulseGlow.scale.setScalar(pulseScale);

    renderFrame();
  });

  observeVisibility(stage, (visible) => {
    task.setActive(visible && !reduceMotion);
    if (visible && reduceMotion) snapAndRender();
  });

  guardContext(canvas, { onLost: () => task.setActive(false) });

  observeSize(stage, resize);

  // Web fonts can finish loading after the first measurement; re-measure once.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready
      .then(() => {
        measureTags();
        if (reduceMotion && sizeKnown) snapAndRender();
      })
      .catch(() => {});
  }

  if (reduceMotion) {
    task.setActive(false);
    elapsed = 8.2;
    if (sizeKnown) snapAndRender();
  }

  return {
    setActiveStop(index) {
      const stop = clamp(Number(index) || 0, 0, nodes.length - 1);
      for (const node of nodes) node.target = node.index === stop ? 1 : 0;
      if (reduceMotion) {
        elapsed = 8.2;
        snapAndRender();
      }
    },
    dispose() {
      task.remove();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      scene.traverse((object) => {
        object.geometry?.dispose?.();
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) {
            material.map?.dispose?.();
            material.dispose?.();
          }
        }
      });
      glowTexture.dispose();
      ringTexture.dispose();
      renderer.dispose();
    },
  };
}
