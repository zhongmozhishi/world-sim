import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { HabitationView, Overview, PersonLite, WorldData } from '../src/core/contracts.js';
import {
  sampleWeather,
  seasonAt,
  type WeatherOverview,
  type WeatherSample,
  type WeatherState
} from '../src/core/weather.js';
import {
  CAMERA_TURN_RATE,
  clampOrbitTarget,
  horizontalMove,
  isResetViewKey,
  navigationInput,
  panSpeedForDistance
} from './cameraNavigation.js';
import {
  contourSegments,
  densityColor,
  MAP_MODE_LABELS,
  populationDensity,
  weatherCellColor,
  type ContourSegment,
  type DensityGrid,
  type MapMode
} from './mapLayers.js';
import {
  describeFieldTooltip,
  describeHouseTooltip,
  FARMLAND_FIELD_COLORS,
  FARMLAND_FIELD_LEGEND,
  fieldScenePosition,
  fieldStatusColor,
  HABITATION_WALL_COLOR,
  houseRoofColor,
  houseScenePosition
} from './habitationLayer.js';
import { describeTerrainAt, terrainAltitudeLabel, terrainSnowLineLabel } from './terrainHover.js';
import { describeViewpointCell, firstSurfaceCellUnderRay, WATER_SURFACE_OFFSET } from './viewpoint.js';

/** A one-shot (nonce-keyed) request to put the camera over a world entity. */
export interface MapFocusRequest {
  nonce: number;
  x: number;
  z: number;
  kind?: 'person' | 'settlement' | 'household' | 'field';
  fieldId?: string;
  mapMode?: 'terrain' | 'farmland';
}

interface WorldViewProps {
  world: WorldData | null;
  overview: Overview | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Full gridded weather field from GET /api/weather; null until loaded or on old servers. */
  weather?: WeatherState | null;
  /** Lightweight current-tick summary from Overview.weather (GET /api/state). */
  weatherSummary?: WeatherOverview | null;
  /** Read-only projection of houses, residents and cultivated fields at the view's tick. */
  habitation?: HabitationView | null;
  selectedHouseId?: string | null;
  onSelectHouse?: (id: string | null) => void;
  focusRequest?: MapFocusRequest | null;
}

interface Runtime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  raf: number;
  peopleMesh: THREE.InstancedMesh | null;
  marker: THREE.Group | null;
  focusMarker: THREE.Mesh | null;
  water: THREE.Mesh | null;
  waterBaseY: number;
  habitation: HabitationLayer | null;
}

/**
 * The habitation projection's GPU objects. One of these lives for as long as
 * its world does: projection updates rewrite instance buffers in place instead
 * of replacing meshes, so settled houses never blink while the world runs.
 */
interface HabitationLayer {
  world: WorldData;
  group: THREE.Group;
  fields: THREE.InstancedMesh | null;
  walls: THREE.InstancedMesh | null;
  roofs: THREE.InstancedMesh | null;
  ring: THREE.Mesh | null;
  fieldCapacity: number;
  houseCapacity: number;
}

/** Snapshot of where the local precipitation particles should sit this frame. */
interface WeatherFxConfig {
  active: boolean;
  kind: 'rain' | 'snow';
  count: number;
  /** Fall speed in world units per second (scales with real precipMmH). */
  speed: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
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

const MAP_MODES: readonly MapMode[] = ['terrain', 'contour', 'weather', 'population', 'farmland'];
/** Camera distance below world.size * this enters the local-weather view (auto terrain). */
const NEAR_VIEW_RATIO = 0.25;
const CONTOUR_STEP_METERS = 100;
/** Lift contour lines just above the block top they interpolate. */
const CONTOUR_SURFACE_OFFSET = 0.06;
/** Half-spacing of the three parallel copies used to thicken 500 m contours. */
const CONTOUR_MAJOR_WIDTH = 0.32;
/** Overlay planes float above the tallest terrain / tree crown. */
const OVERLAY_CLEARANCE = 2.4;
const WEATHER_FX_MAX = 1400;
const WEATHER_FX_RADIUS = 15;
/** Vertical travel of a particle: anchorY - 7 .. anchorY + 17 (world units). */
const WEATHER_FX_FLOOR = -7;
const WEATHER_FX_HEIGHT = 24;
/** Below this real precipitation rate no 3D particle is drawn. */
const WEATHER_PRECIP_MIN_MMH = 0.02;

const INACTIVE_WEATHER_FX: WeatherFxConfig = {
  active: false,
  kind: 'rain',
  count: 0,
  speed: 0,
  anchorX: 0,
  anchorY: 0,
  anchorZ: 0
};

function hash2(x: number, z: number, seed: number): number {
  let h = (x * 374761393 + z * 668265263 + (seed >>> 0) * 2654435761) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Release geometry, materials and any texture a material owns. Handles every
 * renderable the scene holds: InstancedMesh, LineSegments and Points overlays.
 */
function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    const renderable = child as THREE.Mesh;
    if (!renderable.geometry || !renderable.material) return;
    renderable.geometry.dispose();
    const materials = Array.isArray(renderable.material) ? renderable.material : [renderable.material];
    for (const material of materials) {
      if (!material) continue;
      const map = (material as THREE.MeshBasicMaterial).map;
      if (map) map.dispose();
      material.dispose();
    }
  });
}

function highestTerrainHeight(world: WorldData): number {
  let highest = world.waterLevel;
  for (let i = 0; i < world.heights.length; i += 1) {
    if (world.heights[i] > highest) highest = world.heights[i];
  }
  return highest;
}

function finiteOrNull(value: number | undefined | null): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A weather field is drawable only when its declared grid and both colour channels exist. */
function isWeatherGridReady(weather: WeatherState | null | undefined): weather is WeatherState {
  if (!weather) return false;
  const cols = Math.floor(weather.cols);
  const rows = Math.floor(weather.rows);
  if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols < 1 || rows < 1) return false;
  const cells = cols * rows;
  return (
    Array.isArray(weather.cloud) &&
    weather.cloud.length >= cells &&
    Array.isArray(weather.precipMmH) &&
    weather.precipMmH.length >= cells
  );
}

/**
 * Paint the real weather field (one texel block per coarse cell) as a transparent
 * canvas: cloud water in grey/white first, then rain/snow in blue/purple on top.
 * Colours and alpha come from mapLayers.weatherCellColor; nothing is invented.
 */
function createWeatherOverlayTexture(weather: WeatherState): THREE.CanvasTexture | null {
  const cols = Math.floor(weather.cols);
  const rows = Math.floor(weather.rows);
  const resolution = 512;
  const canvas = document.createElement('canvas');
  canvas.width = resolution;
  canvas.height = resolution;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.clearRect(0, 0, resolution, resolution);
  const cellWidth = resolution / cols;
  const cellHeight = resolution / rows;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const index = row * cols + col;
      const sample = {
        available: true,
        cloud: finiteOrNull(weather.cloud[index]),
        precipMmH: finiteOrNull(weather.precipMmH[index]) ?? 0,
        temperatureC: finiteOrNull(weather.temperatureC?.[index])
      };
      const x = col * cellWidth;
      const y = row * cellHeight;
      const cloudColor = weatherCellColor('cloud', sample);
      if (cloudColor !== 'transparent') {
        context.fillStyle = cloudColor;
        context.fillRect(x, y, cellWidth, cellHeight);
      }
      const precipColor = weatherCellColor('precip', sample);
      if (precipColor !== 'transparent') {
        context.fillStyle = precipColor;
        context.fillRect(x, y, cellWidth, cellHeight);
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Population preview: a dark base with one crisp block per true density cell
 * (populationDensity counts actual x/z positions). No dots, names or people.
 */
function createPopulationOverlayTexture(grid: DensityGrid): THREE.CanvasTexture | null {
  const resolution = 512;
  const canvas = document.createElement('canvas');
  canvas.width = resolution;
  canvas.height = resolution;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.clearRect(0, 0, resolution, resolution);
  context.fillStyle = 'rgba(3, 8, 9, 0.94)';
  context.fillRect(0, 0, resolution, resolution);
  const cellWidth = resolution / grid.cols;
  const cellHeight = resolution / grid.rows;
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      const count = grid.counts[row * grid.cols + col] ?? 0;
      const color = densityColor(count, grid.max);
      if (color === 'transparent') continue;
      context.fillStyle = color;
      context.fillRect(col * cellWidth, row * cellHeight, cellWidth, cellHeight);
    }
  }
  // A faint lattice makes the real counting cells legible without adding fake data.
  context.strokeStyle = 'rgba(229, 183, 117, 0.07)';
  context.lineWidth = 1;
  for (let col = 1; col < grid.cols; col += 1) {
    context.beginPath();
    context.moveTo(col * cellWidth, 0);
    context.lineTo(col * cellWidth, resolution);
    context.stroke();
  }
  for (let row = 1; row < grid.rows; row += 1) {
    context.beginPath();
    context.moveTo(0, row * cellHeight);
    context.lineTo(resolution, row * cellHeight);
    context.stroke();
  }
  context.strokeStyle = 'rgba(229, 183, 117, 0.28)';
  context.strokeRect(0.5, 0.5, resolution - 1, resolution - 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Small procedural sprite: a vertical streak for rain, a soft round flake for snow. */
function createParticleTexture(kind: 'rain' | 'snow'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  if (kind === 'rain') {
    canvas.width = 16;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    if (context) {
      const gradient = context.createLinearGradient(0, 0, 0, 64);
      gradient.addColorStop(0, 'rgba(255, 255, 255, 0)');
      gradient.addColorStop(0.3, 'rgba(232, 246, 255, 0.95)');
      gradient.addColorStop(0.8, 'rgba(190, 228, 255, 0.7)');
      gradient.addColorStop(1, 'rgba(190, 228, 255, 0)');
      context.fillStyle = gradient;
      context.fillRect(6, 1, 4, 62);
    }
  } else {
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext('2d');
    if (context) {
      const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16);
      gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
      gradient.addColorStop(0.45, 'rgba(255, 255, 255, 0.92)');
      gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, 32, 32);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Human-readable local weather line for the near-view HUD, from the true sample. */
function describeWeatherMoment(sample: WeatherSample): string {
  if (!sample.available) return '此刻 · 此格暂无天气读数';
  const temperature = sample.temperatureC === null ? '—' : `${sample.temperatureC.toFixed(1)}℃`;
  let phenomenon: string;
  if (sample.precipKind === 'snow') phenomenon = '降雪';
  else if (sample.precipKind === 'rain') {
    phenomenon = sample.precipMmH >= 6 ? '暴雨' : sample.precipMmH >= 2.5 ? '中雨' : '小雨';
  } else if (sample.cloud === null) phenomenon = '晴';
  else if (sample.cloud >= 3) phenomenon = '阴';
  else if (sample.cloud >= 1.2) phenomenon = '多云';
  else phenomenon = '晴';
  // 低于 0.05 mm/h 的毛毛雨不要四舍五入成自相矛盾的「0.0 mm/h」。
  const precipitation =
    sample.precipKind === 'none' ? '无降水' : sample.precipMmH < 0.05 ? '<0.1 mm/h' : `${sample.precipMmH.toFixed(1)} mm/h`;
  const cloud = sample.cloud === null ? '云水 —' : `云水 ${sample.cloud.toFixed(1)} g/kg`;
  return `此刻 ${temperature} · ${phenomenon} · ${precipitation} · ${cloud}`;
}

/**
 * Decide whether the local rain/snow particle field is active this frame and
 * how strong it should be. Purely derived from the real center-tile sample:
 * precipMmH must exceed 0.02 mm/h; snow requires temperatureC <= 0.
 */
function buildWeatherFxConfig(
  world: WorldData | null,
  weather: WeatherState | null | undefined,
  centerTile: number,
  nearView: boolean
): WeatherFxConfig {
  if (!nearView || !world || !weather || !isWeatherGridReady(weather) || centerTile < 0) return INACTIVE_WEATHER_FX;
  const size = world.size;
  if (centerTile >= size * size) return INACTIVE_WEATHER_FX;
  const sample = sampleWeather(world, weather, centerTile);
  if (!sample.available || sample.precipKind === 'none' || !(sample.precipMmH > WEATHER_PRECIP_MIN_MMH)) {
    return INACTIVE_WEATHER_FX;
  }
  const snow = sample.temperatureC !== null && sample.temperatureC <= 0;
  const root = Math.sqrt(Math.max(0, sample.precipMmH));
  const count = Math.max(
    120,
    Math.min(WEATHER_FX_MAX, Math.round(snow ? 160 + 280 * root : 180 + 360 * root))
  );
  const speed = snow ? 1.6 + 1.1 * root : 8 + 4.5 * root;
  const tileX = centerTile % size;
  const tileZ = Math.floor(centerTile / size);
  const groundY = world.heights[centerTile] ?? world.waterLevel;
  return {
    active: true,
    kind: snow ? 'snow' : 'rain',
    count,
    speed,
    anchorX: tileX - size / 2 + 0.5,
    anchorY: Math.max(groundY, world.waterLevel - WATER_SURFACE_OFFSET),
    anchorZ: tileZ - size / 2 + 0.5
  };
}

/** A blocky river valley rendered with Three.js, topped with one tiny voxel person per living human. */
export function WorldView({
  world,
  overview,
  selectedId,
  onSelect,
  weather = null,
  weatherSummary = null,
  habitation = null,
  selectedHouseId = null,
  onSelectHouse,
  focusRequest = null
}: WorldViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const peopleRef = useRef<PersonLite[]>([]);
  const onSelectRef = useRef(onSelect);
  const onSelectHouseRef = useRef(onSelectHouse);
  const selectedRef = useRef(selectedId);
  const habitationRef = useRef<HabitationView | null>(habitation);
  const habitationGroupRef = useRef<THREE.Group | null>(null);
  const worldRef = useRef<WorldData | null>(null);
  const terrainGroupRef = useRef<THREE.Group | null>(null);
  const contourCacheRef = useRef<{ world: WorldData; segments: ContourSegment[] } | null>(null);
  const weatherFxConfigRef = useRef<WeatherFxConfig>(INACTIVE_WEATHER_FX);
  const mapModeRef = useRef<MapMode>('terrain');
  const nearViewRef = useRef(false);
  const focusRequestRef = useRef<MapFocusRequest | null>(focusRequest);
  const appliedFocusNonceRef = useRef<number | null>(null);
  const suppressedFocusNonceRef = useRef<number | null>(null);
  const [centerTile, setCenterTile] = useState<number>(-1);
  const [mapMode, setMapMode] = useState<MapMode>('terrain');
  const [nearView, setNearView] = useState(false);

  peopleRef.current = overview?.people ?? [];
  onSelectRef.current = onSelect;
  onSelectHouseRef.current = onSelectHouse;
  selectedRef.current = selectedId;
  habitationRef.current = habitation;
  worldRef.current = world;
  mapModeRef.current = mapMode;
  focusRequestRef.current = focusRequest;

  const weatherReady = isWeatherGridReady(weather);
  // A fast step can land before its /api/weather response. Do not label a stale
  // grid as the observer's "now"; wait for the grid tick to catch up with state.
  const weatherFresh = weatherReady && weather !== null && overview !== null && weather.tick === overview.tick;
  const season = overview ? seasonAt(overview.tick) : null;

  // True center-tile sample for the HUD and local particles. Never changes selection.
  const weatherMoment = useMemo(
    () => (world && weatherFresh && weather && centerTile >= 0 ? sampleWeather(world, weather, centerTile) : null),
    [world, weatherFresh, weather, centerTile]
  );

  // Field-wide "now" values for the weather legend, computed only from the real grid.
  const weatherStats = useMemo(() => {
    if (!weather || !isWeatherGridReady(weather)) return null;
    const cols = Math.floor(weather.cols);
    const rows = Math.floor(weather.rows);
    const total = cols * rows;
    let temperatureSum = 0;
    let temperatureCount = 0;
    let cloudSum = 0;
    let cloudCount = 0;
    let wetCells = 0;
    for (let i = 0; i < total; i += 1) {
      const temperature = weather.temperatureC?.[i];
      if (typeof temperature === 'number' && Number.isFinite(temperature)) {
        temperatureSum += temperature;
        temperatureCount += 1;
      }
      const cloud = weather.cloud[i];
      if (typeof cloud === 'number' && Number.isFinite(cloud)) {
        cloudSum += cloud;
        cloudCount += 1;
      }
      if ((weather.precipMmH[i] ?? 0) > 0.005) wetCells += 1;
    }
    return {
      tick: weather.tick,
      meanTemperatureC: temperatureCount > 0 ? temperatureSum / temperatureCount : null,
      meanCloud: cloudCount > 0 ? cloudSum / cloudCount : null,
      wetFraction: total > 0 ? wetCells / total : 0
    };
  }, [weather]);

  // Prefer the Overview summary for the current tick (it is in /api/state); fall
  // back to the field itself when a fast tick has already superseded the grid.
  const weatherNow = useMemo(() => {
    if (weatherSummary && (!weatherStats || weatherSummary.tick === weatherStats.tick)) {
      return {
        tick: weatherSummary.tick,
        meanTemperatureC: weatherSummary.meanTemperatureC,
        meanCloud: weatherSummary.meanCloud,
        wetFraction: weatherSummary.wetFraction
      };
    }
    if (weatherStats && weatherStats.meanTemperatureC !== null && weatherStats.meanCloud !== null) {
      return { ...weatherStats, meanTemperatureC: weatherStats.meanTemperatureC, meanCloud: weatherStats.meanCloud };
    }
    return null;
  }, [weatherSummary, weatherStats]);

  // True per-cell resident counts for the population preview (also feeds its legend).
  const populationStats = useMemo(() => {
    if (!world || !overview || mapMode !== 'population') return null;
    return populationDensity(overview.people, world.size);
  }, [world, overview, mapMode]);

  weatherFxConfigRef.current = buildWeatherFxConfig(
    world,
    weather,
    centerTile,
    nearView && weatherFresh && mapMode === 'terrain'
  );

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
    marker.userData.selected = false;
    scene.add(marker);
    const focusGeometry = new THREE.RingGeometry(0.86, 1.12, 4);
    focusGeometry.rotateZ(Math.PI / 4);
    const focusMarker = new THREE.Mesh(
      focusGeometry,
      new THREE.MeshBasicMaterial({
        color: '#ffe08a',
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthTest: false,
        toneMapped: false
      })
    );
    focusMarker.name = 'map-focus-marker';
    focusMarker.rotation.x = -Math.PI / 2;
    focusMarker.renderOrder = 22;
    focusMarker.visible = false;
    scene.add(focusMarker);

    // Local weather: a fixed pool of THREE.Points whose count/speed/kind follow
    // the true center-tile sample (see weatherFxConfigRef). Hidden unless active.
    const rainParticleTexture = createParticleTexture('rain');
    const snowParticleTexture = createParticleTexture('snow');
    const fxPositions = new Float32Array(WEATHER_FX_MAX * 3);
    const fxPositionAttribute = new THREE.BufferAttribute(fxPositions, 3);
    fxPositionAttribute.setUsage(THREE.DynamicDrawUsage);
    const fxGeometry = new THREE.BufferGeometry();
    fxGeometry.setAttribute('position', fxPositionAttribute);
    fxGeometry.setDrawRange(0, 0);
    const fxMaterial = new THREE.PointsMaterial({
      map: rainParticleTexture,
      color: '#c6e6ff',
      size: 1,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.78,
      alphaTest: 0.02,
      depthWrite: false,
      toneMapped: false
    });
    const fxPoints = new THREE.Points(fxGeometry, fxMaterial);
    fxPoints.name = 'weather-particles';
    fxPoints.frustumCulled = false;
    fxPoints.visible = false;
    fxPoints.renderOrder = 8;
    scene.add(fxPoints);
    let fxRngState = 0x2f6e2b1;
    const fxRandom = () => {
      fxRngState = (Math.imul(fxRngState, 1664525) + 1013904223) >>> 0;
      return fxRngState / 4294967296;
    };
    const fxOffX = new Float32Array(WEATHER_FX_MAX);
    const fxOffZ = new Float32Array(WEATHER_FX_MAX);
    const fxPhase = new Float32Array(WEATHER_FX_MAX);
    const fxRate = new Float32Array(WEATHER_FX_MAX);
    const fxLife = new Float32Array(WEATHER_FX_MAX);
    for (let i = 0; i < WEATHER_FX_MAX; i += 1) {
      fxOffX[i] = (fxRandom() * 2 - 1) * WEATHER_FX_RADIUS;
      fxOffZ[i] = (fxRandom() * 2 - 1) * WEATHER_FX_RADIUS;
      fxPhase[i] = fxRandom() * Math.PI * 2;
      fxRate[i] = 0.7 + fxRandom() * 0.6;
      fxLife[i] = fxRandom();
    }

    const runtime: Runtime = {
      renderer,
      scene,
      camera,
      controls,
      raf: 0,
      peopleMesh: null,
      marker,
      focusMarker,
      water: null,
      waterBaseY: 2.15,
      habitation: null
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

    const pickHouse = (clientX: number, clientY: number) => {
      if (mapModeRef.current !== 'terrain' && mapModeRef.current !== 'farmland') return undefined;
      const habitation = habitationRef.current;
      const group = habitationGroupRef.current;
      if (!habitation || !group || habitation.houses.length === 0) return undefined;
      const walls = group.getObjectByName('habitation-walls') as THREE.InstancedMesh | undefined;
      const roofs = group.getObjectByName('habitation-roofs') as THREE.InstancedMesh | undefined;
      if (!walls || !roofs) return undefined;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = [...raycaster.intersectObject(walls, false), ...raycaster.intersectObject(roofs, false)].sort(
        (a, b) => a.distance - b.distance
      );
      const instanceId = hits[0]?.instanceId;
      if (instanceId === undefined) return undefined;
      return habitation.houses[instanceId];
    };

    // Center HUD and mouse hover share one first-visible-surface walk: land
    // columns and the water plane that WorldView renders below waterLevel.
    const tileUnderRay = (): number => {
      const world = worldRef.current;
      return world ? firstSurfaceCellUnderRay(world, raycaster.ray.origin, raycaster.ray.direction) : -1;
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
      // The population preview is a clean observation layer: no people to pick there.
      if (mapModeRef.current === 'population') return;
      const index = pickPerson(event.clientX, event.clientY);
      const person = index >= 0 ? peopleRef.current[index] : undefined;
      if (person) {
        onSelectRef.current(person.id);
        return;
      }
      const house = pickHouse(event.clientX, event.clientY);
      if (house) onSelectHouseRef.current?.(house.id);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        if (!tooltip) return;
        if (mapModeRef.current === 'population') {
          tooltip.style.opacity = '0';
          canvas.style.cursor = 'grab';
          return;
        }
        const rect = container.getBoundingClientRect();
        const personIndex = pickPerson(event.clientX, event.clientY);
        const person = personIndex >= 0 ? peopleRef.current[personIndex] : undefined;
        let text = person
          ? `${person.name} · ${person.age}岁 · ${person.state === 'settled' ? '已定居' : '游徙中'}`
          : '';
        let pointerCursor = person ? 'pointer' : 'grab';
        if (!person) {
          const house = pickHouse(event.clientX, event.clientY);
          if (house) {
            text = describeHouseTooltip(house);
            pointerCursor = 'pointer';
          } else {
            const tile = pickTile(event.clientX, event.clientY);
            const world = worldRef.current;
            if (tile >= 0 && world) {
              const field = habitationRef.current?.fields.find((item) => item.cell === tile);
              text = field ? `${describeTerrainAt(world, tile)} · ${describeFieldTooltip(field)}` : describeTerrainAt(world, tile);
              pointerCursor = 'help';
            }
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
        suppressedFocusNonceRef.current = focusRequestRef.current?.nonce ?? null;
        if (runtime.focusMarker) runtime.focusMarker.visible = false;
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

      // Near view = camera distance below a quarter of the world span. Zooming
      // in auto-exits non-terrain previews (and never touches the selected person);
      // zooming back out leaves the mode on terrain until the observer picks again.
      const worldSize = worldRef.current?.size ?? 0;
      const isNear = worldSize > 0 && controls.getDistance() < worldSize * NEAR_VIEW_RATIO;
      if (isNear !== nearViewRef.current) {
        nearViewRef.current = isNear;
        setNearView(isNear);
      }
      if (isNear && mapModeRef.current !== 'terrain' && mapModeRef.current !== 'farmland') {
        mapModeRef.current = 'terrain';
        setMapMode('terrain');
      }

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

      // Local rain / snow particles around the true center tile. Inactive (far
      // view, dry sample, <= 0.02 mm/h) hides the Points and its speed is zeroed
      // by the inactive config, so no rain ever falls without real precipitation.
      const weatherFx = weatherFxConfigRef.current;
      if (weatherFx.active && weatherFx.count > 0) {
        const activeCount = Math.min(WEATHER_FX_MAX, weatherFx.count);
        const snowing = weatherFx.kind === 'snow';
        const targetTexture = snowing ? snowParticleTexture : rainParticleTexture;
        if (fxMaterial.map !== targetTexture) {
          fxMaterial.map = targetTexture;
          fxMaterial.needsUpdate = true;
        }
        fxMaterial.color.set(snowing ? '#ffffff' : '#c6e6ff');
        fxMaterial.size = snowing ? 0.64 : 1;
        fxMaterial.opacity = snowing ? 0.92 : 0.78;
        if (!fxPoints.visible) fxPoints.visible = true;
        const travel = WEATHER_FX_HEIGHT;
        for (let i = 0; i < activeCount; i += 1) {
          let life = fxLife[i] - (dt * weatherFx.speed * fxRate[i]) / travel;
          if (life < 0) life += 1;
          fxLife[i] = life;
          const base = i * 3;
          if (snowing) {
            fxPositions[base] = weatherFx.anchorX + fxOffX[i] + Math.sin(t * 0.8 + fxPhase[i]) * 1.3;
            fxPositions[base + 1] = weatherFx.anchorY + WEATHER_FX_FLOOR + life * travel;
            fxPositions[base + 2] = weatherFx.anchorZ + fxOffZ[i] + Math.cos(t * 0.6 + fxPhase[i]) * 0.9;
          } else {
            fxPositions[base] = weatherFx.anchorX + fxOffX[i];
            fxPositions[base + 1] = weatherFx.anchorY + WEATHER_FX_FLOOR + life * travel;
            fxPositions[base + 2] = weatherFx.anchorZ + fxOffZ[i];
          }
        }
        fxGeometry.setDrawRange(0, activeCount);
        fxPositionAttribute.needsUpdate = true;
      } else if (fxPoints.visible) {
        fxPoints.visible = false;
        fxGeometry.setDrawRange(0, 0);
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
      // disposeObject only releases the currently bound particle map; both sprites belong to us.
      rainParticleTexture.dispose();
      snowParticleTexture.dispose();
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
    // A world rebuilt while the population preview is open must stay hidden.
    group.visible = mapModeRef.current !== 'population';

    const box = new THREE.BoxGeometry(1, 1, 1);
    const terrainMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const terrain = new THREE.InstancedMesh(box, terrainMaterial, size * size);
    terrain.name = 'terrain-voxels';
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
    water.position.set(0, waterLevel - WATER_SURFACE_OFFSET, 0);
    water.renderOrder = 2;
    group.add(water);
    runtime.water = water;
    runtime.waterBaseY = waterLevel - WATER_SURFACE_OFFSET;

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
    terrainGroupRef.current = group;
    return () => {
      if (terrainGroupRef.current === group) terrainGroupRef.current = null;
      runtime.scene.remove(group);
      disposeObject(group);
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
    // The population preview hides every person instance; a freshly built mesh
    // (world reset/first overview) has to inherit that visibility too.
    mesh.visible = mapModeRef.current !== 'population';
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
    marker.userData.selected = Boolean(person);
    if (!person) {
      marker.visible = false;
      return;
    }
    marker.position.set(person.x - world.size / 2, person.y + 0.08, person.z - world.size / 2);
    marker.visible = mapModeRef.current !== 'population';
  }, [overview, world, selectedId]);

  // Population preview is a clean observation layer. Farmland keeps the same
  // terrain and people, but lifts/dims the ground so the field tiles lead.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const hidden = mapMode === 'population';
    const farmland = mapMode === 'farmland';
    const terrain = terrainGroupRef.current;
    if (terrain) terrain.visible = !hidden;
    const voxels = terrain?.getObjectByName('terrain-voxels') as THREE.InstancedMesh | undefined;
    if (voxels) (voxels.material as THREE.MeshLambertMaterial).color.set(farmland ? '#c4c9c4' : '#ffffff');
    if (runtime.peopleMesh) runtime.peopleMesh.visible = !hidden;
    if (runtime.marker) runtime.marker.visible = !hidden && runtime.marker.userData.selected === true;
    if (habitationGroupRef.current) {
      habitationGroupRef.current.visible = !hidden && (mapMode === 'terrain' || farmland);
    }
  }, [mapMode, world, overview]);

  // Habitation projection: one low house per registered household (its 3×3
  // footprint is centred on the household home cell) and one coloured tile per
  // cultivated field. It is visible in terrain mode only, never in previews,
  // and comes directly from GET /api/habitation — no simulation state here.
  //
  // The layer is allocated once per world, with spare instance capacity, and
  // each projection update only rewrites the instance buffers of the meshes
  // already in the scene. Rebuilding the group per tick (dispose + re-add) or
  // dropping it while the next projection loads makes every settled house
  // disappear and reappear. Here a house is a persistent GPU object: position,
  // colour and count change; identity does not.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !world) return;
    const previous = runtime.habitation;
    if (previous && previous.world !== world) {
      previous.group.removeFromParent();
      disposeObject(previous.group);
      runtime.habitation = null;
      if (habitationGroupRef.current === previous.group) habitationGroupRef.current = null;
    }
    if (!runtime.habitation) {
      const group = new THREE.Group();
      group.name = 'habitation';
      group.visible = mapModeRef.current === 'terrain' || mapModeRef.current === 'farmland';
      runtime.scene.add(group);
      runtime.habitation = {
        world,
        group,
        fields: null,
        walls: null,
        roofs: null,
        ring: null,
        fieldCapacity: 0,
        houseCapacity: 0
      };
      habitationGroupRef.current = group;
    }
    // The previous projection stays on screen while the next one is in flight.
    if (!habitation) return;
    const layer = runtime.habitation;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (habitation.fields.length > 0) {
      let fieldMesh = layer.fields;
      if (!fieldMesh || layer.fieldCapacity < habitation.fields.length) {
        if (fieldMesh) {
          layer.group.remove(fieldMesh);
          disposeObject(fieldMesh);
        }
        const capacity = Math.max(64, Math.ceil(habitation.fields.length * 1.5), layer.fieldCapacity * 2);
        fieldMesh = new THREE.InstancedMesh(
          new THREE.BoxGeometry(0.92, 0.08, 0.92),
          new THREE.MeshLambertMaterial({ color: '#ffffff' }),
          capacity
        );
        fieldMesh.name = 'habitation-fields';
        fieldMesh.frustumCulled = false;
        fieldMesh.renderOrder = 3;
        layer.group.add(fieldMesh);
        layer.fields = fieldMesh;
        layer.fieldCapacity = capacity;
      }
      fieldMesh.count = habitation.fields.length;
      const farmlandMode = mapMode === 'farmland';
      const fieldScaleY = farmlandMode ? 5.5 : 2.1;
      const fieldLift = (0.08 * fieldScaleY) / 2 + 0.005;
      habitation.fields.forEach((field, index) => {
        const p = fieldScenePosition(field, world);
        dummy.position.set(p.x, p.y + fieldLift, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(farmlandMode ? 1.02 : 1, fieldScaleY, farmlandMode ? 1.02 : 1);
        dummy.updateMatrix();
        fieldMesh.setMatrixAt(index, dummy.matrix);
        fieldMesh.setColorAt(
          index,
          color.set(farmlandMode ? FARMLAND_FIELD_COLORS[field.status] : fieldStatusColor(field.status))
        );
      });
      fieldMesh.instanceMatrix.needsUpdate = true;
      if (fieldMesh.instanceColor) fieldMesh.instanceColor.needsUpdate = true;
      fieldMesh.computeBoundingSphere();
    } else if (layer.fields) {
      layer.fields.count = 0;
    }

    if (habitation.houses.length > 0) {
      const houseCount = habitation.houses.length;
      if (!layer.walls || !layer.roofs || layer.houseCapacity < houseCount) {
        if (layer.walls) {
          layer.group.remove(layer.walls);
          disposeObject(layer.walls);
        }
        if (layer.roofs) {
          layer.group.remove(layer.roofs);
          disposeObject(layer.roofs);
        }
        const capacity = Math.max(64, Math.ceil(houseCount * 1.5), layer.houseCapacity * 2);
        const wallMesh = new THREE.InstancedMesh(
          new THREE.BoxGeometry(2.5, 1.45, 2.5),
          new THREE.MeshLambertMaterial({ color: HABITATION_WALL_COLOR }),
          capacity
        );
        wallMesh.name = 'habitation-walls';
        wallMesh.frustumCulled = false;
        const roofMesh = new THREE.InstancedMesh(
          new THREE.ConeGeometry(1.92, 1.15, 4),
          new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }),
          capacity
        );
        roofMesh.name = 'habitation-roofs';
        roofMesh.frustumCulled = false;
        layer.group.add(wallMesh, roofMesh);
        layer.walls = wallMesh;
        layer.roofs = roofMesh;
        layer.houseCapacity = capacity;
      }
      const wallMesh = layer.walls;
      const roofMesh = layer.roofs;
      wallMesh.count = houseCount;
      roofMesh.count = houseCount;
      habitation.houses.forEach((house, index) => {
        const p = houseScenePosition(house, world);
        dummy.position.set(p.x, p.y + 1.45 / 2, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        wallMesh.setMatrixAt(index, dummy.matrix);
        // A square cone base: rotate the four-sided pyramid 45° to match the wall square.
        dummy.position.set(p.x, p.y + 1.45 + 1.15 / 2 - 0.02, p.z);
        dummy.rotation.set(0, Math.PI / 4, 0);
        dummy.updateMatrix();
        roofMesh.setMatrixAt(index, dummy.matrix);
        roofMesh.setColorAt(index, color.set(houseRoofColor(house)));
      });
      wallMesh.instanceMatrix.needsUpdate = true;
      roofMesh.instanceMatrix.needsUpdate = true;
      if (roofMesh.instanceColor) roofMesh.instanceColor.needsUpdate = true;
      wallMesh.computeBoundingSphere();
      roofMesh.computeBoundingSphere();
    } else {
      if (layer.walls) layer.walls.count = 0;
      if (layer.roofs) layer.roofs.count = 0;
    }

    const selected = selectedHouseId ? habitation.houses.find((house) => house.id === selectedHouseId) : undefined;
    if (selected) {
      if (!layer.ring) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(2.05, 2.32, 28),
          new THREE.MeshBasicMaterial({
            color: '#ffd27a',
            transparent: true,
            opacity: 0.96,
            side: THREE.DoubleSide,
            depthTest: false,
            toneMapped: false
          })
        );
        ring.name = 'habitation-selected-house';
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 21;
        layer.group.add(ring);
        layer.ring = ring;
      }
      const p = houseScenePosition(selected, world);
      layer.ring.position.set(p.x, p.y + 0.12, p.z);
      layer.ring.visible = true;
    } else if (layer.ring) {
      layer.ring.visible = false;
    }
  }, [world, habitation, selectedHouseId, mapMode]);

  // One-shot map focus ("在地图上找到它"): move controls/camera to the target
  // exactly once per nonce. Later frames never pull the user back after they
  // orbit, reset or choose a different mode.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !world || !focusRequest) return;
    if (appliedFocusNonceRef.current === focusRequest.nonce) return;
    appliedFocusNonceRef.current = focusRequest.nonce;
    suppressedFocusNonceRef.current = null;
    if (focusRequest.mapMode && mapModeRef.current !== focusRequest.mapMode) {
      mapModeRef.current = focusRequest.mapMode;
      setMapMode(focusRequest.mapMode);
    }
    if (!Number.isFinite(focusRequest.x) || !Number.isFinite(focusRequest.z)) return;
    const { size, heights } = world;
    const half = size / 2;
    const gx = Math.max(0, Math.min(size - 1, Math.floor(focusRequest.x)));
    const gz = Math.max(0, Math.min(size - 1, Math.floor(focusRequest.z)));
    const sx = focusRequest.x - half;
    const sz = focusRequest.z - half;
    const h = heights[gz * size + gx] ?? 0;
    runtime.controls.target.set(sx, h + 0.35, sz);
    const distance = Math.min(
      runtime.controls.maxDistance,
      Math.max(runtime.controls.minDistance, size * 0.18)
    );
    const direction = new THREE.Vector3(0.55, 0.64, 0.58).normalize();
    runtime.camera.position.copy(runtime.controls.target).addScaledVector(direction, distance);
    runtime.controls.update();
  }, [focusRequest, world]);

  // Gold transient marker for a field (in farmland mode) or a settlement
  // located from the world-progress page. People/houses keep the existing ring.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !world) return;
    const marker = runtime.focusMarker;
    if (!marker) return;
    const req = focusRequest;
    const suppressed = req !== null && suppressedFocusNonceRef.current === req.nonce;
    const half = world.size / 2;
    if (req?.kind === 'field' && req.fieldId && mapMode === 'farmland' && !suppressed) {
      const field = habitation?.fields.find((item) => item.id === req.fieldId);
      const house = field ? habitation?.houses.find((item) => item.householdId === field.householdId) : undefined;
      if (field && !selectedId && (!selectedHouseId || (house !== undefined && selectedHouseId === house.id))) {
        const p = fieldScenePosition(field, world);
        marker.position.set(p.x, p.y + 0.3, p.z);
        marker.scale.setScalar(1.16);
        marker.visible = true;
        return;
      }
    }
    if (req?.kind === 'settlement' && mapMode === 'terrain' && !suppressed) {
      const gx = Math.max(0, Math.min(world.size - 1, Math.floor(req.x)));
      const gz = Math.max(0, Math.min(world.size - 1, Math.floor(req.z)));
      marker.position.set(req.x - half, (world.heights[gz * world.size + gx] ?? 0) + 0.35, req.z - half);
      marker.scale.setScalar(5.8);
      marker.visible = true;
      return;
    }
    marker.visible = false;
  }, [focusRequest, mapMode, habitation, selectedId, selectedHouseId, world]);

  // Contour preview: marching-squares segments lifted to their real interpolated
  // altitude (elevationMeters / 100 + waterLevel - 1 + 0.06). 100 m lines are
  // thin light gold; 500 m lines fan three parallel copies to read as bold.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !world || mapMode !== 'contour') return;
    let cached = contourCacheRef.current;
    if (!cached || cached.world !== world) {
      cached = { world, segments: contourSegments(world, CONTOUR_STEP_METERS) };
      contourCacheRef.current = cached;
    }
    const minorPositions: number[] = [];
    const majorPositions: number[] = [];
    // Marching-squares endpoints sit on cell edges at the contour level, so the
    // interpolated elevation at each endpoint is exactly segment.level metres.
    const baseHeight = world.waterLevel - 1 + CONTOUR_SURFACE_OFFSET;
    for (const segment of cached.segments) {
      const dx = segment.bx - segment.ax;
      const dz = segment.bz - segment.az;
      const length = Math.hypot(dx, dz);
      // Corner-exact crossings produce zero-length segments; skip them so they
      // neither waste vertices nor leave invisible line primitives behind.
      if (length < 1e-5) continue;
      const y = segment.level / 100 + baseHeight;
      if (!segment.major) {
        minorPositions.push(segment.ax, y, segment.az, segment.bx, y, segment.bz);
        continue;
      }
      // WebGL ignores LineBasicMaterial.linewidth on most platforms, so a 500 m
      // contour is three copies fanned across the segment normal.
      const nx = (-dz / length) * CONTOUR_MAJOR_WIDTH;
      const nz = (dx / length) * CONTOUR_MAJOR_WIDTH;
      for (const offset of [-1, 0, 1]) {
        const ox = nx * offset;
        const oz = nz * offset;
        majorPositions.push(segment.ax + ox, y, segment.az + oz, segment.bx + ox, y, segment.bz + oz);
      }
    }
    const group = new THREE.Group();
    group.name = 'overlay-contour';
    const makeLines = (positions: number[], color: string, opacity: number, renderOrder: number) => {
      if (positions.length === 0) return null;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false
      });
      const lines = new THREE.LineSegments(geometry, material);
      lines.frustumCulled = false;
      lines.renderOrder = renderOrder;
      return lines;
    };
    const minorLines = makeLines(minorPositions, '#f2d58f', 0.45, 4);
    const majorLines = makeLines(majorPositions, '#ffe9b0', 0.8, 5);
    if (minorLines) group.add(minorLines);
    if (majorLines) group.add(majorLines);
    runtime.scene.add(group);
    return () => {
      runtime.scene.remove(group);
      disposeObject(group);
    };
  }, [mapMode, world]);

  // Weather preview: one transparent plane at full world extent, above the tallest
  // terrain, painted from the real cols x rows field. Rebuilt and old texture
  // released whenever the field updates; renderer/controls are never recreated.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !world || mapMode !== 'weather' || !weather || !isWeatherGridReady(weather)) return;
    const texture = createWeatherOverlayTexture(weather);
    if (!texture) return;
    const geometry = new THREE.PlaneGeometry(world.size, world.size);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'overlay-weather';
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = highestTerrainHeight(world) + OVERLAY_CLEARANCE;
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    runtime.scene.add(mesh);
    return () => {
      runtime.scene.remove(mesh);
      geometry.dispose();
      material.dispose();
      texture.dispose();
    };
  }, [mapMode, world, weather]);

  // Population preview: true cell counts on a dark plane; the terrain/people are
  // hidden by the visibility effect above. Redraw per overview tick and release
  // the previous texture as soon as the new one replaces it.
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !world || mapMode !== 'population' || !populationStats) return;
    const texture = createPopulationOverlayTexture(populationStats);
    if (!texture) return;
    const geometry = new THREE.PlaneGeometry(world.size, world.size);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'overlay-population';
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = highestTerrainHeight(world) + OVERLAY_CLEARANCE;
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    runtime.scene.add(mesh);
    return () => {
      runtime.scene.remove(mesh);
      geometry.dispose();
      material.dispose();
      texture.dispose();
    };
  }, [mapMode, world, populationStats]);

  const contourAvailable = Boolean(
    world && Array.isArray(world.elevationMeters) && world.elevationMeters.length >= world.size * world.size
  );
  const peopleCount = overview?.people.length ?? 0;
  const populationMax = populationStats?.max ?? 0;
  const weatherHint = nearView ? '把视角移向地表，读此刻的天气' : '把视角拉近，读此刻的天气';

  return (
    <div className="world-stage" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className="world-canvas"
        data-map-mode={mapMode}
        data-center-tile={centerTile}
        data-near-view={nearView ? 'true' : 'false'}
        data-weather-fx={
          weatherFxConfigRef.current.active
            ? `${weatherFxConfigRef.current.kind}:${weatherFxConfigRef.current.count}`
            : 'off'
        }
        data-habitation-houses={habitation?.houses.length ?? 0}
        data-habitation-fields={habitation?.fields.length ?? 0}
        data-habitation-tick={habitation?.tick ?? ''}
        data-selected-house={selectedHouseId ?? ''}
        aria-label="可旋转、平移、缩放、点击人物或房舍、悬停地块查看海拔与气候的方块河谷三维地图；可切换地形、等高线、气象云图、人口分布、耕地五种地图预览模式"
      />
      <div className="world-crosshair" aria-hidden="true" />
      <div ref={tooltipRef} className="world-tooltip" role="status" aria-live="off" />
      <div className="viewpoint-hud" id="viewpoint-hud" aria-live="polite">
        <div className="viewpoint-hud-title">视角落点 · 生境读数</div>
        <div className="viewpoint-hud-line">{world ? describeViewpointCell(world, centerTile) : '等待世界'}</div>
        {weatherReady ? (
          !weatherFresh ? (
            <div className="viewpoint-hud-weather viewpoint-hud-weather-hint">天气场同步中…</div>
          ) : nearView && weatherMoment ? (
            <div className="viewpoint-hud-weather">
              <div className="viewpoint-hud-weather-line">
                {season ? <span className="viewpoint-hud-season">{season.name} · </span> : null}
                {describeWeatherMoment(weatherMoment)}
              </div>
              {weatherMoment.available && weatherMoment.humidity !== null && weatherMoment.windU !== null && weatherMoment.windV !== null ? (
                <div className="viewpoint-hud-weather-extra">
                  湿度 {weatherMoment.humidity.toFixed(1)} g/kg · 风 {Math.hypot(weatherMoment.windU, weatherMoment.windV).toFixed(2)} 格/时
                </div>
              ) : null}
            </div>
          ) : (
            <div className="viewpoint-hud-weather viewpoint-hud-weather-hint">
              {season ? <span className="viewpoint-hud-season">{season.name} · </span> : null}
              {weatherHint}
            </div>
          )
        ) : null}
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
      <div className="map-modes" role="group" aria-label="地图预览">
        {MAP_MODES.map((mode) => {
          const active = mapMode === mode;
          return (
            <button
              key={mode}
              type="button"
              className={`map-mode-button${active ? ' is-active' : ''}`}
              aria-pressed={active}
              disabled={nearView}
              title={nearView ? '拉远视角后可切换地图预览' : `查看${MAP_MODE_LABELS[mode]}`}
              onClick={() => {
                suppressedFocusNonceRef.current = focusRequestRef.current?.nonce ?? null;
                if (runtimeRef.current?.focusMarker) runtimeRef.current.focusMarker.visible = false;
                mapModeRef.current = mode;
                setMapMode(mode);
              }}
            >
              {MAP_MODE_LABELS[mode]}
            </button>
          );
        })}
      </div>
      {mapMode === 'contour' ? (
        <div className="world-legend world-legend-contour" aria-label="等高线图例">
          <div className="legend-title">等高线 100m / 粗线 500m</div>
          <div className="legend-row">
            <span className="legend-line legend-line-minor" aria-hidden="true" />
            普通线 · 浅金 · 海拔每 100m
          </div>
          <div className="legend-row">
            <span className="legend-line legend-line-major" aria-hidden="true" />
            加粗亮线 · 每 500m
          </div>
          <div className="legend-note">
            {contourAvailable ? '线高按真实海拔插值，叠在真实地形上' : '此世界缺少海拔数据，无法绘制等高线'}
          </div>
        </div>
      ) : mapMode === 'weather' ? (
        <div className="world-legend world-legend-weather" aria-label="气象云图图例">
          <div className="legend-title">气象云图 · 云水 / 降水</div>
          <div className="legend-row">
            <span className="legend-swatch legend-swatch-cloud" aria-hidden="true" />
            云水 · 白灰 · g/kg
          </div>
          <div className="legend-row">
            <span className="legend-swatch legend-swatch-precip" aria-hidden="true" />
            降水 · 蓝紫 · mm/h
          </div>
          {weatherNow ? (
            <div className="legend-meta">
              此刻 T+{String(weatherNow.tick).padStart(4, '0')} · 均温 {weatherNow.meanTemperatureC.toFixed(1)}℃ · 云水{' '}
              {weatherNow.meanCloud.toFixed(1)} g/kg · 湿格 {Math.round(weatherNow.wetFraction * 100)}%
            </div>
          ) : null}
          {!weatherReady ? <div className="legend-loading">天气场加载中…</div> : null}
        </div>
      ) : mapMode === 'population' ? (
        <div className="world-legend world-legend-population" aria-label="人口分布图例">
          <div className="legend-title">人口分布</div>
          <div className="legend-row legend-row-density">
            <span className="legend-swatch legend-swatch-density" aria-hidden="true" />
            人口密度 · {peopleCount.toLocaleString('en-US')} 个实际点位
          </div>
          <div className="legend-density-scale">
            <span>稀</span>
            <span className="legend-density-bar" aria-hidden="true" />
            <span>密</span>
            <span className="legend-density-max">最高 {populationMax} 人/格</span>
          </div>
          <div className="legend-note">按每格真实点位计数 · 无人区留白 · 地形与小人已隐藏</div>
        </div>
      ) : mapMode === 'farmland' ? (
        <div className="world-legend world-legend-farmland" aria-label="耕地状态图例">
          <div className="legend-title">耕地 · 按农时着色</div>
          {FARMLAND_FIELD_LEGEND.map((item) => (
            <div className="legend-row" key={item.status}>
              <span
                className="legend-swatch legend-swatch-farmland"
                style={{ backgroundColor: item.color }}
                aria-hidden="true"
              />
              {item.label}
            </div>
          ))}
          <div className="legend-note">
            共 {habitation?.fields.length ?? 0} 块田 · 地块已抬升、底图压暗；金色方框标出刚在地图上找到的田
          </div>
        </div>
      ) : (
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
          {habitation && habitation.houses.length > 0 ? (
            <div className="legend-row">
              <span className="legend-swatch legend-swatch-house" />
              房舍 · 3×3 格 · 点击看人家
            </div>
          ) : null}
          {habitation && habitation.fields.length > 0 ? (
            <div className="legend-row">
              <span className="legend-swatch legend-swatch-field" />
              田块 · 颜色随农时
            </div>
          ) : null}
          {selectedHouseId ? (
            <div className="legend-row">
              <span className="legend-swatch legend-swatch-house-selected" />
              正在看的房舍
            </div>
          ) : null}
        </div>
      )}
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
        <span>
          {mapMode === 'population'
            ? '人口分布模式：点击不选中人物'
            : mapMode === 'terrain' || mapMode === 'farmland'
              ? '点击小人或房舍打开档案'
              : '拉近拉到地表后回到地形模式'}
        </span>
      </div>
    </div>
  );
}
