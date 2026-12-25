import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Overview, PersonLite, WorldData } from '../src/core/contracts.js';
import {
  CAMERA_TURN_RATE,
  clampOrbitTarget,
  horizontalMove,
  isResetViewKey,
  navigationInput,
  panSpeedForDistance
} from './cameraNavigation.js';
import { describeTerrainAt, terrainAltitudeLabel, terrainSnowLineLabel } from './terrainHover.js';
import { describeViewpointCell } from './viewpoint.js';

interface WorldViewProps {
  world: WorldData | null;
  overview: Overview | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

interface Runtime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  raf: number;
  peopleMesh: THREE.InstancedMesh | null;
  marker: THREE.Group | null;
  water: THREE.Mesh | null;
  waterBaseY: number;
}

const TERRAIN_COLORS = ['#1f4953', '#668a50', '#365e46', '#798148', '#888578', '#e8eff2'];
const SETTLEMENT_COLORS = [
  '#f2cc8c',
  '#84cdb7',
  '#9bb9e6',
  '#d8a8d1',
  '#eda48d',
  '#b1cf7e',
  '#f0bf90',
  '#82c1d6',
  '#c6b1e8',
  '#e4da9a'
];
const UNSETTLED_COLOR = '#f0dcb8';
const CENTER_SCREEN = new THREE.Vector2(0, 0);
const NAVIGATION_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyQ',
  'KeyE'
]);

function hash2(x: number, z: number, seed: number): number {
  let h = (x * 374761393 + z * 668265263 + (seed >>> 0) * 2654435761) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (material) material.dispose();
    }
  });
}

/** A blocky river valley rendered with Three.js, topped with one tiny voxel person per living human. */
export function WorldView({ world, overview, selectedId, onSelect }: WorldViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const peopleRef = useRef<PersonLite[]>([]);
  const onSelectRef = useRef(onSelect);
  const selectedRef = useRef(selectedId);
  const worldRef = useRef<WorldData | null>(null);
  const [centerTile, setCenterTile] = useState<number>(-1);

  peopleRef.current = overview?.people ?? [];
  onSelectRef.current = onSelect;
  selectedRef.current = selectedId;
  worldRef.current = world;

  // Scene, camera, controls, lights, animation loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog('#0b1a17', 390, 760);

    const camera = new THREE.PerspectiveCamera(40, 1, 1, 1800);
    camera.position.set(218, 268, 252);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 6, 0);
    controls.enablePan = true;
    controls.screenSpacePanning = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.rotateSpeed = 0.52;
    controls.zoomSpeed = 0.82;
    controls.panSpeed = 0.72;
    controls.minDistance = 18;
    controls.maxDistance = 720;
    controls.minPolarAngle = 0.1;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.update();
    controls.saveState();

    scene.add(new THREE.HemisphereLight(0xe2f3dc, 0x182c25, 1.55));
    const sun = new THREE.DirectionalLight(0xffe6b8, 2.7);
    sun.position.set(-160, 230, 115);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x8bc8ff, 0.52);
    rim.position.set(140, 90, -140);
    scene.add(rim);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.25, 1.9, 44),
      new THREE.MeshBasicMaterial({
        color: '#ffd27a',
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthTest: false
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.12;
    ring.renderOrder = 20;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 8, 6),
      new THREE.MeshBasicMaterial({
        color: '#ffe1a0',
        transparent: true,
        opacity: 0.56,
        depthTest: false
      })
    );
    beam.position.y = 4.4;
    beam.renderOrder = 19;
    const marker = new THREE.Group();
    marker.add(ring, beam);
    marker.visible = false;
    scene.add(marker);

    const runtime: Runtime = {
      renderer,
      scene,
      camera,
      controls,
      raf: 0,
      peopleMesh: null,
      marker,
      water: null,
      waterBaseY: 2.15
    };
    runtimeRef.current = runtime;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const hitPoint = new THREE.Vector3();
    let downAt: { x: number; y: number } | null = null;
    let hoverFrame = 0;
    const tooltip = tooltipRef.current;

    const pickPerson = (clientX: number, clientY: number): number => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const mesh = runtime.peopleMesh;
      if (!mesh || mesh.count === 0) return -1;
      const hits = raycaster.intersectObject(mesh, false);
      return hits.length > 0 && hits[0].instanceId !== undefined ? hits[0].instanceId : -1;
    };

    // Walks the current raycaster ray down the height field until it meets the
    // same voxel column surface the mouse hover uses. Center HUD and hover share it.
    const tileUnderRay = (): number => {
      const world = worldRef.current;
      if (!world) return -1;
      const ray = raycaster.ray;
      if (ray.direction.y >= -0.0001) return -1;
      const half = world.size / 2;
      const top = 40;
      let t = ray.origin.y > top ? (ray.origin.y - top) / -ray.direction.y : 0;
      const bottomT = ray.origin.y > 0 ? ray.origin.y / -ray.direction.y : 0;
      const limit = Math.min(1800, bottomT + 1);
      for (; t <= limit; t += 0.25) {
        hitPoint.copy(ray.origin).addScaledVector(ray.direction, t);
        const x = Math.floor(hitPoint.x + half);
        const z = Math.floor(hitPoint.z + half);
        if (x < 0 || z < 0 || x >= world.size || z >= world.size) continue;
        const index = z * world.size + x;
        if (hitPoint.y <= world.heights[index] + 0.04) return index;
      }
      return -1;
    };

    const pickTile = (clientX: number, clientY: number): number => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      return tileUnderRay();
    };

    // The HUD reads only this true camera-center ray hit, never camera.position.
    // OrbitControls moves the camera before render; sync its world matrix so the
    // ray uses this frame's pose instead of the previously rendered frame.
    const pickCenterTile = (): number => {
      camera.updateMatrixWorld();
      raycaster.setFromCamera(CENTER_SCREEN, camera);
      return tileUnderRay();
    };

    const onPointerDown = (event: PointerEvent) => {
      downAt = { x: event.clientX, y: event.clientY };
      if (tooltip) tooltip.style.opacity = '0';
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!downAt) return;
      const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y);
      downAt = null;
      if (moved > 6) return;
      const index = pickPerson(event.clientX, event.clientY);
      const person = index >= 0 ? peopleRef.current[index] : undefined;
      if (person) onSelectRef.current(person.id);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        if (!tooltip) return;
        const rect = container.getBoundingClientRect();
        const personIndex = pickPerson(event.clientX, event.clientY);
        const person = personIndex >= 0 ? peopleRef.current[personIndex] : undefined;
        let text = person
          ? `${person.name} · ${person.age}岁 · ${person.state === 'settled' ? '已定居' : '游徙中'}`
          : '';
        let pointerCursor = person ? 'pointer' : 'grab';
        if (!person) {
          const tile = pickTile(event.clientX, event.clientY);
          const world = worldRef.current;
          if (tile >= 0 && world) {
            text = describeTerrainAt(world, tile);
            pointerCursor = 'help';
          }
        }
        if (!text) {
          tooltip.style.opacity = '0';
          canvas.style.cursor = 'grab';
          return;
        }
        const left = Math.min(Math.max(12, event.clientX - rect.left + 16), Math.max(12, rect.width - 250));
        const top = Math.min(Math.max(12, event.clientY - rect.top - 40), Math.max(12, rect.height - 70));
        tooltip.textContent = text;
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
        tooltip.style.opacity = '1';
        canvas.style.cursor = pointerCursor;
      });
    };
    const onPointerLeave = () => {
      if (tooltip) tooltip.style.opacity = '0';
      canvas.style.cursor = 'grab';
      downAt = null;
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    const onPointerDownCapture = (event: PointerEvent) => {
      if (event.button !== 0) return;
      // Trackpads have no right button: Shift + left-drag is the pan gesture.
      controls.mouseButtons.LEFT = event.shiftKey ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    };

    const pressedKeys = new Set<string>();
    const isTypingTarget = (target: EventTarget | null): boolean => {
      const element =
        target instanceof HTMLElement
          ? target
          : document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
      return Boolean(
        element?.isContentEditable || element?.closest('input, textarea, select, [contenteditable="true"]')
      );
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (isResetViewKey(event.code)) {
        event.preventDefault();
        pressedKeys.clear();
        controls.reset();
        return;
      }
      if (!NAVIGATION_CODES.has(event.code)) return;
      event.preventDefault();
      pressedKeys.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      pressedKeys.delete(event.code);
    };
    const onWindowBlur = () => pressedKeys.clear();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerdown', onPointerDownCapture, true);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    canvas.style.cursor = 'grab';

    const viewDirection = new THREE.Vector3();
    let lastFrame = performance.now();
    const animate = (now: number) => {
      const t = performance.now() / 1000;
      const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
      lastFrame = now;
      const input = navigationInput(pressedKeys);
      if (input.turn !== 0) controls.rotateLeft(input.turn * CAMERA_TURN_RATE * dt);
      if (input.forward !== 0 || input.right !== 0) {
        camera.getWorldDirection(viewDirection);
        const move = horizontalMove({ x: viewDirection.x, z: viewDirection.z }, input.forward, input.right);
        const step = panSpeedForDistance(controls.getDistance()) * dt;
        const nextTarget = clampOrbitTarget(
          {
            x: controls.target.x + move.x * step,
            y: controls.target.y,
            z: controls.target.z + move.z * step
          },
          (worldRef.current?.size ?? 128) / 2
        );
        const dx = nextTarget.x - controls.target.x;
        const dz = nextTarget.z - controls.target.z;
        controls.target.x = nextTarget.x;
        controls.target.z = nextTarget.z;
        camera.position.x += dx;
        camera.position.z += dz;
      }
      controls.update();
      const nextCenterTile = pickCenterTile();
      setCenterTile((prev) => (prev === nextCenterTile ? prev : nextCenterTile));
      if (runtime.water) runtime.water.position.y = runtime.waterBaseY + Math.sin(t * 0.8) * 0.035;
      if (runtime.marker?.visible) {
        const pulse = 1 + Math.sin(t * 3.4) * 0.08;
        runtime.marker.scale.setScalar(pulse);
        const ringChild = runtime.marker.children[0] as THREE.Mesh;
        const beamChild = runtime.marker.children[1] as THREE.Mesh;
        (ringChild.material as THREE.MeshBasicMaterial).opacity = 0.72 + Math.sin(t * 3.4) * 0.2;
        (beamChild.material as THREE.MeshBasicMaterial).opacity = 0.34 + Math.sin(t * 3.4) * 0.15;
      }
      renderer.render(scene, camera);
      runtime.raf = requestAnimationFrame(animate);
    };
    runtime.raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(runtime.raf);
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerdown', onPointerDownCapture, true);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      controls.dispose();
      disposeObject(scene);
      renderer.dispose();
      runtimeRef.current = null;
    };
  }, []);

  // Terrain, water surface and little block trees. Rebuilt only for a new world.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !world) return;
    const { size, heights, biomes, waterLevel, seed } = world;
    const half = size / 2;
    const group = new THREE.Group();
    group.name = 'terrain';

    const box = new THREE.BoxGeometry(1, 1, 1);
    const terrainMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const terrain = new THREE.InstancedMesh(box, terrainMaterial, size * size);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < size * size; i += 1) {
      const x = i % size;
      const z = Math.floor(i / size);
      const h = heights[i];
      dummy.position.set(x - half + 0.5, h / 2, z - half + 0.5);
      dummy.scale.set(1, Math.max(0.12, h), 1);
      dummy.updateMatrix();
      terrain.setMatrixAt(i, dummy.matrix);
      const biomeIndex = Math.max(0, Math.min(TERRAIN_COLORS.length - 1, biomes[i]));
      color.set(TERRAIN_COLORS[biomeIndex]);
      const noise = ((hash2(x, z, seed) % 9) - 4) * 0.0055;
      color.offsetHSL(0, 0, noise);
      terrain.setColorAt(i, color);
    }
    terrain.instanceMatrix.needsUpdate = true;
    if (terrain.instanceColor) terrain.instanceColor.needsUpdate = true;
    terrain.computeBoundingSphere();
    terrain.frustumCulled = false;
    group.add(terrain);

    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({
        color: '#2e7699',
        transparent: true,
        opacity: 0.72,
        roughness: 0.18,
        metalness: 0.08,
        depthWrite: false
      })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, waterLevel - 0.82, 0);
    water.renderOrder = 2;
    group.add(water);
    runtime.water = water;
    runtime.waterBaseY = waterLevel - 0.82;

    // Sparse voxel groves make forest and shrubland legible from above.
    const trees: Array<{ x: number; z: number; y: number; s: number; v: number }> = [];
    for (let z = 2; z < size - 2; z += 3) {
      for (let x = 2; x < size - 2; x += 3) {
        const index = z * size + x;
        const biome = biomes[index];
        if (biome !== 2 && biome !== 3 && biome !== 1) continue;
        const h = hash2(x, z, seed ^ 0x5f3759df);
        const chance = biome === 2 ? 0.7 : biome === 3 ? 0.19 : 0.045;
        if ((h % 1000) / 1000 > chance) continue;
        trees.push({
          x: x - half + 0.5,
          z: z - half + 0.5,
          y: heights[index],
          s: 0.72 + ((h >>> 7) % 100) / 250,
          v: (h >>> 11) % 4
        });
      }
    }
    if (trees.length > 0) {
      const trunkMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.2, 0.66, 0.2),
        new THREE.MeshLambertMaterial({ color: '#5e4733' }),
        trees.length
      );
      const crownMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.66, 0.92, 0.66),
        new THREE.MeshLambertMaterial({ color: 0xffffff }),
        trees.length
      );
      const crownTones = ['#2c5a42', '#3c6e4e', '#4e7950', '#34705c'];
      const tcolor = new THREE.Color();
      trees.forEach((tree, i) => {
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(tree.s, tree.s, tree.s);
        dummy.position.set(tree.x, tree.y + 0.3 * tree.s, tree.z);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(i, dummy.matrix);
        dummy.position.set(tree.x, tree.y + 0.9 * tree.s, tree.z);
        dummy.updateMatrix();
        crownMesh.setMatrixAt(i, dummy.matrix);
        crownMesh.setColorAt(i, tcolor.set(crownTones[tree.v]));
      });
      trunkMesh.instanceMatrix.needsUpdate = true;
      crownMesh.instanceMatrix.needsUpdate = true;
      if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
      trunkMesh.frustumCulled = false;
      crownMesh.frustumCulled = false;
      group.add(trunkMesh, crownMesh);
    }

    runtime.scene.add(group);
    return () => {
      disposeObject(group);
      runtime.scene.remove(group);
      if (runtime.water === water) {
        runtime.water = null;
        runtime.waterBaseY = 2.15;
      }
    };
  }, [world]);

  // One instance per living person. Matrix/colour buffers are updated in place each tick.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !world || !overview) return;
    const { size } = world;
    const half = size / 2;
    const people = overview.people;
    let mesh = runtime.peopleMesh;
    if (!mesh || mesh.instanceMatrix.count < people.length) {
      if (mesh) {
        runtime.scene.remove(mesh);
        disposeObject(mesh);
      }
      mesh = new THREE.InstancedMesh(
        // One block is a 4 m layer. A grown person is ~1.8 m tall, not a person-sized column.
        new THREE.BoxGeometry(0.22, 0.46, 0.22),
        new THREE.MeshLambertMaterial({ color: 0xffffff }),
        Math.max(people.length, 5000)
      );
      mesh.frustumCulled = false;
      runtime.scene.add(mesh);
      runtime.peopleMesh = mesh;
    }
    mesh.count = people.length;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < people.length; i += 1) {
      const person = people[i];
      dummy.position.set(person.x - half, person.y + 0.23, person.z - half);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      let tone = UNSETTLED_COLOR;
      if (person.settlementId) {
        const numeric = Number.parseInt(person.settlementId.replace(/\D/g, ''), 10) || 0;
        tone = SETTLEMENT_COLORS[numeric % SETTLEMENT_COLORS.length];
      }
      mesh.setColorAt(i, color.set(tone));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [overview, world]);

  // Gold ring + beam marking the person whose dossier is open.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !overview || !world) return;
    const marker = runtime.marker;
    if (!marker) return;
    const person = selectedId ? overview.people.find((item) => item.id === selectedId) : undefined;
    if (!person) {
      marker.visible = false;
      return;
    }
    marker.position.set(person.x - world.size / 2, person.y + 0.08, person.z - world.size / 2);
    marker.visible = true;
  }, [overview, world, selectedId]);

  return (
    <div className="world-stage" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className="world-canvas"
        aria-label="可旋转、平移、缩放、点击人物、悬停地块查看海拔与气候的方块河谷三维地图"
      />
      <div className="world-crosshair" aria-hidden="true" />
      <div ref={tooltipRef} className="world-tooltip" role="status" aria-live="off" />
      <div className="viewpoint-hud" id="viewpoint-hud" aria-live="polite">
        <div className="viewpoint-hud-title">视角落点 · 生境读数</div>
        <div className="viewpoint-hud-line">{world ? describeViewpointCell(world, centerTile) : '等待世界'}</div>
      </div>
      <div className="world-coordinates">
        <span className="world-coordinates-key">地块</span>
        <span>{world ? `${world.size} × ${world.size}` : '—'}</span>
        <span className="world-coordinates-sep">/</span>
        <span>{terrainAltitudeLabel(world)}</span>
        {terrainSnowLineLabel(world) ? (
          <>
            <span className="world-coordinates-sep">/</span>
            <span>{terrainSnowLineLabel(world)}</span>
          </>
        ) : null}
      </div>
      <div className="world-legend">
        <div className="legend-row">
          <span className="legend-swatch legend-swatch-unsettled" />
          尚未定居
        </div>
        <div className="legend-row">
          <span className="legend-swatch legend-swatch-settled" />
          已定居 · 色相随聚落
        </div>
        <div className="legend-row">
          <span className="legend-swatch legend-swatch-selected" />
          正在查看的人
        </div>
        <div className="legend-row">
          <span className="legend-swatch legend-swatch-snow" />
          雪峰 · 年均温 ≤ 0℃
        </div>
      </div>
      <div className="world-hint">
        <span>拖动旋转</span>
        <span className="hint-dot">·</span>
        <span>滚轮缩放</span>
        <span className="hint-dot">·</span>
        <span>右键 / Shift+拖动 平移</span>
        <span className="hint-dot">·</span>
        <span>WASD / 方向键 移动</span>
        <span className="hint-dot">·</span>
        <span>Q/E 转视角</span>
        <span className="hint-dot">·</span>
        <span>R 回正</span>
        <span className="hint-dot">·</span>
        <span>点击小人打开档案</span>
      </div>
    </div>
  );
}
