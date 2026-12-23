import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { getReactiveAudioState } from '../audio/reactiveTelemetry';
import type { VinylSource } from '../audio/grooveEnvelope';
import type { PresenceSnapshot } from '../river/scene';
import { leaseWebGLContext } from '../utils/webglLifetime';
import { useMotionEnvironment } from './MotionEnvironment';
import { createRecordHalo } from './recordHalo';
import { createVinylScene } from './vinylScene';
import { createWaveInput, VinylPlayground } from './VinylPlayground';

gsap.registerPlugin(ScrollTrigger);

interface AtollWebGLContainerProps extends VinylSource {
  onChannel: (id: string) => void;
  getPresence?: () => PresenceSnapshot;
  immersive: boolean;
  focused: boolean;
  automatic: boolean;
  onToggleAutomatic: () => void;
  playing: boolean;
  onTogglePlay: () => void;
  backLabel: string;
  onAvailableChange: (enabled: boolean | null) => void;
  onExit: () => void;
  active?: boolean;
}

interface ExplodablePart {
  obj: THREE.Object3D;
  restPos: THREE.Vector3;
  explodedPos: THREE.Vector3;
  restRot: THREE.Euler;
  explodedRot: THREE.Euler;
  phaseOffset: number;
  radialDir: THREE.Vector3;
}

const CHANNEL_LIGHT_COLORS: Record<string, string> = {
  'ch-main': '#eab98a',
  'ch-deep': '#e88980',
  'ch-afterglow': '#bda8f2',
};

// 33 1/3 RPM = (33.3333 / 60) * 2 * PI = 3.49066 rad/s
const VINYL_33_RPM_RAD_S = (100 / 3 / 60) * Math.PI * 2;
const IDLE_SHOWCASE_RAD_S = 0.24;

function collectMeshResources(
  root: THREE.Object3D,
  geometries: Set<THREE.BufferGeometry>,
  materials: Set<THREE.Material>,
  textures: Set<THREE.Texture>,
) {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh || node instanceof THREE.Points)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!material || materials.has(material)) continue;
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
}

/**
 * Generates radial tangent anisotropy map + concentric spiral micro-groove bump/roughness map
 * so `MeshPhysicalMaterial` renders authentic bow-tie vinyl specular reflections across the 12" dubplate.
 */
function createDubplateTextures(): {
  anisotropyMap: THREE.DataTexture;
  grooveMap: THREE.DataTexture;
} {
  const size = 512;
  const anisoData = new Uint8Array(size * size * 4);
  const grooveData = new Uint8Array(size * size * 4);
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    const dy = (y + 0.5 - half) / half;
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half;
      const r = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const idx = (y * size + x) * 4;

      // Tangent direction along concentric groove: (-sin(angle), cos(angle))
      const tx = -Math.sin(angle);
      const ty = Math.cos(angle);
      // Mask anisotropy smoothly to the grooved playing band (r in [0.34, 0.985])
      const inGrooves = r > 0.33 && r < 0.988 ? 1 : 0.15;

      anisoData[idx] = Math.round((tx * 0.5 + 0.5) * 255);
      anisoData[idx + 1] = Math.round((ty * 0.5 + 0.5) * 255);
      anisoData[idx + 2] = Math.round(inGrooves * 255);
      anisoData[idx + 3] = 255;

      // Spiral micro-grooves + glossy track-break bands at r ~ 0.71 and r ~ 0.51
      let grooveVal = 128;
      if (r > 0.355 && r < 0.978) {
        const break1 = Math.exp(-Math.pow((r - 0.71) / 0.008, 2));
        const break2 = Math.exp(-Math.pow((r - 0.508) / 0.008, 2));
        const breakMask = Math.max(0, 1 - Math.max(break1, break2) * 0.88);
        const fineSpiral = Math.sin(r * 520 + angle * 2.0);
        const modEnvelope = 0.72 + 0.28 * Math.sin(r * 46.0);
        grooveVal = Math.round(128 + fineSpiral * 96 * modEnvelope * breakMask);
      }

      grooveData[idx] = grooveVal;
      grooveData[idx + 1] = grooveVal;
      grooveData[idx + 2] = grooveVal;
      grooveData[idx + 3] = 255;
    }
  }

  const anisotropyMap = new THREE.DataTexture(anisoData, size, size, THREE.RGBAFormat);
  anisotropyMap.wrapS = THREE.ClampToEdgeWrapping;
  anisotropyMap.wrapT = THREE.ClampToEdgeWrapping;
  anisotropyMap.minFilter = THREE.LinearFilter;
  anisotropyMap.magFilter = THREE.LinearFilter;
  anisotropyMap.needsUpdate = true;

  const grooveMap = new THREE.DataTexture(grooveData, size, size, THREE.RGBAFormat);
  grooveMap.wrapS = THREE.ClampToEdgeWrapping;
  grooveMap.wrapT = THREE.ClampToEdgeWrapping;
  grooveMap.minFilter = THREE.LinearMipmapLinearFilter;
  grooveMap.magFilter = THREE.LinearFilter;
  grooveMap.generateMipmaps = true;
  grooveMap.needsUpdate = true;

  return { anisotropyMap, grooveMap };
}

/**
 * 3D 12" White-Label Dubplate Vinyl + Strobe Platter (`/media/dubplate-deck.glb`).
 * - Starts in suspended exploded view on `#ether-stage` (`01 · Live on air`), with anisotropic bow-tie
 *   vinyl reflections, channel-tinted 3-row Technics strobe dots, and direct-drive `33⅓ RPM` rotation.
 * - Scrubs `t: 0 -> 1` along `QuadraticBezierCurve3` toward `#dsp-stage` (`02 · Sound`), docking the platter layers on the spindle.
 */
export const AtollWebGLContainer: React.FC<AtollWebGLContainerProps> = ({
  channelId,
  onChannel,
  setId,
  getActiveAudio,
  getPresence,
  immersive,
  focused,
  automatic,
  onToggleAutomatic,
  playing,
  onTogglePlay,
  backLabel,
  onAvailableChange,
  onExit,
  active = true,
}) => {
  const { motionPaused, reducedMotion } = useMotionEnvironment();
  const [rendererReady, setRendererReady] = useState<boolean | null>(null);
  const [input] = useState(createWaveInput);
  const available = active && rendererReady === true && !reducedMotion && !motionPaused;
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const flightRef = useRef(false);
  const allowWarmup = useRef(false);
  allowWarmup.current = !motionPaused && !reducedMotion;
  const wakeRenderer = useRef<(() => void) | null>(null);
  useEffect(() => { wakeRenderer.current?.(); }, [motionPaused, focused, channelId]);
  const sourceRef = useRef<VinylSource>({ channelId, setId, getActiveAudio });
  sourceRef.current = { channelId, setId, getActiveAudio };
  const getPresenceRef = useRef(getPresence);
  getPresenceRef.current = getPresence;
  useEffect(() => {
    flightRef.current = immersive && available;
    const report = () => {
      if (!document.hidden) onAvailableChange(rendererReady === null ? null : available);
    };
    report();
    document.addEventListener('visibilitychange', report);
    wakeRenderer.current?.();
    return () => document.removeEventListener('visibilitychange', report);
  }, [available, immersive, rendererReady, onAvailableChange]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const channelIdRef = useRef(channelId);
  channelIdRef.current = channelId;
  const lightTargetColorRef = useRef(
    new THREE.Color(CHANNEL_LIGHT_COLORS[channelId] || CHANNEL_LIGHT_COLORS['ch-main'])
  );

  useEffect(() => {
    lightTargetColorRef.current.set(
      CHANNEL_LIGHT_COLORS[channelId] || CHANNEL_LIGHT_COLORS['ch-main']
    );
  }, [channelId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !active) {
      return;
    }

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      const context = canvas.getContext('webgl2', {
        alpha: true, antialias: true, powerPreference: 'high-performance',
      });
      if (!context) {
        setRendererReady(false);
        return;
      }
      renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true });
    } catch {
      setRendererReady(false);
      return;
    }
    const releaseContext = leaseWebGLContext(canvas, () => {
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    });
    let contextLost = false;
    let modelLoaded = false;
    const onLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      window.cancelAnimationFrame(rafId);
      rafId = 0;
      delete container.dataset.ready;
      setRendererReady(false);
    };
    const onRestored = () => {
      contextLost = false;
      if (modelLoaded) {
        container.dataset.ready = 'true';
        document.dispatchEvent(new CustomEvent('webglReady'));
      }
      setRendererReady(true);
      wakeRenderer.current?.();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    setRendererReady(true);

    let disposed = false;
    let rafId = 0;
    let onScreen = true;
    let docVisible = !document.hidden;

    const getWidth = () => container.clientWidth || window.innerWidth;
    const getHeight = () => container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, getWidth() / Math.max(1, getHeight()), 0.1, 100);
    camera.position.set(0, 0, 5.15);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(getWidth(), getHeight(), false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;

    // Warm studio lighting sculpted to ignite bow-tie specular fans across the 12" dubplate grooves
    const ambientLight = new THREE.AmbientLight(0xf3ead8, 0.92);
    scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(
      CHANNEL_LIGHT_COLORS[channelIdRef.current] || '#eab98a',
      2.65
    );
    directionalLight.position.set(26, 18, 42);
    scene.add(directionalLight);

    const backSpecularLight = new THREE.DirectionalLight(0xefe3d2, 1.45);
    backSpecularLight.position.set(-18, 22, -16);
    scene.add(backSpecularLight);

    const strobePointLight = new THREE.PointLight(
      CHANNEL_LIGHT_COLORS[channelIdRef.current] || '#eab98a',
      1.35,
      12
    );
    strobePointLight.position.set(-1.6, 0.8, 2.2);
    scene.add(strobePointLight);

    // Master assembly container flown along QuadraticBezierCurve3
    const modelContainer = new THREE.Group();
    modelContainer.position.set(0, 0.24, -0.18);
    modelContainer.rotation.set(0.64, -0.26, -0.14);
    scene.add(modelContainer);

    // Inner group tilted by mouse ray projection
    const innerTiltGroup = new THREE.Group();
    modelContainer.add(innerTiltGroup);

    const explodableParts: ExplodablePart[] = [];
    const spinningMeshes: THREE.Object3D[] = [];
    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];
    const disposableTextures: THREE.Texture[] = [];

    const { anisotropyMap, grooveMap } = createDubplateTextures();
    disposableTextures.push(anisotropyMap, grooveMap);

    // Custom high-grade PBR materials for the Dubplate Turntable Assembly
    const obsidianDeckMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#191513'),
      metalness: 0.72,
      roughness: 0.32,
    });

    const darkGunmetalMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#221d1a'),
      metalness: 0.86,
      roughness: 0.25,
    });

    const machinedAluMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#cfc3b4'),
      metalness: 0.92,
      roughness: 0.2,
    });

    const champagneBrassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e3b88c'),
      emissive: new THREE.Color('#eab98a'),
      emissiveIntensity: 0.06,
      metalness: 0.9,
      roughness: 0.2,
    });

    const slipmatMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#161311'),
      metalness: 0.04,
      roughness: 0.92,
    });

    const dubplateVinylMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#0a0909'),
      metalness: 0.08,
      roughness: 0.24,
      anisotropy: 0.92,
      anisotropyMap,
      bumpMap: grooveMap,
      bumpScale: 0.0048,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
      reflectivity: 0.9,
    });

    const whiteLabelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#302720'),
      emissive: new THREE.Color('#eab98a'),
      emissiveIntensity: 0.05,
      metalness: 0.08,
      roughness: 0.64,
    });

    const strobeEmitterMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(CHANNEL_LIGHT_COLORS[channelIdRef.current] || '#eab98a'),
      emissive: new THREE.Color(CHANNEL_LIGHT_COLORS[channelIdRef.current] || '#eab98a'),
      emissiveIntensity: 1.45,
      metalness: 0.25,
      roughness: 0.18,
    });

    const soundwaveRingMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#eab98a'),
      emissive: new THREE.Color('#eab98a'),
      emissiveIntensity: 0.22,
      metalness: 0.65,
      roughness: 0.28,
      transparent: true,
      opacity: 0.34,
    });

    disposableMaterials.push(
      obsidianDeckMat,
      darkGunmetalMat,
      machinedAluMat,
      champagneBrassMat,
      slipmatMat,
      dubplateVinylMat,
      whiteLabelMat,
      strobeEmitterMat,
      soundwaveRingMat
    );

    // Two subtle concentric acoustic wave rings around the 12" platter (replaces boxy container cage)
    const waveRingInnerGeo = new THREE.TorusGeometry(1.14, 0.0045, 12, 112);
    const waveRingOuterGeo = new THREE.TorusGeometry(1.26, 0.0032, 12, 120);
    disposableGeometries.push(waveRingInnerGeo, waveRingOuterGeo);

    const waveRingInner = new THREE.Mesh(waveRingInnerGeo, soundwaveRingMat);
    waveRingInner.rotation.x = Math.PI * 0.5;
    innerTiltGroup.add(waveRingInner);
    explodableParts.push({
      obj: waveRingInner,
      restPos: new THREE.Vector3(0, 0.055, 0),
      explodedPos: new THREE.Vector3(0, 0.18, 0),
      restRot: new THREE.Euler(Math.PI * 0.5, 0, 0),
      explodedRot: new THREE.Euler(Math.PI * 0.5 + 0.08, 0, -0.06),
      phaseOffset: 0.4,
      radialDir: new THREE.Vector3(0, 0.55, 0),
    });

    const waveRingOuter = new THREE.Mesh(waveRingOuterGeo, soundwaveRingMat);
    waveRingOuter.rotation.x = Math.PI * 0.5;
    innerTiltGroup.add(waveRingOuter);
    explodableParts.push({
      obj: waveRingOuter,
      restPos: new THREE.Vector3(0, 0.035, 0),
      explodedPos: new THREE.Vector3(0, -0.22, 0),
      restRot: new THREE.Euler(Math.PI * 0.5, 0, 0),
      explodedRot: new THREE.Euler(Math.PI * 0.5 - 0.07, 0, 0.05),
      phaseOffset: 2.1,
      radialDir: new THREE.Vector3(0, -0.45, 0),
    });

    const halo = createRecordHalo();
    innerTiltGroup.add(halo.ribbon);
    const rimLight = new THREE.PointLight('#999eff', 6.2, 8, 2);
    rimLight.position.set(-2.2, 1.5, -1.6);
    scene.add(rimLight);
    const edgeLight = new THREE.PointLight('#ffd29d', 4.8, 8, 2);
    edgeLight.position.set(2.4, .45, .96);
    scene.add(edgeLight);

    // Scroll interpolation parameter t (0 = exploded dubplate stack at Hero, 1 = docked playing deck at EQ)
    const scrollState = { t: reducedMotion ? 1 : 0 };
    const slot = document.querySelector<HTMLElement>('.record-stage');
    let framing = 0;
    let lightTime = 0;
    let slotX = 0, slotY = 0, slotScale = 1;
    let frameWidth = getWidth(), frameHeight = Math.max(1, getHeight());
    const measureSlot = () => {
      if (!slot) return;
      const rect = slot.getBoundingClientRect();
      frameWidth = getWidth();
      frameHeight = Math.max(1, getHeight());
      slotX = frameWidth / 2 - rect.left - rect.width / 2;
      slotY = frameHeight / 2 - rect.top - rect.height / 2;
      const stacked = frameWidth <= 760;
      slotScale = Math.min(rect.width * 1.56, rect.height * (stacked ? 1.75 : 1.95)) / frameHeight;
    };
    const layout = new ResizeObserver(() => {
      measureSlot();
      wakeRenderer.current?.();
    });
    if (slot) {
      layout.observe(slot);
      layout.observe(slot.parentElement!);
    }
    measureSlot();

    let smoothedBass = 0;
    let spinAngle = 0;
    let angularVelocity = IDLE_SHOWCASE_RAD_S;
    let lastFrameSec = performance.now() * 0.001;
    let vinyl: ReturnType<typeof createVinylScene> | undefined;
    let travel = 0;
    let playbackSec = 0;
    const origin = camera.position.clone();
    const focusPoint = new THREE.Vector3();
    const aim = new THREE.Vector3();

    const applyAssemblyState = (t: number, timeSec: number, bass: number) => {
      const clampedT = Math.max(0, Math.min(1, t));
      const dock = clampedT * clampedT * (3 - 2 * clampedT);
      const spreadFactor = 1 - dock;
      const breathAmp = reducedMotion ? 0 : (0.018 + bass * 0.11) * (0.16 + spreadFactor * 0.84);

      for (let i = 0; i < explodableParts.length; i++) {
        const part = explodableParts[i];
        const localSpread = spreadFactor;
        const wave = Math.sin(timeSec * 1.75 + part.phaseOffset) * 0.022 * localSpread;
        const pulse = breathAmp + wave;

        part.obj.position.lerpVectors(part.explodedPos, part.restPos, dock);
        part.obj.position.addScaledVector(part.radialDir, pulse);

        part.obj.rotation.set(
          THREE.MathUtils.lerp(part.explodedRot.x, part.restRot.x, dock),
          THREE.MathUtils.lerp(part.explodedRot.y, part.restRot.y, dock),
          THREE.MathUtils.lerp(part.explodedRot.z, part.restRot.z, dock)
        );
      }

      // Subtle sub-bass scale ripple on outer soundwave rings
      const ringScale = 1 + bass * 0.038;
      waveRingInner.scale.set(ringScale, ringScale, 1);
      waveRingOuter.scale.set(1 + bass * 0.055, 1 + bass * 0.055, 1);
    };

    applyAssemblyState(scrollState.t, 0, 0);

    // Load custom multi-mesh Dubplate Turntable GLB (`/media/dubplate-deck.glb`)
    const glbHolder = new THREE.Group();
    glbHolder.scale.setScalar(0.94);
    innerTiltGroup.add(glbHolder);

    const materialMap: Record<string, THREE.Material> = {
      Mat_DeckObsidian: obsidianDeckMat,
      Mat_DarkGunmetal: darkGunmetalMat,
      Mat_MachinedAlu: machinedAluMat,
      Mat_ChampagneBrass: champagneBrassMat,
      Mat_FeltSlipmat: slipmatMat,
      Mat_DubplateVinyl: dubplateVinylMat,
      Mat_WhiteLabel: whiteLabelMat,
      Mat_StrobeEmitter: strobeEmitterMat,
    };

    // Curated vertical & radial exploded layout per precision turntable component
    const EXPLODED_SPECS: Record<
      string,
      {
        pos: [number, number, number];
        rot: [number, number, number];
        radial: [number, number, number];
        phase: number;
        spins?: boolean;
      }
    > = {
      DeckChassis: {
        pos: [0, -0.52, -0.06],
        rot: [0.05, 0, -0.03],
        radial: [0, -0.8, 0],
        phase: 0.0,
      },
      StrobePlatter: {
        pos: [0, -0.19, 0],
        rot: [-0.04, 0, 0.03],
        radial: [0, -0.35, 0],
        phase: 0.8,
        spins: true,
      },
      FeltSlipmat: {
        pos: [0, 0.06, 0.02],
        rot: [0.03, 0, -0.02],
        radial: [0, 0.2, 0],
        phase: 1.5,
        spins: true,
      },
      DubplateDisc: {
        pos: [0, 0.31, 0.05],
        rot: [-0.08, 0, 0.05],
        radial: [0, 0.65, 0.1],
        phase: 2.2,
        spins: true,
      },
      RecordWeight: {
        pos: [0, 0.64, 0.08],
        rot: [0.1, 0, -0.06],
        radial: [0, 1.0, 0.12],
        phase: 3.0,
        spins: true,
      },
      StrobePrism: {
        pos: [-0.24, -0.14, 0.16],
        rot: [0.08, -0.18, 0.08],
        radial: [-0.75, -0.2, 0.5],
        phase: 3.7,
      },
    };

    const loader = new GLTFLoader();
    loader.load(
      '/media/dubplate-deck.glb',
      (gltf) => {
        const geometries = new Set<THREE.BufferGeometry>();
        const materials = new Set<THREE.Material>();
        const textures = new Set<THREE.Texture>();
        for (const root of gltf.scenes) collectMeshResources(root, geometries, materials, textures);
        if (disposed) {
          geometries.forEach((geometry) => geometry.dispose());
          materials.forEach((material) => material.dispose());
          textures.forEach((texture) => texture.dispose());
          return;
        }
        const loadedScene = gltf.scene;

        // Upgrade GLB material slots to our anisotropic vinyl + dynamic strobe PBR materials
        loadedScene.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            if (Array.isArray(node.material)) {
              node.material = node.material.map((m) => materialMap[m?.name] || m);
            } else if (node.material && materialMap[node.material.name]) {
              node.material = materialMap[node.material.name];
            }
          }
        });

        // Keep the source GLB intact, but omit the entire pickup assembly at every zoom level.
        const children = loadedScene.children.filter((node) => !node.name.startsWith('Tonearm'));
        children.forEach((child, idx) => {
          const restPos = child.position.clone();
          const restRot = child.rotation.clone();
          const spec = EXPLODED_SPECS[child.name];

          if (spec?.spins) {
            // Wrap spinning discs in a carrier group so exploded tilt and 33⅓ RPM spin never fight!
            const carrier = new THREE.Group();
            carrier.position.copy(restPos);
            carrier.rotation.copy(restRot);
            child.position.set(0, 0, 0);
            child.rotation.set(0, 0, 0);
            carrier.add(child);
            glbHolder.add(carrier);
            spinningMeshes.push(child);

            explodableParts.push({
              obj: carrier,
              restPos,
              explodedPos: restPos.clone().add(new THREE.Vector3(...spec.pos)),
              restRot,
              explodedRot: new THREE.Euler(
                restRot.x + spec.rot[0],
                restRot.y + spec.rot[1],
                restRot.z + spec.rot[2]
              ),
              phaseOffset: spec.phase,
              radialDir: new THREE.Vector3(...spec.radial),
            });
          } else {
            glbHolder.add(child);
            const offsetVec = spec
              ? new THREE.Vector3(...spec.pos)
              : new THREE.Vector3(0, (idx - 3) * 0.16, 0);
            const rotDelta = spec ? spec.rot : ([0.08, 0.1, 0] as [number, number, number]);
            const radialVec = spec
              ? new THREE.Vector3(...spec.radial)
              : new THREE.Vector3(0, 1, 0);

            explodableParts.push({
              obj: child,
              restPos,
              explodedPos: restPos.clone().add(offsetVec),
              restRot,
              explodedRot: new THREE.Euler(
                restRot.x + rotDelta[0],
                restRot.y + rotDelta[1],
                restRot.z + rotDelta[2]
              ),
              phaseOffset: spec ? spec.phase : idx * 0.6,
              radialDir: radialVec,
            });
          }
        });

        const usedGeometries = new Set<THREE.BufferGeometry>();
        const usedMaterials = new Set<THREE.Material>();
        const usedTextures = new Set<THREE.Texture>();
        collectMeshResources(glbHolder, usedGeometries, usedMaterials, usedTextures);
        for (const geometry of geometries) if (!usedGeometries.has(geometry)) geometry.dispose();
        for (const material of materials) if (!usedMaterials.has(material)) material.dispose();
        for (const texture of textures) if (!usedTextures.has(texture)) texture.dispose();
        applyAssemblyState(scrollState.t, performance.now() * 0.001, smoothedBass);
        modelLoaded = true;
        if (!contextLost) {
          container.dataset.ready = 'true';
          document.dispatchEvent(new CustomEvent('webglReady'));
        }
      },
      (xhr) => {
        if (!disposed && xhr.total > 0) {
          const progress = Math.round((xhr.loaded / xhr.total) * 100);
          document.dispatchEvent(new CustomEvent('webglProgress', { detail: { progress } }));
        }
      },
      () => {
        // Non-fatal if GLB fetch is aborted during rapid navigation
      }
    );

    // ScrollTrigger Bezier Curve Flight (`#ether-stage` -> `#dsp-stage`)
    const mm = gsap.matchMedia();
    if (!reducedMotion) {
      mm.add('(min-width: 992px)', () => {
        const width = window.innerWidth;
        const modelStartScale = width >= 1280 ? 0.98 : 0.84;
        const modelEndX = width >= 1280 ? 1.18 : 0.68;

        modelContainer.position.set(0, .09, -.22);
        modelContainer.rotation.set(0.64, -0.26, -0.14);
        modelContainer.scale.setScalar(modelStartScale);

        const startPos = modelContainer.position.clone();
        const curve = new THREE.QuadraticBezierCurve3(
          startPos,
          new THREE.Vector3(-0.68, -0.46, 0.02),
          new THREE.Vector3(modelEndX, -0.54, 0.06)
        );

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: '#ether-stage',
            start: 'top top',
            end: '+=150%',
            scrub: true,
            invalidateOnRefresh: true,
          },
        });

        tl.to(
          scrollState,
          {
            t: 1,
            duration: 1,
            ease: 'power1.inOut',
            onUpdate: () => {
              const pos = curve.getPointAt(scrollState.t);
              modelContainer.position.copy(pos);
            },
          },
          0
        )
          .to(
            modelContainer.rotation,
            {
              x: 0.52,
              y: -0.44,
              z: 0.08,
              duration: 0.85,
              ease: 'power1.inOut',
            },
            0
          )
          .to(
            directionalLight.position,
            {
              x: -28,
              y: 14,
              z: 22,
              duration: 1,
              ease: 'none',
            },
            0
          );
      });

      mm.add('(max-width: 991px)', () => {
        const scale = window.innerWidth > 768 ? 0.86 : window.innerWidth > 600 ? 0.72 : 0.58;
        modelContainer.position.set(0, .085, -.25);
        modelContainer.rotation.set(0.66, -0.22, -0.1);
        modelContainer.scale.setScalar(scale);

        gsap
          .timeline({
            scrollTrigger: {
              trigger: '#ether-stage',
              start: 'top top',
              end: '+=150%',
              scrub: true,
            },
          })
          .to(
            scrollState,
            {
              t: 1,
              ease: 'none',
            },
            0
          )
          .to(
            modelContainer.rotation,
            {
              x: 0.54,
              y: 0.36,
              z: 0.06,
              ease: 'none',
            },
            0
          );
      });
    }

    if (reducedMotion) {
      modelContainer.position.set(0, .06, -.22);
      modelContainer.rotation.set(.68, -.2, -.09);
    }

    // Mouse Parallax via Camera Projection
    const rotYQuick = gsap.quickTo(innerTiltGroup.rotation, 'y', {
      duration: 0.85,
      ease: 'power2.out',
    });
    const rotZQuick = gsap.quickTo(innerTiltGroup.rotation, 'z', {
      duration: 0.85,
      ease: 'power2.out',
    });
    const rotXQuick = gsap.quickTo(innerTiltGroup.rotation, 'x', {
      duration: 0.85,
      ease: 'power2.out',
    });

    const projectedVec = new THREE.Vector3();
    const onMouseMove = (event: MouseEvent) => {
      if (!docVisible || contextLost || flightRef.current || !allowWarmup.current || window.innerWidth <= 1024) return;
      projectedVec.copy(modelContainer.position).project(camera);

      const mouseX = (event.clientX / window.innerWidth) * 2 - 1;
      const mouseY = -(event.clientY / window.innerHeight) * 2 + 1;

      const deltaX = mouseX - projectedVec.x;
      const deltaY = mouseY - projectedVec.y;
      const verticalDistance = Math.abs(deltaY);

      let verticalDampingFactor = 1;
      if (
        (projectedVec.y > 0 && deltaY < 0) ||
        (projectedVec.y <= 0 && deltaY > 0)
      ) {
        verticalDampingFactor = 1 / (1 + verticalDistance * 2);
      }

      const maxRotation = 0.18;
      const normalizedRotationY =
        Math.sign(deltaX) * Math.min(Math.abs(deltaX), 1) * maxRotation;
      const normalizedRotationZ =
        Math.sign(deltaY) *
        Math.min(Math.abs(deltaY), 1) *
        maxRotation *
        verticalDampingFactor;

      rotYQuick(normalizedRotationY);
      rotZQuick(normalizedRotationZ);
      rotXQuick(-deltaY * 0.12);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });

    const renderFrame = (nowMs: number) => {
      rafId = 0;
      if (disposed || contextLost || !renderer || !onScreen || !docVisible) return;
      if (slotDirty) {
        slotDirty = false;
        measureSlot();
      }

      const nowSec = nowMs * 0.001;
      const dt = Math.min(0.05, Math.max(0.001, nowSec - lastFrameSec));
      lastFrameSec = nowSec;

      const audio = getReactiveAudioState(nowSec);
      // Build the surface and compile its programs during normal playback, before the idle cut.
      if (!vinyl && audio.isPlaying && allowWarmup.current) {
        playbackSec += dt;
        if (playbackSec > 2) {
          vinyl = createVinylScene(renderer);
          void vinyl.prepare().catch(() => { /* An on-demand render can compile the programs. */ });
        }
      }
      const moving = allowWarmup.current;
      if (moving) lightTime += dt;
      const targetBass = moving && audio.isPlaying ? audio.bass : 0;
      smoothedBass += (targetBass - smoothedBass) * (1 - Math.exp(-dt * 6.2));
      const { pulse, time, tint, presence } = halo.uniforms;
      time.value = lightTime;
      pulse.value.x = smoothedBass;
      pulse.value.y += ((moving ? audio.mid : 0) - pulse.value.y) * (1 - Math.exp(-dt*5));
      pulse.value.z += ((moving ? audio.high : 0) - pulse.value.z) * (1 - Math.exp(-dt*4));
      tint.value.lerp(lightTargetColorRef.current, 1 - Math.exp(-dt*4));

      // Direct-drive motor torque: smooth ramp to 33⅓ RPM when playing, gentle showcase drift when paused
      const targetOmega = !moving
        ? 0
        : audio.isPlaying
          ? VINYL_33_RPM_RAD_S
          : IDLE_SHOWCASE_RAD_S;
      angularVelocity += (targetOmega - angularVelocity) * Math.min(1, dt * 3.8);
      spinAngle = (spinAngle - angularVelocity * dt) % (Math.PI * 2);

      for (let i = 0; i < spinningMeshes.length; i++) {
        spinningMeshes[i].rotation.y = spinAngle;
      }

      // Smoothly tint strobe dots, directional rim, and soundwave rings to active channel
      directionalLight.color.lerp(lightTargetColorRef.current, 0.06);
      strobePointLight.color.lerp(lightTargetColorRef.current, 0.08);
      strobePointLight.intensity = 1.15 + smoothedBass * 1.1;

      strobeEmitterMat.color.lerp(lightTargetColorRef.current, 0.08);
      strobeEmitterMat.emissive.lerp(lightTargetColorRef.current, 0.08);
      strobeEmitterMat.emissiveIntensity = 1.15 + smoothedBass * 1.45;

      champagneBrassMat.emissive.lerp(lightTargetColorRef.current, 0.06);
      champagneBrassMat.emissiveIntensity = 0.05 + smoothedBass * 0.14;

      soundwaveRingMat.color.lerp(lightTargetColorRef.current, 0.06);
      soundwaveRingMat.emissive.lerp(lightTargetColorRef.current, 0.06);
      soundwaveRingMat.opacity = 0.22 + smoothedBass * 0.28;

      // Keep the original deck and macro view in one context. During the overlap
      // the lens pass crossfades over the last part of the dive into the disc.
      const previous = travel;
      travel = THREE.MathUtils.clamp(travel + (flightRef.current ? dt / 1.65 : -dt / .74), 0, 1);
      const cover = THREE.MathUtils.smootherstep(travel, .45, .91);
      if (cover < 1) {
        const dock = THREE.MathUtils.smootherstep(travel, 0, .4);
        const zoomIn = THREE.MathUtils.smootherstep(travel, 0, .6);
        framing += (Number(focusedRef.current) - framing) * (reducedMotion ? 1 : 1 - Math.exp(-dt * 5.2));
        const full = Math.max(framing, zoomIn);
        // Place the platter in its reserved space without skewing its perspective.
        const leaving = THREE.MathUtils.smoothstep(window.scrollY / frameHeight, .08, .68);
        const anchor = (1 - full) * (1 - leaving);
        const stageScale = THREE.MathUtils.lerp(slotScale, .74, leaving);
        const fullScale = Math.min(1.47, 1.52 * frameWidth / frameHeight);
        modelContainer.scale.setScalar(THREE.MathUtils.lerp(stageScale, fullScale, full));
        camera.setViewOffset(frameWidth, frameHeight, slotX * anchor, slotY * anchor, frameWidth, frameHeight);
        container.style.opacity = String(1 - leaving * .86 * (1 - full));
        presence.value = (1 - zoomIn) * (1 - leaving * .88 * (1 - full));
        const start = frameWidth <= 760 ? .69 : .5;
        const assembled = Math.max(start + scrollState.t * (1 - start), dock, .39 + framing * .59);
        applyAssemblyState(assembled, lightTime, smoothedBass * (1 - dock));
        if (travel > 0 || previous > 0) {
          const zoom = THREE.MathUtils.smootherstep(travel, .08, .91);
          glbHolder.localToWorld(focusPoint.set(.26, .17, .53));
          camera.position.copy(origin).lerp(focusPoint, .83 * zoom);
          camera.lookAt(aim.set(0, 0, 0).lerp(focusPoint, zoom));
          camera.zoom = 1 + .8 * zoom;
          camera.updateProjectionMatrix();
        }
        renderer.render(scene, camera);
      }
      if (travel > 0) {
        vinyl ??= createVinylScene(renderer);
        vinyl.render(sourceRef.current, input, dt, cover, getPresenceRef.current?.());
      } else if (previous > 0) {
        vinyl?.rest();
      }

      if (!reducedMotion && (moving || travel > 0 || Math.abs(framing - Number(focusedRef.current)) > .001)) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const scheduleRender = () => {
      if (!rafId && !disposed && !contextLost && onScreen && docVisible) {
        lastFrameSec = performance.now() * 0.001;
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const onResize = () => {
      if (!renderer) return;
      measureSlot();
      const w = getWidth();
      const h = Math.max(1, getHeight());
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.setSize(w, h, false);
      scheduleRender();
    };

    let slotDirty = false;
    const refreshStill = () => {
      slotDirty = true;
      scheduleRender();
    };
    const modeChanges = new MutationObserver(refreshStill);
    if (container.parentElement) modeChanges.observe(container.parentElement, { attributes: true, attributeFilter: ['data-record-view'] });
    document.addEventListener('webglReady', refreshStill);
    window.addEventListener('scroll', refreshStill, { passive: true });
    wakeRenderer.current = scheduleRender;
    window.addEventListener('resize', onResize);


    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry?.isIntersecting ?? true;
        if (onScreen) {
          scheduleRender();
        } else if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0 }
    );
    io.observe(container);

    const onVisibility = () => {
      docVisible = !document.hidden;
      if (docVisible) {
        scheduleRender();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    scheduleRender();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', onResize);
      layout.disconnect();
      modeChanges.disconnect();
      document.removeEventListener('webglReady', refreshStill);
      wakeRenderer.current = null;
      window.removeEventListener('scroll', refreshStill);
      container.style.opacity = '';
      delete container.dataset.ready;
      document.removeEventListener('visibilitychange', onVisibility);
      io.disconnect();
      mm.revert();

      rotXQuick.tween.kill();
      rotYQuick.tween.kill();
      rotZQuick.tween.kill();
      const geometries = new Set(disposableGeometries);
      const materials = new Set<THREE.Material>();
      const textures = new Set(disposableTextures);
      collectMeshResources(scene, geometries, materials, textures);
      disposableMaterials.forEach((material) => materials.add(material));
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      textures.forEach((texture) => texture.dispose());
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      vinyl?.dispose();
      renderer.dispose();
      releaseContext();
    };
  }, [active, reducedMotion, input]);

  return (
    <>
      <div ref={containerRef} className="webgl3d-container" aria-hidden="true">
        <canvas key={String(active)} ref={canvasRef} className="webgl3d" />
      </div>
      {immersive && available && (
        <VinylPlayground input={input} channelId={channelId} onChannel={onChannel} onExit={onExit}
          playing={playing} onTogglePlay={onTogglePlay} backLabel={backLabel}
          automatic={automatic} onToggleAutomatic={onToggleAutomatic} />
      )}
    </>
  );
};
