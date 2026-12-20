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

/* Simplified India outline (lon, lat) — Natural Earth public-domain data. */
const INDIA = [
  [77.84,35.49], [78.91,34.32], [78.81,33.51], [79.21,32.99], [79.18,32.48], [78.46,32.62],
  [78.74,31.52], [79.72,30.88], [81.11,30.18], [80.48,29.73], [80.09,28.79], [81.06,28.42],
  [82.0,27.93], [83.3,27.36], [84.68,27.23], [85.25,26.73], [86.02,26.63], [87.33,26.4],
  [88.06,26.41], [88.17,26.81], [88.04,27.45], [88.12,27.88], [88.73,28.09], [88.81,27.3],
  [88.84,27.1], [89.74,26.72], [90.37,26.88], [91.22,26.81], [92.03,26.84], [92.1,27.45],
  [91.7,27.77], [92.5,27.9], [93.41,28.64], [94.57,29.28], [95.4,29.03], [96.12,29.45],
  [96.59,28.83], [96.25,28.41], [97.33,28.26], [97.4,27.88], [97.05,27.7], [97.13,27.08],
  [96.42,27.26], [95.12,26.57], [95.16,26.0], [94.6,25.16], [94.55,24.68], [94.11,23.85],
  [93.33,24.08], [93.29,23.04], [93.06,22.7], [93.17,22.28], [92.67,22.04], [92.15,23.63],
  [91.87,23.62], [91.71,22.99], [91.16,23.5], [91.47,24.07], [91.92,24.13], [92.38,24.98],
  [91.8,25.15], [90.87,25.13], [89.92,25.27], [89.83,25.97], [89.36,26.01], [88.56,26.45],
  [88.21,25.77], [88.93,25.24], [88.31,24.87], [88.08,24.5], [88.7,24.23], [88.53,23.63],
  [88.88,22.88], [89.03,22.06], [88.89,21.69], [88.21,21.7], [86.98,21.5], [87.03,20.74],
  [86.5,20.15], [85.06,19.48], [83.94,18.3], [83.19,17.67], [82.19,17.02], [82.19,16.56],
  [81.69,16.31], [80.79,15.95], [80.32,15.9], [80.03,15.14], [80.23,13.84], [80.29,13.01],
  [79.86,12.06], [79.86,10.36], [79.34,10.31], [78.89,9.55], [79.19,9.22], [78.28,8.93],
  [77.94,8.25], [77.54,7.97], [76.59,8.9], [76.13,10.3], [75.75,11.31], [75.4,11.78],
  [74.86,12.74], [74.62,13.99], [74.44,14.62], [73.53,15.99], [73.12,17.93], [72.82,19.21],
  [72.82,20.42], [72.63,21.36], [71.18,20.76], [70.47,20.88], [69.16,22.09], [69.64,22.45],
  [69.35,22.84], [68.18,23.69], [68.84,24.36], [71.04,24.36], [70.84,25.22], [70.28,25.72],
  [70.17,26.49], [69.51,26.94], [70.62,27.99], [71.78,27.91], [72.82,28.96], [73.45,29.98],
  [74.42,30.98], [74.41,31.69], [75.26,32.27], [74.45,32.76], [74.1,33.44], [73.75,34.32],
  [74.24,34.75], [75.76,34.5], [76.87,34.65], [77.84,35.49],
];

/* The six postcard trips, in postcard order. `dx/dy` fan their pins out
   slightly around the southern cluster so every button stays tappable. */
const STOPS = [
  { key: 'coorg', name: 'Coorg', lat: 12.42, lon: 75.74, dx: -17, dy: -15 },
  { key: 'manali', name: 'Manali', lat: 32.24, lon: 77.19, dx: 17, dy: -10 },
  { key: 'kochi', name: 'Kochi', lat: 9.93, lon: 76.27, dx: -16, dy: 15 },
  { key: 'muzhappilangad', name: 'Muzhappilangad', lat: 11.8, lon: 75.45, dx: 2, dy: 22 },
  { key: 'agra', name: 'Agra', lat: 27.18, lon: 78.02, dx: 17, dy: -8 },
  { key: 'bengaluru', name: 'Bengaluru', lat: 12.97, lon: 77.59, dx: 18, dy: 9 },
];

const LON_C = 82.79;
const LAT_C = 21.73;
const MAP_SCALE = 0.145;

const DOT_VERT = /* glsl */ `
attribute float aGlow;

uniform float uPixelRatio;

varying float vGlow;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (2.8 + aGlow * 2.9) * uPixelRatio * (8.2 / max(-mv.z, 2.0));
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
  vec3 col = mix(uDim, uBright, smoothstep(0.15, 0.75, vGlow));
  col = mix(col, uHot, smoothstep(0.78, 1.0, vGlow));
  float alpha = mask * (0.56 + vGlow * 0.44);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

function mapPoint(lon, lat, z = 0) {
  return new THREE.Vector3((lon - LON_C) * MAP_SCALE, (lat - LAT_C) * MAP_SCALE, z);
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function elevation(x, y) {
  return (
    0.035 +
    Math.sin(x * 1.05 + y * 0.45) * 0.045 +
    Math.cos(y * 1.35 - x * 0.35) * 0.03 +
    Math.sin((x + y) * 2.1) * 0.016
  );
}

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
 * Travel Atlas — a dotted 3D relief map of India with glowing postcard stops,
 * connecting route arcs and a travelling pulse. Tilt it with a drag; the DOM
 * pins are projected from the 3D markers each frame.
 */
export function initTravelAtlas(canvas, { ticker, reduceMotion }) {
  const noop = { setActive() {}, dispose() {} };
  if (!canvas) return noop;

  const stage = canvas.closest('.atlas__stage') || canvas.parentElement || canvas;
  const compact = isCompactViewport();
  const rand = mulberry32(3081);

  const renderer = createRenderer(canvas, {
    alpha: true,
    antialias: true,
    dprCap: compact ? 1.5 : 1.75,
    clearAlpha: 0,
  });
  if (!renderer) return noop;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  camera.position.set(0, 0, 8.8);
  camera.lookAt(0, 0, 0);

  const mapGroup = new THREE.Group();
  scene.add(mapGroup);

  const glowTexture = makeGlowTexture(128);
  const boneColor = new THREE.Color(PALETTE.bone);
  const vermilion = new THREE.Color(PALETTE.vermilion);
  const hotLit = new THREE.Color(0xff6a3d);
  const tmpColor = new THREE.Color();
  const tmpVec = new THREE.Vector3();

  /* ── Dotted relief map of India ── */
  const stopPoints = STOPS.map((stop) => {
    const x = (stop.lon - LON_C) * MAP_SCALE;
    const y = (stop.lat - LAT_C) * MAP_SCALE;
    return new THREE.Vector3(x, y, elevation(x, y) + 0.06);
  });

  const step = compact ? 0.88 : 0.62;
  const positions = [];
  const glows = [];
  for (let lat = 7.8; lat <= 35.8; lat += step * 0.86) {
    const rowOffset = Math.round((lat - 7.8) / (step * 0.86)) % 2 ? step * 0.5 : 0;
    for (let lon = 68.0 + rowOffset; lon <= 97.7; lon += step) {
      if (!pointInPolygon(lon, lat, INDIA)) continue;
      const p = mapPoint(lon, lat, 0);
      let z = elevation(p.x, p.y);
      let glow = 0.2 + rand() * 0.16;
      let nearest = Infinity;
      for (const stop of stopPoints) {
        const d = Math.hypot(stop.x - p.x, stop.y - p.y);
        if (d < nearest) nearest = d;
      }
      const proximity = Math.max(0, 1 - nearest / 0.56);
      glow += proximity * proximity * 0.45;
      z += proximity * proximity * 0.09;
      positions.push(p.x, p.y, z);
      glows.push(clamp(glow, 0, 1));
    }
  }

  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  terrainGeo.setAttribute('aGlow', new THREE.Float32BufferAttribute(glows, 1));
  terrainGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 12);

  const terrainPoints = new THREE.Points(
    terrainGeo,
    new THREE.ShaderMaterial({
      vertexShader: DOT_VERT,
      fragmentShader: DOT_FRAG,
      uniforms: {
        uPixelRatio: { value: renderer.getPixelRatio() },
        uDim: { value: new THREE.Color(0xa19982) },
        uBright: { value: new THREE.Color(PALETTE.bone) },
        uHot: { value: new THREE.Color(PALETTE.vermilion) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  terrainPoints.frustumCulled = false;
  terrainPoints.renderOrder = 1;
  mapGroup.add(terrainPoints);

  /* Faint country outline */
  const borderGeo = new THREE.BufferGeometry().setFromPoints(
    INDIA.map(([lon, lat]) => mapPoint(lon, lat, 0.012))
  );
  const borderLine = new THREE.LineLoop(
    borderGeo,
    new THREE.LineBasicMaterial({
      color: 0x9a917d,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
  );
  borderLine.renderOrder = 0;
  mapGroup.add(borderLine);

  /* ── Stops + route arcs ── */
  const routeOrder = [2, 3, 0, 5, 4, 1]; // Kochi → Muzhappilangad → Coorg → Bengaluru → Agra → Manali
  const routeSamples = [];
  for (let leg = 0; leg < routeOrder.length - 1; leg++) {
    const a = stopPoints[routeOrder[leg]].clone();
    const b = stopPoints[routeOrder[leg + 1]].clone();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.z += 0.26 + a.distanceTo(b) * 0.38;
    const curve = new THREE.QuadraticBezierCurve3(
      a.clone().add(new THREE.Vector3(0, 0, 0.03)),
      mid,
      b.clone().add(new THREE.Vector3(0, 0, 0.03))
    );
    const pts = curve.getPoints(26);
    if (leg === 0) routeSamples.push(...pts);
    else routeSamples.push(...pts.slice(1));
  }
  const routeLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(routeSamples),
    new THREE.LineBasicMaterial({
      color: 0xff6a3d,
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  routeLine.renderOrder = 2;
  mapGroup.add(routeLine);

  const routePulse = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(0xffd9c9),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  routePulse.scale.setScalar(0.34);
  routePulse.renderOrder = 5;
  mapGroup.add(routePulse);

  const nodeGeo = new THREE.SphereGeometry(1, 14, 14);
  const markers = stopPoints.map((point, index) => {
    const group = new THREE.Group();
    group.position.copy(point);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: boneColor.clone(),
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    glow.scale.setScalar(0.7);
    glow.renderOrder = 6;
    group.add(glow);

    const core = new THREE.Mesh(
      nodeGeo,
      new THREE.MeshBasicMaterial({
        color: boneColor.clone(),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        depthTest: false,
      })
    );
    core.scale.setScalar(0.065);
    core.renderOrder = 7;
    group.add(core);

    mapGroup.add(group);
    return {
      index,
      group,
      glow,
      core,
      mix: 0,
      target: 0,
    };
  });

  /* ── DOM pins projected from markers ── */
  const pinEls = Array.from(stage.querySelectorAll('.atlas-pin'));
  let stageW = 0;
  let stageH = 0;
  let sizeKnown = false;

  function updatePins() {
    if (!sizeKnown || !pinEls.length) return;
    mapGroup.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    const offsetScale = clamp(stageH / 470, 0.62, 1.05);
    for (const pin of pinEls) {
      const idx = Number(pin.dataset.atlasPin);
      const marker = markers[idx];
      const stop = STOPS[idx];
      if (!marker || !stop) continue;
      marker.group.getWorldPosition(tmpVec);
      tmpVec.project(camera);
      const x = (tmpVec.x * 0.5 + 0.5) * stageW + stop.dx * offsetScale;
      const y = (-tmpVec.y * 0.5 + 0.5) * stageH + stop.dy * offsetScale;
      pin.style.setProperty('--tx', `${clamp(x, 20, Math.max(20, stageW - 20)).toFixed(1)}px`);
      pin.style.setProperty('--ty', `${clamp(y, 20, Math.max(20, stageH - 20)).toFixed(1)}px`);
    }
  }

  /* ── Tilt / drag state ── */
  let yaw = -0.03;
  let pitch = -0.055;
  let yawTarget = -0.03;
  let pitchTarget = -0.055;
  let dragging = false;
  let activePointer = null;
  let lastX = 0;
  let lastY = 0;
  let elapsed = 0;

  function applyTilt(time) {
    mapGroup.rotation.y = yaw;
    mapGroup.rotation.x = pitch;
    mapGroup.position.y = Math.sin(time * 0.35) * 0.035;
  }

  function styleMarker(marker, mix, time) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.1 + marker.index * 1.15);
    tmpColor.copy(boneColor).lerp(hotLit, mix);
    marker.glow.material.color.copy(tmpColor);
    marker.glow.material.opacity = 0.4 + mix * 0.5 + pulse * 0.06;
    marker.glow.scale.setScalar(0.58 + mix * 0.72 + pulse * 0.07 * mix);
    marker.core.material.color.copy(tmpColor);
    marker.core.scale.setScalar(0.06 + mix * 0.04 + pulse * 0.008 * mix);
  }

  function stylePulse(time) {
    const idx = Math.floor(((time * 0.055) % 1) * (routeSamples.length - 1));
    const p = routeSamples[Math.max(0, Math.min(routeSamples.length - 1, idx))];
    if (p) routePulse.position.copy(p);
    routePulse.material.opacity = 0.55 + 0.4 * Math.sin(time * 4.2);
  }

  function renderFrame() {
    if (!sizeKnown) return;
    renderer.render(scene, camera);
  }

  function snapAndRender() {
    for (const marker of markers) {
      marker.mix = marker.target;
      styleMarker(marker, marker.mix, elapsed);
    }
    applyTilt(elapsed);
    stylePulse(elapsed);
    updatePins();
    renderFrame();
  }

  function resize(w, h) {
    stageW = w;
    stageH = h;
    sizeKnown = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 1.75));
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    camera.position.z = 8.8 * Math.max(1, 1.04 / aspect);
    camera.updateProjectionMatrix();
    if (reduceMotion) snapAndRender();
    else updatePins();
  }

  /* ── Drag to tilt ── */
  function onPointerDown(event) {
    if (reduceMotion || (event.pointerType === 'mouse' && event.button !== 0)) return;
    dragging = true;
    activePointer = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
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
    yawTarget = clamp(yawTarget + dx * 0.0046, -0.46, 0.46);
    pitchTarget = clamp(pitchTarget + dy * 0.0034, -0.3, 0.3);
  }

  function endDrag(event) {
    if (event.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
  }

  if (!reduceMotion) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  const task = ticker.add((dt) => {
    elapsed += dt;
    const swayY = Math.sin(elapsed * 0.16) * 0.03;
    const swayX = Math.cos(elapsed * 0.13) * 0.016;
    yaw = damp(yaw, yawTarget + swayY, 4, dt);
    pitch = damp(pitch, pitchTarget + swayX, 4, dt);
    applyTilt(elapsed);

    for (const marker of markers) {
      marker.mix = damp(marker.mix, marker.target, 5.4, dt);
      styleMarker(marker, marker.mix, elapsed);
    }
    stylePulse(elapsed);
    updatePins();
    renderFrame();
  });

  observeVisibility(stage, (visible) => {
    task.setActive(visible && !reduceMotion);
    if (visible && reduceMotion) snapAndRender();
  });

  guardContext(canvas, { onLost: () => task.setActive(false) });

  observeSize(stage, resize);

  if (reduceMotion) {
    task.setActive(false);
    elapsed = 6.6;
    snapAndRender();
  }

  return {
    setActive(index) {
      const next = Number.isFinite(Number(index)) && Number(index) >= 0 ? Number(index) : -1;
      const active = clamp(next, -1, markers.length - 1);
      for (const marker of markers) marker.target = marker.index === active ? 1 : 0;
      for (const pin of pinEls) {
        pin.classList.toggle('is-active', Number(pin.dataset.atlasPin) === active);
      }
      if (reduceMotion) {
        elapsed = 6.6;
        snapAndRender();
      }
    },
    dispose() {
      task.remove();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endDrag);
      canvas.removeEventListener('pointercancel', endDrag);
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
      renderer.dispose();
    },
  };
}
