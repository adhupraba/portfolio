import * as THREE from 'three';
import { PALETTE, makeGlowTexture } from '../../core/gl.js';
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

const SHELL_DEFS = [
  { count: 11, radius: 1.78, jitter: 0.3, tilt: [0.42, 0.2, 0.0], speed: 0.3, hotEvery: 4 },
  { count: 9, radius: 2.46, jitter: 0.34, tilt: [-0.55, 0.62, 0.3], speed: -0.21, hotEvery: 3 },
  { count: 12, radius: 3.08, jitter: 0.36, tilt: [0.82, -0.36, 0.5], speed: 0.13, hotEvery: 5 },
];

const MAX_SEGMENTS = 460;
const LINK_DISTANCE = 1.72;

/**
 * Network (Go Discord) — orbiting instanced nodes linked by live,
 * distance-based additive connections around an ember spark.
 */
export function initNetwork(canvas, { ticker, reduceMotion }) {
  const noop = { dispose() {} };
  if (!canvas) return noop;

  const rand = mulberry32(9203);
  const glowTexture = makeGlowTexture(128);
  const world = new THREE.Group();

  let ready = false;
  let sparkGlow = null;
  let sparkCore = null;
  let sparkInner = null;
  let dust = null;
  let dustMaterial = null;
  let lineMesh = null;
  let lineMatRef = null;
  let linePositions = null;
  let lineColors = null;
  let signal = 0;
  let packetTravel = 1;
  const packetSprites = [];
  const hotNodeIndices = [];
  const nodes = [];
  const shells = [];
  const packetStart = new THREE.Vector3();

  const stage = createArtifactStage(canvas, {
    ticker,
    reduceMotion,
    autoSpeed: 0.14,
    fov: 36,
    initialRotation: { x: 0.18, y: 0.2 },
    onResize(w, h, camera) {
      camera.position.z = 10.4 * Math.max(1, 1.18 / (w / h));
    },
    onUpdate(dt, state) {
      if (!ready) return;
      const t = state.time;
      signal *= Math.exp(-2.2 * dt);

      world.rotation.y = state.rotation.y;
      world.rotation.x = (state.rotation.x - 0.18) * 0.6;
      world.position.x = state.pointer.x * 0.2;
      world.position.y = state.pointer.y * 0.14;

      for (const shell of shells) {
        shell.spin.rotation.z += dt * shell.speed * (1 + signal * 2.4);
      }

      // Pulse node scale (hot nodes breathe, cold nodes stay steady).
      for (const node of nodes) {
        const pulse = node.hot ? 1 + 0.26 * Math.sin(t * 2.4 + node.phase) : 1;
        node.dummy.position.copy(node.base);
        node.dummy.scale.setScalar(node.radiusScale * pulse * (1 + signal * (node.hot ? 0.3 : 0.1)));
        node.dummy.updateMatrix();
        node.mesh.setMatrixAt(node.slot, node.dummy.matrix);
      }
      for (const shell of shells) shell.mesh.instanceMatrix.needsUpdate = true;

      // Recompute world-space node positions, then link near neighbours.
      world.updateMatrixWorld(true);
      const worldPositions = nodes.map((node) => node.spin.localToWorld(node.work.copy(node.base)));

      let segment = 0;
      for (const pair of pairs) {
        const a = worldPositions[pair[0]];
        const b = worldPositions[pair[1]];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dz = a.z - b.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > LINK_DISTANCE * LINK_DISTANCE) continue;
        if (segment >= MAX_SEGMENTS) break;

        const dist = Math.sqrt(distSq);
        const fade = Math.pow(1 - dist / LINK_DISTANCE, 1.35);
        const base = segment * 6;
        linePositions[base] = a.x;
        linePositions[base + 1] = a.y;
        linePositions[base + 2] = a.z;
        linePositions[base + 3] = b.x;
        linePositions[base + 4] = b.y;
        linePositions[base + 5] = b.z;

        const hotLink = nodes[pair[0]].hot || nodes[pair[1]].hot;
        const c = hotLink ? hotColor : boneColor;
        const level = fade * (hotLink ? 1.05 : 0.62);
        for (let k = 0; k < 2; k++) {
          lineColors[base + k * 3] = c.r * level;
          lineColors[base + k * 3 + 1] = c.g * level;
          lineColors[base + k * 3 + 2] = c.b * level;
        }
        segment++;
      }

      lineMesh.geometry.setDrawRange(0, segment * 2);
      lineMesh.geometry.attributes.position.needsUpdate = true;
      lineMesh.geometry.attributes.color.needsUpdate = true;
      if (lineMatRef) lineMatRef.opacity = 0.82 + signal * 0.18;

      // Outbound signal packets triggered by project-link hover.
      if (packetTravel < 1) packetTravel = Math.min(1, packetTravel + dt * 1.75);
      const packetsActive = signal > 0.02 && packetTravel < 1 && hotNodeIndices.length > 0;
      for (let i = 0; i < packetSprites.length; i++) {
        const sprite = packetSprites[i];
        if (!packetsActive) {
          if (sprite.visible) sprite.visible = false;
          continue;
        }
        const target = worldPositions[hotNodeIndices[(i * 3 + 1) % hotNodeIndices.length]];
        const eased = 1 - Math.pow(1 - packetTravel, 3);
        packetStart.copy(world.position);
        sprite.visible = true;
        sprite.position.copy(packetStart).lerp(target, eased);
        const fade = Math.min(1, packetTravel * 4, (1 - packetTravel) * 4);
        sprite.material.opacity = Math.max(0, fade) * signal * 0.95;
        sprite.scale.setScalar(0.34 + Math.sin(packetTravel * Math.PI) * 0.18);
      }

      // Spark + ambience
      const sparkPulse = 0.5 + 0.5 * Math.sin(t * 1.8);
      sparkGlow.scale.setScalar(2.25 + sparkPulse * 0.4 + signal * 1.05);
      sparkGlow.material.opacity = 0.6 + sparkPulse * 0.2 + signal * 0.22;
      sparkInner.scale.setScalar(0.62 + sparkPulse * 0.14 + signal * 0.3);
      sparkCore.rotation.y = t * 0.5 + signal * 2.4;
      sparkCore.rotation.x = t * 0.3 + signal * 1.6;
      if (dust) {
        dust.rotation.y = -t * 0.04;
        dustMaterial.opacity = 0.34 + 0.1 * Math.sin(t * 1.2);
      }
    },
  });

  if (!stage) {
    glowTexture.dispose();
    return noop;
  }

  const { scene, camera } = stage;
  camera.position.set(0, 0.05, 10.4);
  camera.lookAt(0, 0, 0);
  scene.add(world);

  const boneColor = new THREE.Color(PALETTE.bone);
  const hotColor = new THREE.Color(PALETTE.vermilion);
  const dimBone = boneColor.clone().multiplyScalar(0.78);
  const hotNode = new THREE.Color(0xff5a2c);

  /* ── Central spark ── */
  sparkGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: hotColor,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  sparkGlow.scale.setScalar(2.4);
  sparkGlow.renderOrder = 9;
  world.add(sparkGlow);

  sparkInner = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: new THREE.Color(0xffd9c6),
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  sparkInner.scale.setScalar(0.7);
  sparkInner.renderOrder = 10;
  world.add(sparkInner);

  sparkCore = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.15, 2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc9b0) })
  );
  sparkCore.renderOrder = 10;
  world.add(sparkCore);

  /* ── Orbiting shells of nodes ── */
  const nodeGeo = new THREE.IcosahedronGeometry(0.082, 1);
  const haloSize = 0.52;
  const ringGeoCache = new Map();

  SHELL_DEFS.forEach((def, shellIndex) => {
    const tilt = new THREE.Group();
    tilt.rotation.set(def.tilt[0], def.tilt[1], def.tilt[2]);
    world.add(tilt);
    const spin = new THREE.Group();
    tilt.add(spin);

    const mesh = new THREE.InstancedMesh(
      nodeGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      def.count
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    spin.add(mesh);

    const haloPositions = new Float32Array(def.count * 3);
    const haloColors = new Float32Array(def.count * 3);
    const shellNodes = [];

    for (let i = 0; i < def.count; i++) {
      const angle = (i / def.count) * Math.PI * 2 + (rand() - 0.5) * 0.24 + shellIndex * 0.37;
      const r = def.radius + (rand() - 0.5) * 0.24;
      const base = new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, (rand() - 0.5) * def.jitter * 2);
      const hot = i % def.hotEvery === (shellIndex % def.hotEvery);
      const color = hot ? hotNode : dimBone;

      haloPositions[i * 3] = base.x;
      haloPositions[i * 3 + 1] = base.y;
      haloPositions[i * 3 + 2] = base.z;
      const haloColor = hot ? hotColor : boneColor;
      const haloLevel = hot ? 0.9 : 0.42;
      haloColors[i * 3] = haloColor.r * haloLevel;
      haloColors[i * 3 + 1] = haloColor.g * haloLevel;
      haloColors[i * 3 + 2] = haloColor.b * haloLevel;

      mesh.setColorAt(i, color);
      shellNodes.push({
        base,
        hot,
        phase: rand() * Math.PI * 2,
        radiusScale: hot ? 1.25 : 0.92,
        mesh,
        slot: i,
        spin,
        dummy: new THREE.Object3D(),
        work: new THREE.Vector3(),
      });
    }
    mesh.instanceColor.needsUpdate = true;

    const haloGeo = new THREE.BufferGeometry();
    haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPositions, 3));
    haloGeo.setAttribute('color', new THREE.BufferAttribute(haloColors, 3));
    const halos = new THREE.Points(
      haloGeo,
      new THREE.PointsMaterial({
        map: glowTexture,
        size: haloSize,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halos.frustumCulled = false;
    halos.renderOrder = 4;
    spin.add(halos);

    // Faint orbit ring
    if (!ringGeoCache.has(def.radius)) {
      const pts = [];
      const R = def.radius;
      for (let k = 0; k <= 128; k++) {
        const a = (k / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0));
      }
      ringGeoCache.set(def.radius, new THREE.BufferGeometry().setFromPoints(pts));
    }
    const ring = new THREE.LineLoop(
      ringGeoCache.get(def.radius),
      new THREE.LineBasicMaterial({
        color: boneColor,
        transparent: true,
        opacity: 0.11,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ring.renderOrder = 1;
    spin.add(ring);

    shells.push({ spin, mesh, speed: def.speed });
    nodes.push(...shellNodes);
  });

  nodes.forEach((node, index) => {
    if (node.hot) hotNodeIndices.push(index);
  });

  /* ── Node pairs (all combinations; distance filters live) ── */
  const pairs = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) pairs.push([i, j]);
  }

  linePositions = new Float32Array(MAX_SEGMENTS * 6);
  lineColors = new Float32Array(MAX_SEGMENTS * 6);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3).setUsage(THREE.DynamicDrawUsage));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(lineColors, 3).setUsage(THREE.DynamicDrawUsage));
  lineGeo.setDrawRange(0, 0);
  const lineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  lineMatRef = lineMat;
  lineMesh = new THREE.LineSegments(lineGeo, lineMat);
  lineMesh.frustumCulled = false;
  lineMesh.renderOrder = 3;
  scene.add(lineMesh);

  /* ── Signal packets (fired on project link hover) ── */
  for (let i = 0; i < 3; i++) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: new THREE.Color(0xffd6c3),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    sprite.scale.setScalar(0.4);
    sprite.renderOrder = 8;
    sprite.visible = false;
    scene.add(sprite);
    packetSprites.push(sprite);
  }

  /* ── Dust ── */
  const dustCount = 80;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustColors = new Float32Array(dustCount * 3);
  const tmp = new THREE.Color();
  for (let i = 0; i < dustCount; i++) {
    const radius = 3.4 + rand() * 2.6;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    dustPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    dustPositions[i * 3 + 1] = radius * Math.cos(phi) * 0.85;
    dustPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    tmp.copy(rand() < 0.2 ? hotColor : boneColor).multiplyScalar(0.45 + rand() * 0.5);
    dustColors[i * 3] = tmp.r;
    dustColors[i * 3 + 1] = tmp.g;
    dustColors[i * 3 + 2] = tmp.b;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustGeo.setAttribute('color', new THREE.BufferAttribute(dustColors, 3));
  dustMaterial = new THREE.PointsMaterial({
    map: glowTexture,
    size: 0.16,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  dust = new THREE.Points(dustGeo, dustMaterial);
  dust.frustumCulled = false;
  dust.renderOrder = 6;
  world.add(dust);

  ready = true;

  return {
    react() {
      if (reduceMotion) return;
      signal = 1;
      packetTravel = 0;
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
