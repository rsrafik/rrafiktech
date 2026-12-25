import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  ATMOSPHERE_FRAG,
  BILLBOARD_VERT,
  CORONA_FRAG,
  DUST_FRAG,
  DUST_VERT,
  HALO_FRAG,
  LOOP_FRAG,
  LOOP_VERT,
  NEBULA_FRAG,
  NEBULA_VERT,
  PLANET_FRAG,
  PLANET_VERT,
  RING_FRAG,
  STAR_FRAG,
  STAR_VERT,
  SUN_FRAG,
  SUN_REGION_COUNT,
  SUN_SPOT_COUNT,
  WARP_FRAG,
  WARP_VERT,
  WORLD_VERT,
} from "./shaders";
// Landscapes from Poly Haven (polyhaven.com), CC0: kiara_1_dawn and goegap, cut
// from the 16k panoramas to the half-turn around the view and the band of sky
// and ground the windscreen can show.
import panoTerran from "../../../assets/pano-terran.jpg";
import panoDesert from "../../../assets/pano-desert.jpg";
// Port Charcot, Antarctica: "Port-charcot 20241228 130716728.PANO.jpg" by
// Bangerth, Wikimedia Commons, CC BY 4.0. Cut to the stretch between the two
// groups of visitors, with a ship and the people on the far shore painted out.
import panoIce from "../../../assets/pano-ice.jpg";
// Moodies Well, South Africa, at dawn: "Moodies Well" by Jenelle van Heerden, Poly Haven, CC0.
// The seaward half of the 16k panorama, from 15 degrees below the horizon to 50 above.
import panoOcean from "../../../assets/pano-ocean.jpg";
import photoBarren from "../../../assets/surface-barren.jpg";
// Whole-surface maps wrapped around the planets in the galaxy view. From the
// Solar System Scope texture library (solarsystemscope.com/textures), based on
// NASA imagery, CC BY 4.0: the site must carry a credit to Solar System Scope.
import mapIce from "../../../assets/map-ice.jpg";
import mapDesert from "../../../assets/map-desert.jpg";
import mapBarren from "../../../assets/map-barren.jpg";
import mapRing from "../../../assets/map-ring.png";
import mapJupiter from "../../../assets/map-jupiter.jpg";
import {
  SURFACE_BAKE_FRAG,
  SURFACE_PANO_FRAG,
  SURFACE_PANO_VERT,
  SURFACE_PHOTO_FRAG,
  SURFACE_SHOW_FRAG,
  SURFACE_VERT,
} from "./surface";
import { VIRGO_LINES, VIRGO_STARS, virgoPlane } from "./virgo";

export type Phase = "loading" | "overview" | "jumpIn" | "landed" | "jumpOut";

export const SUN_ID = "sun";

export interface WorldSpec {
  id: string;
  name: string;
  placeholder: boolean;
  /** which project planet to use (an index into PROJECT_STYLES); its orbit number when left out */
  style?: number;
}

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  worlds: WorldSpec[];
  reducedMotion: boolean;
  onLoad(progress: number, stage: string): void;
  onPhase(phase: Phase, worldId: string | null): void;
  onHover(worldId: string | null): void;
  /**
   * The view from the parked ship has changed (its picture came in late, or was drawn
   * again): the upper middle of it, where the centre pane looks out, as RGBA pixels.
   */
  onSky?(pixels: Uint8Array): void;
}

export interface EngineDom {
  labels: Map<string, HTMLElement>;
  virgo: HTMLElement | null;
  flash: HTMLElement | null;
}

interface Style {
  kind: string;
  type: 0 | 1 | 2 | 3;
  radius: number;
  tilt: number;
  spin: number;
  colors: string[];
  atm: string;
  atmStrength: number;
  shell: number;
  params: [number, number, number, number];
  storm?: number;
  ring?: { inner: number; outer: number; colA: string; colB: string; map?: string };
  /** an image of the whole surface, wrapped around the planet when seen from space */
  map?: string;
  /** a giant planet: its cloud belts are drawn in full detail once the ship is down over them */
  deck?: boolean;
  accent: string;
  /** landing camera: height above the surface as a fraction of the radius */
  altitude: number;
  /** a photograph to show through the windscreen after landing, in place of the rendered view */
  surfacePhoto?: SurfacePhoto;
}

interface SurfacePhoto {
  src: string;
  /** how far down the picture (0 to 1) its subject sits */
  focus: number;
  /**
   * Cuts the picture's own sky out so the live one, with the galaxy, shows
   * behind the land: the kind of sky it has, and how far down the picture
   * (0 to 1) that sky can reach.
   */
  sky?: { key: "white" | "black"; until: number };
  /** the brightest the picture may get, 0 to 1; lower for daylight scenes. 0.9 when left out. */
  peak?: number;
  /**
   * Set when the picture is a panorama, shown as the ship's surroundings: how
   * far along it (0 to 1) the ship faces, the elevation in degrees of its
   * bottom and top edges, and how much of a full turn it covers. With `water`,
   * only its sky is shown: below the horizon the sea is drawn live, and moves.
   */
  pano?: { heading: number; band: [number, number]; span: number; water?: boolean };
}

// A photograph of real ground: NASA, Apollo 17 lunar surface panorama (jsc2004e52776).
const PHOTO_TERRAN: SurfacePhoto = { src: panoTerran, focus: 0.5, peak: 0.78, pano: { heading: 0.5, band: [-15, 50], span: 0.5 } };
const PHOTO_DESERT: SurfacePhoto = { src: panoDesert, focus: 0.3, peak: 0.85, pano: { heading: 0.5, band: [-15, 50], span: 0.5 } };
// A 108-degree stretch, shown a little wider than it was shot so that one
// pixel of it lands on about one pixel of a sharp screen.
const PHOTO_ICE: SurfacePhoto = { src: panoIce, focus: 0.5, peak: 0.8, pano: { heading: 0.52, band: [-22.4, 21.6], span: 0.3 } };
// faces a little left of the middle, which keeps the far headland out of the window
const PHOTO_OCEAN: SurfacePhoto = { src: panoOcean, focus: 0.5, peak: 0.85, pano: { heading: 0.4, band: [-15, 50], span: 0.5, water: true } };
const PHOTO_BARREN: SurfacePhoto = { src: photoBarren, focus: 0.3, sky: { key: "black", until: 0.34 }, peak: 0.82 };

/** The windscreen is roughly this much of the screen's height, from the top. */
const WINDOW_FRAC = 0.62;

const PROJECT_STYLES: Style[] = [
  {
    kind: "Terran world",
    type: 0,
    radius: 2.4,
    tilt: 0.41,
    spin: 0.05,
    colors: ["#35602a", "#9a8250", "#6a5e55", "#2b82b5", "#000000"],
    atm: "#5aa2ff",
    atmStrength: 1,
    shell: 1.07,
    params: [0.02, 0, 0, 0],
    accent: "#8cc4ff",
    altitude: 0.035,
    surfacePhoto: PHOTO_TERRAN,
  },
  {
    kind: "Ringed gas giant",
    type: 1,
    radius: 4.0,
    tilt: 0.47,
    spin: 0.09,
    colors: ["#73553a", "#c4a271", "#e3cfa3", "#f1e4c6", "#b04f38"],
    atm: "#ffd9a0",
    atmStrength: 0.55,
    shell: 1.05,
    params: [9, 1.3, 0.3, 0],
    storm: 0.17,
    ring: { inner: 1.35, outer: 2.2, colA: "#dccaa6", "colB": "#8d785c", map: mapRing },
    map: mapJupiter,
    deck: true,
    accent: "#ffd08c",
    altitude: 0.06,
  },
  {
    kind: "Volcanic world",
    type: 3,
    radius: 2.0,
    tilt: 0.2,
    spin: 0.04,
    colors: ["#1a1615", "#3b2e29", "#ff3b0a", "#ffc15a", "#000000"],
    atm: "#ff5a2a",
    atmStrength: 0.6,
    shell: 1.06,
    params: [0, 0, 0, 0],
    accent: "#ff9468",
    altitude: 0.035,
  },
  {
    kind: "Ice giant",
    type: 1,
    radius: 3.3,
    tilt: 0.5,
    spin: 0.07,
    // deep azure with faint bands; the last colour is the dark storm
    colors: ["#143f8f", "#1f5db8", "#3a84d8", "#79b4ee", "#0a2358"],
    atm: "#58a6ff",
    atmStrength: 0.6,
    shell: 1.06,
    // the fourth value marks it as an ice giant for the shader
    params: [4, 0.5, 0.1, 1],
    storm: 0.17,
    accent: "#93e8ff",
    altitude: 0.06,
    map: mapIce,
    surfacePhoto: PHOTO_ICE,
  },
  {
    kind: "Desert world",
    type: 2,
    radius: 2.1,
    tilt: 0.44,
    spin: 0.05,
    colors: ["#96482a", "#c58657", "#472a21", "#000000", "#000000"],
    atm: "#ffb27a",
    atmStrength: 0.45,
    shell: 1.05,
    params: [0.5, 1, 1, 0],
    accent: "#ffad7a",
    altitude: 0.035,
    surfacePhoto: PHOTO_DESERT,
    map: mapDesert,
  },
  {
    kind: "Ocean world",
    type: 0,
    radius: 2.5,
    tilt: 0.36,
    spin: 0.05,
    // island rock, the turquoise of the reef shallows, sand, and the open sea
    colors: ["#7d7460", "#2fc4b6", "#dccfa6", "#0f5f96", "#000000"],
    atm: "#62d2e6",
    atmStrength: 1,
    shell: 1.07,
    // the first value is the sea level, high enough to drown all but a few island
    // chains; the last marks it for the shader as a world with no continents
    params: [0.3, 0, 0, 1],
    accent: "#7fd8f2",
    altitude: 0.035,
    surfacePhoto: PHOTO_OCEAN,
  },
];

// Placeholder planets: airless grey rock. No atmosphere, no halo, nothing that glows.
const PLACEHOLDER_STYLES: Style[] = [
  {
    kind: "Barren rock",
    type: 2,
    radius: 1.5,
    tilt: 0.1,
    spin: 0.03,
    colors: ["#55555a", "#74747a", "#2c2c31", "#000000", "#000000"],
    atm: "#000000",
    atmStrength: 0,
    shell: 1.03,
    params: [1.2, 0.6, 0, 0],
    accent: "#7d8794",
    altitude: 0.04,
    surfacePhoto: PHOTO_BARREN,
    map: mapBarren,
  },
  {
    kind: "Barren rock",
    type: 2,
    radius: 1.9,
    tilt: 0.3,
    spin: 0.025,
    colors: ["#4f4a45", "#6d665e", "#292623", "#000000", "#000000"],
    atm: "#000000",
    atmStrength: 0,
    shell: 1.03,
    params: [1.0, 0.9, 0, 0],
    accent: "#7d8794",
    altitude: 0.04,
    surfacePhoto: PHOTO_BARREN,
    map: mapBarren,
  },
  {
    kind: "Barren rock",
    type: 2,
    radius: 1.3,
    tilt: 0.05,
    spin: 0.035,
    colors: ["#45484d", "#63676d", "#24262a", "#000000", "#000000"],
    atm: "#000000",
    atmStrength: 0,
    shell: 1.03,
    params: [1.4, 0.4, 0, 0],
    accent: "#7d8794",
    altitude: 0.04,
    surfacePhoto: PHOTO_BARREN,
    map: mapBarren,
  },
];

const SUN_R = 5.5;
// how far the corona's card reaches, in star radii
const CORONA_SIZE = 3;
// Brightness of the surface and of the corona. The surface is kept low enough
// that its detail survives tone mapping and only its hottest patches bloom.
const SUN_GLOW = 1.3;
const CORONA_GLOW = 1.0;
// A ship cannot put down on a star. It holds station this far above the surface,
// as a fraction of the radius: clear of the tallest loops, close enough to see the granulation.
const SUN_ALTITUDE = 0.5;
// how much of the outer corona is left to see from there
const SUN_OUTER_NEAR = 0.12;
// Sunspot groups, by latitude and longitude in degrees. As on the Sun they keep
// to two belts either side of the equator, and each is a pair: a large leading
// spot and a smaller one trailing it, with magnetic loops arching between them.
const SUN_GROUPS = [
  { lat: 17, lon: 18, size: 1 },
  { lat: -22, lon: 74, size: 0.8 },
  { lat: 28, lon: 131, size: 0.7 },
  { lat: -13, lon: 196, size: 1.1 },
  { lat: 11, lon: 255, size: 0.75 },
  { lat: -27, lon: 318, size: 0.9 },
];
const ORBIT_0 = 18;
const ORBIT_STEP = 11;
const SKY_R = 1500;
const TAU = Math.PI * 2;
// Landing-site terrain is built in its own units so it looks the same on any planet.
const SITE = 2.4;
/** the camera's field of view, in degrees, once the ship is parked */
const LANDED_FOV = 50;
const SITE_PAD = 0.004;
const SITE_EYE = 0.0022;
const NEAR = 0.03;

/** What the UI needs to know about a planet before the scene exists. */
export function worldLook(index: number, placeholder: boolean, placeholderIndex = 0, style?: number) {
  const s = placeholder
    ? PLACEHOLDER_STYLES[placeholderIndex % PLACEHOLDER_STYLES.length]
    : PROJECT_STYLES[(style ?? index) % PROJECT_STYLES.length];
  // the light that reaches a ship on the ground: the atmosphere's colour, or plain sunlight where there is no air
  const sky = s.atm === "#000000" ? "#cfd6dc" : s.atm;
  return { kind: s.kind, accent: s.accent, sky, deck: !!s.deck, orbitAu: (ORBIT_0 + index * ORBIT_STEP) / ORBIT_0 };
}

interface World {
  spec: WorldSpec;
  style: Style;
  index: number;
  orbitR: number;
  angle: number;
  speed: number;
  center: THREE.Vector3;
  group: THREE.Group;
  mesh: THREE.Mesh;
  halo: THREE.Mesh | null;
  haloMat: THREE.ShaderMaterial | null;
  orbit: Line2;
  orbitMat: LineMaterial;
  orbitOpacity: number;
  appear: number;
  spinRate: number;
  uRadius: { value: number };
  uRing: { value: THREE.Vector4 };
  uInner: { value: number };
  uOuter: { value: number };
}

/** Where a jump is headed: a planet, or the star (which has no World of its own). */
interface Body {
  world: World | null;
  center: THREE.Vector3;
  radius: number;
}

type Flight =
  | { kind: "jumpIn"; t: number; body: Body; p0: THREE.Vector3; q0: THREE.Quaternion; cut: boolean }
  | { kind: "jumpOut"; t: number; p0: THREE.Vector3; q0: THREE.Quaternion; cut: boolean; from: THREE.Vector3; lift: number }
  | {
      kind: "fly";
      t: number;
      duration: number;
      p0: THREE.Vector3;
      q0: THREE.Quaternion;
      p1: THREE.Vector3;
      target: THREE.Vector3;
      done: () => void;
    };

// extra render layers used only to draw the glow mask
const MASK_PLANET_LAYER = 1;
const MASK_SUN_LAYER = 2;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t: number) => t * t * t;
const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeOutBack = (t: number) => {
  const c = 1.4;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The sky reading is taken from a copy of the frame this many pixels across and down. */
const SKY_W = 32;
const SKY_H = 18;

/**
 * Draws the scene. Smooth edges need a multisampled buffer, and one of those is
 * costly to come back to: each later pass that draws into it makes the graphics
 * card load and resolve four samples of every pixel all over again. So the scene
 * has a multisampled buffer to itself, drawn into once a frame, and the result is
 * copied, texel for texel, to the plain buffer that the glow and the output use.
 */
class ScenePass extends Pass {
  private quad: FullScreenQuad;

  constructor(
    private scene: THREE.Scene,
    private camera: THREE.Camera,
    readonly target: THREE.WebGLRenderTarget,
  ) {
    super();
    this.needsSwap = false;
    this.quad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: target.texture } },
        vertexShader: /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tDiffuse;
          void main() { gl_FragColor = texelFetch(tDiffuse, ivec2(gl_FragCoord.xy), 0); }`,
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );
  }

  setSize(width: number, height: number) {
    this.target.setSize(width, height);
  }

  render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(readBuffer);
    renderer.clear();
    this.quad.render(renderer);
    renderer.autoClear = autoClear;
  }

  dispose() {
    this.target.dispose();
    (this.quad.material as THREE.Material).dispose();
    this.quad.dispose();
  }
}

export class GalaxyEngine {
  dom: EngineDom = { labels: new Map(), virgo: null, flash: null };

  private opts: EngineOptions;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer;
  private scenePass: ScenePass;
  private output: OutputPass;
  private bloom: UnrealBloomPass;
  // The cockpit's lighting takes its colour from the sky outside. Reading the
  // canvas back for that makes the page wait on the graphics card, so the
  // finished frame is drawn once more into a buffer of a few pixels, and those
  // are fetched without waiting.
  private skyTarget = new THREE.WebGLRenderTarget(SKY_W, SKY_H, { depthBuffer: false });
  /** the parked view is not the one the sky was last read from */
  private skyStale = false;
  /** While set, the flash is held at full white: what is behind it is still being made ready. */
  private revealHold = 0;
  private skyPreviewDue: ((pixels: Uint8Array | null) => void) | null = null;
  private settledSky: Promise<Uint8Array | null> | null = null;
  // Bloom is a screen-wide glow with no idea of depth, so the sun's glow used
  // to spread across any planet near it on screen. This mask marks the pixels
  // where a planet is the nearest thing, and the glow is held back there.
  private glowMask!: THREE.WebGLRenderTarget;
  private glowMaskAmount = { value: 1 };
  private maskPlanetMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  private maskSunMat = new THREE.MeshBasicMaterial({ colorWrite: false });
  private cubeRT: THREE.WebGLCubeRenderTarget | null = null;

  private worlds: World[] = [];
  private outerOrbit = ORBIT_0;
  private sun!: THREE.Mesh;
  private sunMat!: THREE.ShaderMaterial;
  private corona!: THREE.Mesh;
  private coronaMat!: THREE.ShaderMaterial;
  private loopMat!: THREE.ShaderMaterial;
  private sunHalo!: THREE.Mesh;
  private sunHaloMat!: THREE.ShaderMaterial;
  private sky = new THREE.Group();
  private starMat!: THREE.ShaderMaterial;
  private virgoStarMat!: THREE.ShaderMaterial;
  private virgoLines!: LineSegments2;
  private virgoSegments = 0;
  private virgoAnchor = new THREE.Vector3();
  private dust!: THREE.Points;
  private dustMat!: THREE.ShaderMaterial;
  private warp!: THREE.Mesh;
  private warpMat!: THREE.ShaderMaterial;
  private warpTravel = 0;
  private warpSpeed = 0;
  private surface!: THREE.Mesh;
  private surfaceMats = new Map<string, THREE.ShaderMaterial>();
  private surfaceTarget!: THREE.WebGLRenderTarget;
  private uSurfaceDrop = { value: 0 };
  private surfaceShowMat!: THREE.ShaderMaterial;
  private surfacePhotoMat!: THREE.ShaderMaterial;
  private surfacePanoMat!: THREE.ShaderMaterial;
  // the giant planet the ship is holding station over, if any
  private deckWorld: World | null = null;
  // true while the ship holds station over the star
  private overSun = false;
  // the pane of glass in the console that looks down on a giant's cloud
  private porthole: HTMLCanvasElement | null = null;
  private portholeCtx: CanvasRenderingContext2D | null = null;
  private portholeBox: { x: number; y: number; w: number; h: number } | null = null;
  // The parked view's projection. The live camera is still easing out of the
  // jump while the picture renders a strip at a time, and strips rendered at
  // different zooms would not line up.
  private bakeProjInv = new THREE.Matrix4();
  // while landed in a panorama the view follows the pointer a little, like a turn of the head
  private lookTarget = new THREE.Vector2();
  private onLook = (e: PointerEvent) => {
    this.lookTarget.set(
      THREE.MathUtils.clamp((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, -1, 1) * THREE.MathUtils.degToRad(14),
      THREE.MathUtils.clamp(1 - (e.clientY / Math.max(1, window.innerHeight)) * 2, -1, 1) * THREE.MathUtils.degToRad(3.5),
    );
  };
  private photos = new Map<string, THREE.Texture>();
  // surface maps, and a 1x1 stand-in the shaders sample until one has loaded
  private maps = new Map<string, THREE.Texture>();
  private blankTex = (() => {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  })();
  private photo: { tex: THREE.Texture; focus: number; pano: boolean } | null = null;
  /** the planet whose photograph should be on show as soon as it has arrived */
  private photoWanted: World | null = null;
  private photoLoading = new Set<string>();
  private bakeScene = new THREE.Scene();
  private bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private bakeQuad!: THREE.Mesh;
  /** the landscape still being rendered into its texture, a strip per frame */
  private bake: { mat: THREE.ShaderMaterial; row: number } | null = null;
  private hazeTarget = 1;
  landingYaw = 130;

  private uTime = { value: 0 };
  private sunPos = new THREE.Vector3(0, 0, 0);

  private phase: Phase = "loading";
  private activeId: string | null = null;
  private flight: Flight | null = null;
  private saved = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  private orbitRate = 1;
  private introT = 0;
  private introSpeed = 1;
  private lastPct = -1;
  private lastStage = "";
  private hoverId: string | null = null;
  private pointer = { x: 0, y: 0, downX: 0, downY: 0, downT: 0, inside: false };
  private raycaster = new THREE.Raycaster();
  private raf = 0;
  private last = 0;
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private resizeObserver: ResizeObserver;
  private disposed = false;
  private landedQuat = new THREE.Quaternion();
  private landedPos = new THREE.Vector3();

  constructor(opts: EngineOptions) {
    this.opts = opts;
    const canvas = opts.canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x000000, 1);

    const parent = canvas.parentElement!;
    this.width = Math.max(1, parent.clientWidth);
    this.height = Math.max(1, parent.clientHeight);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);

    this.camera = new THREE.PerspectiveCamera(45, this.width / this.height, NEAR, 6000);
    this.scene.add(this.camera);

    this.outerOrbit = ORBIT_0 + ORBIT_STEP * (opts.worlds.length - 1);

    this.buildSky();
    this.buildDust();
    this.buildSun();
    this.buildWorlds();
    this.buildWarp();
    this.buildSurface();

    // Only the scene's own buffer is multisampled (see ScenePass); the pair the
    // composer works in, where the glow is added, are plain.
    const bufferW = this.width * this.pixelRatio;
    const bufferH = this.height * this.pixelRatio;
    const sceneTarget = new THREE.WebGLRenderTarget(bufferW, bufferH, { type: THREE.HalfFloatType, samples: 4 });
    const target = new THREE.WebGLRenderTarget(bufferW, bufferH, { type: THREE.HalfFloatType, depthBuffer: false });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);
    this.scenePass = new ScenePass(this.scene, this.camera, sceneTarget);
    this.composer.addPass(this.scenePass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.3, 0.42, 1.0);
    this.composer.addPass(this.bloom);
    this.glowMask = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
    this.sizeGlowMask();
    const blend = this.bloom.blendMaterial;
    blend.uniforms.tMask = { value: this.glowMask.texture };
    blend.uniforms.uMask = this.glowMaskAmount;
    blend.fragmentShader = /* glsl */ `
      uniform float opacity;
      uniform sampler2D tDiffuse;
      uniform sampler2D tMask;
      uniform float uMask;
      varying vec2 vUv;
      void main() {
        float keep = mix(1.0, texture2D(tMask, vUv).r, uMask);
        gl_FragColor = opacity * texture2D(tDiffuse, vUv) * keep;
      }`;
    blend.needsUpdate = true;
    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enabled = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.6;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 460;
    this.controls.zoomToCursor = true;

    this.placeIntroCamera(0);

    window.addEventListener("pointermove", this.onLook);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointerleave", this.onPointerLeave);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(parent);

    this.prewarm();
  }

  /**
   * Builds every shader before the first frame. A program is built for the kind
   * of buffer it draws into, so this is done with the scene's buffer in place.
   * Compiled against the canvas, each would be built a second time on first use,
   * which for the hyperspace streaks and the landscape means mid-flight.
   */
  private prewarm() {
    const r = this.renderer;
    r.setRenderTarget(this.scenePass.target);
    r.compile(this.scene, this.camera);
    // the landscape wears one of three materials, and only one of them is in the scene
    const spare = new THREE.Scene();
    for (const mat of [this.surfacePhotoMat, this.surfacePanoMat]) spare.add(new THREE.Mesh(this.surface.geometry, mat));
    r.compile(spare, this.camera, this.scene);
    // the sky reading draws the output shader into a buffer, which is a variant of its own
    this.output.renderToScreen = false;
    this.output.render(r, this.skyTarget, this.composer.readBuffer, 0, false);
    this.output.renderToScreen = true;
    r.setRenderTarget(null);
  }

  /**
   * The upper middle of the view, where the centre pane looks out, as the screen
   * will show it once the ship has settled after the jump in progress: RGBA
   * pixels. It is read on the frame the ship arrives, while the flash still has
   * the screen white, so the cockpit's lighting can be the right colour before
   * any of it is seen. Null if no landing is under way, or it could not be read.
   *
   * Fetching pixels back makes the page wait for the graphics card to catch up,
   * a few frames' worth. So it is done here, where the wait cannot be seen, and
   * again only if the parked view itself changes (see onSky).
   */
  landingSky(): Promise<Uint8Array | null> {
    return this.settledSky ?? Promise.resolve(null);
  }

  /**
   * The cockpit is ready to be seen: lets the flash go. Until this is called the
   * arrival holds at full white (for a little over half a second at most), so
   * that whatever the page still has to draw is drawn behind it, and the fade
   * that follows is not held up.
   */
  revealReady() {
    this.revealHold = 0;
  }

  /** Draws the frame the jump is easing towards, off screen, and reads the sky from it. */
  private previewSky(done: (pixels: Uint8Array | null) => void) {
    const cam = this.camera;
    const fov = cam.fov;
    const quat = cam.quaternion.clone();
    const warp = this.warp.visible;
    const haze = this.dustMat.uniforms.uHaze;
    const scale = this.dustMat.uniforms.uScale;
    const was = { haze: haze.value, scale: scale.value, mask: this.glowMaskAmount.value };
    // no streaks, no jolt, the parked field of view, and the glow and haze as they end up
    cam.fov = LANDED_FOV;
    cam.updateProjectionMatrix();
    cam.quaternion.copy(this.landedQuat);
    this.warp.visible = false;
    haze.value = this.hazeTarget;
    scale.value = this.height / (2 * Math.tan(THREE.MathUtils.degToRad(LANDED_FOV / 2)));
    this.glowMaskAmount.value = 0;
    const r = this.renderer;
    const read = this.composer.readBuffer;
    const write = this.composer.writeBuffer;
    this.scenePass.render(r, write, read);
    this.bloom.render(r, write, read, 0, false);
    this.captureSky(read, [done]);
    cam.fov = fov;
    cam.updateProjectionMatrix();
    cam.quaternion.copy(quat);
    this.warp.visible = warp;
    haze.value = was.haze;
    scale.value = was.scale;
    this.glowMaskAmount.value = was.mask;
  }

  private captureSky(shown: THREE.WebGLRenderTarget, waiting: ((pixels: Uint8Array | null) => void)[]) {
    const r = this.renderer;
    // tone-mapped exactly as the screen is, onto a picture of the whole view a few pixels across
    this.output.renderToScreen = false;
    this.output.render(r, this.skyTarget, shown, 0, false);
    this.output.renderToScreen = true;
    r.setRenderTarget(null);
    const x = Math.round(SKY_W * 0.2);
    const w = Math.round(SKY_W * 0.6);
    const top = Math.round(SKY_H * 0.08);
    const h = Math.round(SKY_H * 0.26);
    const pixels = new Uint8Array(w * h * 4);
    r.readRenderTargetPixelsAsync(this.skyTarget, x, SKY_H - top - h, w, h, pixels).then(
      () => waiting.forEach((done) => done(pixels)),
      () => waiting.forEach((done) => done(null)),
    );
  }

  start() {
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  skipIntro() {
    if (this.phase === "loading") this.introSpeed = 9;
  }

  /** Jump to a planet and touch down on it, or to the star and hold station over it. */
  landOn(id: string) {
    if (this.phase !== "overview" || this.flight) return;
    const world = id === SUN_ID ? null : this.worlds.find((w) => w.spec.id === id);
    if (world === undefined) return;
    this.saveView();
    this.controls.enabled = false;
    this.setHover(null);
    this.activeId = id;
    this.settledSky = null;
    if (world) this.loadPhoto(world);
    this.flight = {
      kind: "jumpIn",
      t: 0,
      body: world ? { world, center: world.center, radius: world.style.radius } : { world: null, center: this.sunPos, radius: SUN_R },
      p0: this.camera.position.clone(),
      q0: this.camera.quaternion.clone(),
      cut: false,
    };
    this.setPhase("jumpIn");
  }

  depart() {
    if (this.phase !== "landed" || this.flight) return;
    if (!this.overSun && !this.worlds.some((w) => w.spec.id === this.activeId)) return;
    this.flight = {
      kind: "jumpOut",
      t: 0,
      p0: this.camera.position.clone(),
      q0: this.camera.quaternion.clone(),
      cut: false,
      from: new THREE.Vector3(),
      // over the star the nose points well down at it, and has further to come up to clear the limb
      lift: this.overSun ? 62 : 34,
    };
    this.setPhase("jumpOut");
  }

  resetView() {
    if (this.phase !== "overview" || this.flight) return;
    this.controls.enabled = false;
    const home = this.homePose();
    this.flyTo(home.pos, home.target, 1.3, () => {
      this.saved.pos.copy(home.pos);
      this.saved.target.copy(home.target);
      this.returnToOverview();
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    const canvas = this.opts.canvas;
    window.removeEventListener("pointermove", this.onLook);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    canvas.style.cursor = "";
    this.controls.dispose();
    this.scene.traverse((obj) => {
      const o = obj as THREE.Mesh;
      if (o.geometry) o.geometry.dispose();
      const m = o.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else if (m) m.dispose();
    });
    this.cubeRT?.dispose();
    this.surfaceTarget.dispose();
    this.bakeQuad.geometry.dispose();
    for (const m of this.surfaceMats.values()) m.dispose();
    for (const t of this.photos.values()) t.dispose();
    for (const t of this.maps.values()) t.dispose();
    this.blankTex.dispose();
    this.surfacePhotoMat.dispose();
    this.surfacePanoMat.dispose();
    this.surfaceShowMat.dispose();
    this.composer.dispose();
    this.scenePass.dispose();
    this.skyTarget.dispose();
    this.skyPreviewDue?.(null);
    this.glowMask.dispose();
    this.maskPlanetMat.dispose();
    this.maskSunMat.dispose();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- building

  private buildSky() {
    // The faint band of the home galaxy and a few nebulae are baked once into a
    // cube map; the stars stay as live points so they remain pin-sharp.
    const bakeScene = new THREE.Scene();
    const nebula = new THREE.Mesh(
      new THREE.SphereGeometry(10, 48, 24),
      new THREE.ShaderMaterial({
        vertexShader: NEBULA_VERT,
        fragmentShader: NEBULA_FRAG,
        side: THREE.BackSide,
        uniforms: { uBandNormal: { value: new THREE.Vector3(0.34, 0.3, -0.89).normalize() } },
      }),
    );
    bakeScene.add(nebula);
    const size = Math.min(1024, this.renderer.capabilities.maxCubemapSize);
    this.cubeRT = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    const cubeCam = new THREE.CubeCamera(0.1, 100, this.cubeRT);
    cubeCam.update(this.renderer, bakeScene);
    nebula.geometry.dispose();
    (nebula.material as THREE.Material).dispose();
    this.scene.background = this.cubeRT.texture;

    // Where Virgo sits: up and to the right of the galaxy as first framed.
    const home = this.homePose();
    const forward = home.target.clone().sub(home.pos).normalize();
    const camRight = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const camUp = new THREE.Vector3().crossVectors(camRight, forward).normalize();
    const portrait = this.width / this.height < 0.9;
    const alpha = THREE.MathUtils.degToRad(portrait ? 15.5 : 13);
    const beta = THREE.MathUtils.degToRad(portrait ? 0 : 6);
    const virgoScale = portrait ? 0.2 : 0.42;
    const D = forward
      .clone()
      .addScaledVector(camUp, Math.tan(alpha))
      .addScaledVector(camRight, Math.tan(beta))
      .normalize();
    const vRight = new THREE.Vector3().crossVectors(D, new THREE.Vector3(0, 1, 0)).normalize();
    const vUp = new THREE.Vector3().crossVectors(vRight, D).normalize();
    // East is to the left when you look at the sky from inside it.
    const skyPoint = (x: number, y: number) =>
      D.clone()
        .addScaledVector(vRight, -x * virgoScale)
        .addScaledVector(vUp, y * virgoScale)
        .normalize()
        .multiplyScalar(SKY_R);

    const rand = mulberry32(20261223);
    const count = 7500;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phase = new Float32Array(count);
    const appear = new Float32Array(count).fill(-1);
    const temps: [number, number, number][] = [
      [0.68, 0.78, 1.0],
      [0.86, 0.91, 1.0],
      [1.0, 0.98, 0.95],
      [1.0, 0.92, 0.75],
      [1.0, 0.78, 0.55],
      [1.0, 0.6, 0.42],
    ];
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const z = rand() * 2 - 1;
      const a = rand() * TAU;
      const r = Math.sqrt(1 - z * z);
      v.set(r * Math.cos(a), z, r * Math.sin(a));
      let bright = 0.35 + Math.pow(rand(), 4) * 1.6;
      let size = 1.1 + Math.pow(rand(), 7) * 3.2 + rand() * 0.7;
      // keep the field around Virgo quiet so the figure reads
      if (v.dot(D) > Math.cos(virgoScale * 0.62)) {
        bright = Math.min(bright, 0.5);
        size = Math.min(size, 1.5);
      }
      const t = temps[Math.min(temps.length - 1, Math.floor(Math.pow(rand(), 0.8) * temps.length))];
      pos.set([v.x * SKY_R, v.y * SKY_R, v.z * SKY_R], i * 3);
      col.set([t[0] * bright, t[1] * bright, t[2] * bright], i * 3);
      sizes[i] = size;
      phase[i] = rand() * 10;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    starGeo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    starGeo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
    starGeo.setAttribute("aAppear", new THREE.BufferAttribute(appear, 1));
    const starUniforms = () => ({
      uTime: this.uTime,
      uPixelRatio: { value: this.pixelRatio },
      uFade: { value: 0 },
      uReveal: { value: 0 },
    });
    this.starMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      uniforms: starUniforms(),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    const stars = new THREE.Points(starGeo, this.starMat);
    stars.frustumCulled = false;
    this.sky.add(stars);

    // Virgo itself
    const n = VIRGO_STARS.length;
    const vPos = new Float32Array(n * 3);
    const vCol = new Float32Array(n * 3);
    const vSize = new Float32Array(n);
    const vPhase = new Float32Array(n);
    const vAppear = new Float32Array(n).fill(2);
    const byId = new Map<string, THREE.Vector3>();
    VIRGO_STARS.forEach((s, i) => {
      const p = virgoPlane(s);
      const w = skyPoint(p.x, p.y);
      byId.set(s.id, w);
      vPos.set([w.x, w.y, w.z], i * 3);
      vCol.set([s.color[0] * 1.5, s.color[1] * 1.5, s.color[2] * 1.5], i * 3);
      vSize[i] = 4.6 + (4.6 - s.mag) * 1.9;
      vPhase[i] = i * 0.7;
    });
    const segCount = VIRGO_LINES.length;
    const sub = 20;
    const linePos: number[] = [];
    VIRGO_LINES.forEach(([a, b], k) => {
      const ia = VIRGO_STARS.findIndex((s) => s.id === a);
      const ib = VIRGO_STARS.findIndex((s) => s.id === b);
      vAppear[ia] = Math.min(vAppear[ia], (k / segCount) * 0.92);
      vAppear[ib] = Math.min(vAppear[ib], ((k + 1) / segCount) * 0.92);
      const pa = byId.get(a)!;
      const pb = byId.get(b)!;
      // leave a small gap around each star, as star charts do
      const gap = Math.min(0.2, 15 / pa.distanceTo(pb));
      for (let j = 0; j < sub; j++) {
        const t0 = gap + ((1 - 2 * gap) * j) / sub;
        const t1 = gap + ((1 - 2 * gap) * (j + 1)) / sub;
        const s0 = pa.clone().lerp(pb, t0);
        const s1 = pa.clone().lerp(pb, t1);
        linePos.push(s0.x, s0.y, s0.z, s1.x, s1.y, s1.z);
      }
    });
    const vGeo = new THREE.BufferGeometry();
    vGeo.setAttribute("position", new THREE.BufferAttribute(vPos, 3));
    vGeo.setAttribute("aColor", new THREE.BufferAttribute(vCol, 3));
    vGeo.setAttribute("aSize", new THREE.BufferAttribute(vSize, 1));
    vGeo.setAttribute("aPhase", new THREE.BufferAttribute(vPhase, 1));
    vGeo.setAttribute("aAppear", new THREE.BufferAttribute(vAppear, 1));
    this.virgoStarMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      uniforms: starUniforms(),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    const virgoStars = new THREE.Points(vGeo, this.virgoStarMat);
    virgoStars.frustumCulled = false;
    this.sky.add(virgoStars);

    const lineGeo = new LineSegmentsGeometry();
    lineGeo.setPositions(linePos);
    lineGeo.instanceCount = 0;
    this.virgoSegments = segCount * sub;
    const lineMat = new LineMaterial({
      color: 0x9cc3ff,
      linewidth: 1.2,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    this.virgoLines = new LineSegments2(lineGeo, lineMat);
    this.virgoLines.frustumCulled = false;
    this.sky.add(this.virgoLines);
    this.virgoAnchor.copy(skyPoint(0.03, 0.235));

    this.scene.add(this.sky);
  }

  private buildDust() {
    const small = this.width < 820;
    const starCount = small ? 60000 : 130000;
    const hazeCount = small ? 1800 : 4200;
    const count = starCount + hazeCount;
    const rand = mulberry32(977);
    const gauss = () => {
      let u = 0;
      while (u === 0) u = rand();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * rand());
    };
    const G = this.outerOrbit + 34;
    const scaleLen = G * 0.36;
    const pos = new Float32Array(count * 3);
    const start = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const delay = new Float32Array(count);
    const pitch = Math.tan(THREE.MathUtils.degToRad(16));
    for (let i = 0; i < count; i++) {
      // The last few thousand sprites are large and very faint: the unresolved
      // glow of the disc that the pin-point stars sit in.
      const haze = i >= starCount;
      const u = rand();
      let r: number;
      let theta: number;
      let y: number;
      let c: [number, number, number];
      let bright: number;
      if (u < (haze ? 0.06 : 0.06)) {
        // central bulge of old, warm stars
        r = SUN_R * (haze ? 3 : 1.9) + Math.abs(gauss()) * SUN_R * 1.7;
        theta = rand() * TAU;
        y = gauss() * r * 0.22;
        c = [1.0, 0.76, 0.5];
        bright = 0.16 + rand() * 0.26;
      } else {
        r = Math.min(G, SUN_R * 2 + -Math.log(1 - rand() * 0.985) * scaleLen);
        const inArm = haze || u < 0.8;
        if (inArm) {
          const major = rand() < 0.74;
          const arm = Math.floor(rand() * 2) * Math.PI + (major ? 0 : Math.PI / 2);
          // arms keep a roughly constant width, so the angular scatter shrinks outward
          const width = (major ? 3.4 : 2.4) * (haze ? 1.5 : 1);
          theta = arm + Math.log(r / 5) / pitch + (gauss() * width) / (r + 6);
          r += gauss() * 1.3;
          const pick = rand();
          c = pick < 0.07 ? [1.0, 0.4, 0.56] : pick < 0.6 || haze ? [0.5, 0.68, 1.0] : [0.85, 0.9, 1.0];
          bright = (major ? 1 : 0.55) * (0.3 + Math.pow(rand(), 2) * 0.9);
        } else {
          theta = rand() * TAU;
          c = [1.0, 0.88, 0.7];
          bright = 0.14 + rand() * 0.22;
        }
        y = gauss() * (0.35 + 1.5 * Math.exp(-r / 9));
        bright *= 0.4 + 0.6 * Math.exp(-r / (G * 0.7));
      }
      pos.set([Math.cos(theta) * r, y, Math.sin(theta) * r], i * 3);
      const sd = 190 + rand() * 280;
      const sz = rand() * 2 - 1;
      const sa = rand() * TAU;
      const sr = Math.sqrt(1 - sz * sz);
      start.set([sr * Math.cos(sa) * sd, sz * sd * 0.7, sr * Math.sin(sa) * sd], i * 3);
      if (haze) bright *= 0.017;
      col.set([c[0] * bright, c[1] * bright, c[2] * bright], i * 3);
      size[i] = haze ? 5 + rand() * 7 : 0.05 + Math.pow(rand(), 3) * 0.24;
      delay[i] = rand() * 0.5 + (r / G) * 0.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aStart", new THREE.BufferAttribute(start, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    geo.setAttribute("aDelay", new THREE.BufferAttribute(delay, 1));
    this.dustMat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      uniforms: {
        uBuild: { value: 0 },
        uPixelRatio: { value: this.pixelRatio },
        uScale: { value: 1000 },
        uOpacity: { value: 0.85 },
        uHaze: { value: 1 },
      },
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.dust = new THREE.Points(geo, this.dustMat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  private buildSun() {
    const rand = mulberry32(4421);
    const onSphere = (latDeg: number, lonDeg: number) => {
      const lat = THREE.MathUtils.degToRad(latDeg);
      const lon = THREE.MathUtils.degToRad(lonDeg);
      return new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
    };
    // a point a little way from p, in a random direction along the surface
    const nudge = (p: THREE.Vector3, dist: number) => {
      const a = rand() * TAU;
      const e1 = new THREE.Vector3(0, 1, 0).cross(p).normalize();
      const e2 = new THREE.Vector3().crossVectors(p, e1);
      return p
        .clone()
        .addScaledVector(e1, Math.cos(a) * dist)
        .addScaledVector(e2, Math.sin(a) * dist)
        .normalize();
    };

    const spots: THREE.Vector4[] = [];
    const regions: THREE.Vector4[] = [];
    const strands: THREE.BufferGeometry[] = [];
    SUN_GROUPS.forEach((g, gi) => {
      const sep = 13 + rand() * 5;
      // the leading spot sits a little nearer the equator than the one behind it
      const tilt = Math.sign(g.lat) * (3 + rand() * 4);
      const lead = onSphere(g.lat - tilt / 2, g.lon + sep / 2);
      const trail = onSphere(g.lat + tilt / 2, g.lon - sep / 2);
      const leadR = 0.094 * g.size;
      const trailR = leadR * (0.55 + rand() * 0.2);
      spots.push(new THREE.Vector4(lead.x, lead.y, lead.z, leadR));
      spots.push(new THREE.Vector4(trail.x, trail.y, trail.z, trailR));
      const pore = nudge(rand() < 0.5 ? lead : trail, leadR * (1.7 + rand() * 0.8));
      spots.push(new THREE.Vector4(pore.x, pore.y, pore.z, leadR * (0.22 + rand() * 0.14)));
      const mid = lead.clone().add(trail).normalize();
      regions.push(new THREE.Vector4(mid.x, mid.y, mid.z, lead.distanceTo(trail) * 1.25));

      // A fan of strands from one spot to the other: mostly low arches, and on
      // the bigger groups a tall prominence made of a few strands side by side.
      const count = Math.round(7 + g.size * 5);
      const tallRise = 0.95 + rand() * 0.45;
      const tallLean = (rand() - 0.5) * 0.5;
      for (let j = 0; j < count; j++) {
        const tall = j < 3 && g.size > 0.72;
        const a = nudge(lead, leadR * (tall ? 0.1 + rand() * 0.3 : 0.15 + rand() * 0.75));
        const b = nudge(trail, trailR * (tall ? 0.1 + rand() * 0.3 : 0.15 + rand() * 0.85));
        const span = a.angleTo(b);
        const height = span * (tall ? tallRise * (1 - j * 0.1) : 0.28 + rand() * 0.5);
        const lean = tall ? tallLean + (rand() - 0.5) * 0.14 : (rand() - 0.5) * 1.3;
        const side = new THREE.Vector3().crossVectors(a, b).normalize();
        const pts: THREE.Vector3[] = [];
        const N = 28;
        for (let k = 0; k <= N; k++) {
          // half an ellipse standing on the surface, its feet sunk just below it
          const phi = (k / N) * Math.PI;
          const along = (1 - Math.cos(phi)) / 2;
          const rise = Math.sin(phi) * height;
          const base = a
            .clone()
            .multiplyScalar(Math.sin((1 - along) * span))
            .addScaledVector(b, Math.sin(along * span))
            .normalize();
          pts.push(base.multiplyScalar(0.992 + rise * Math.cos(lean)).addScaledVector(side, rise * Math.sin(lean)));
        }
        const width = tall ? 0.009 + rand() * 0.005 : 0.0045 + rand() * 0.006;
        const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 56, width, 6, false);
        const n = geo.attributes.position.count;
        const seed = new Float32Array(n).fill(gi * 0.137 + j * 0.0619 + rand() * 0.01);
        const sway = new Float32Array(n * 3);
        const reach = height * (0.06 + rand() * 0.1);
        for (let v = 0; v < n; v++) sway.set([side.x * reach, side.y * reach, side.z * reach], v * 3);
        geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
        geo.setAttribute("aSway", new THREE.BufferAttribute(sway, 3));
        strands.push(geo);
      }
    });
    if (spots.length !== SUN_SPOT_COUNT || regions.length !== SUN_REGION_COUNT) {
      throw new Error("SUN_GROUPS does not match the counts the sun shader was built for");
    }

    this.sunMat = new THREE.ShaderMaterial({
      vertexShader: PLANET_VERT,
      fragmentShader: SUN_FRAG,
      uniforms: {
        uTime: this.uTime,
        uIntensity: { value: 0 },
        uSpots: { value: spots },
        uRegions: { value: regions },
      },
    });
    this.sun = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), this.sunMat);
    this.sun.scale.setScalar(0.0001);
    this.sun.layers.enable(MASK_SUN_LAYER);
    this.scene.add(this.sun);

    // The loops ride on the star, so they turn and grow with it.
    this.loopMat = new THREE.ShaderMaterial({
      vertexShader: LOOP_VERT,
      fragmentShader: LOOP_FRAG,
      uniforms: { uTime: this.uTime, uIntensity: { value: 2.4 } },
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    const loops = new THREE.Mesh(mergeGeometries(strands), this.loopMat);
    strands.forEach((g) => g.dispose());
    loops.frustumCulled = false;
    loops.renderOrder = 2;
    this.sun.add(loops);

    this.coronaMat = new THREE.ShaderMaterial({
      vertexShader: WORLD_VERT,
      fragmentShader: CORONA_FRAG,
      uniforms: {
        uTime: this.uTime,
        uIntensity: { value: 0 },
        uSize: { value: CORONA_SIZE },
        uRadius: { value: SUN_R },
        uSpin: { value: 0 },
        uOuter: { value: 1 },
        uCenter: { value: this.sunPos },
      },
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.corona = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.coronaMat);
    this.corona.scale.setScalar(SUN_R * CORONA_SIZE);
    this.corona.renderOrder = 3;
    this.scene.add(this.corona);

    // the same soft aura the planets get under the pointer, in the star's own colour
    this.sunHaloMat = new THREE.ShaderMaterial({
      vertexShader: BILLBOARD_VERT,
      fragmentShader: HALO_FRAG,
      uniforms: { uColor: { value: new THREE.Color("#ffa24d") }, uIntensity: { value: 0 } },
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.sunHalo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sunHaloMat);
    this.sunHalo.scale.setScalar(SUN_R * 3.4);
    this.sunHalo.renderOrder = 0;
    this.sunHalo.visible = false;
    this.scene.add(this.sunHalo);
  }

  private buildWorlds() {
    const sphere = new THREE.SphereGeometry(1, 192, 96);
    const shellGeo = new THREE.SphereGeometry(1, 96, 48);
    const quad = new THREE.PlaneGeometry(2, 2);
    let placeholderIndex = 0;

    this.opts.worlds.forEach((spec, index) => {
      const style = spec.placeholder
        ? PLACEHOLDER_STYLES[placeholderIndex++ % PLACEHOLDER_STYLES.length]
        : PROJECT_STYLES[(spec.style ?? index) % PROJECT_STYLES.length];
      const R = style.radius;
      const orbitR = ORBIT_0 + index * ORBIT_STEP;
      const center = new THREE.Vector3();
      const group = new THREE.Group();
      group.rotation.set(style.tilt * 0.35, 0, style.tilt);
      group.scale.setScalar(0.0001);
      group.updateMatrixWorld();
      const ringNormal = new THREE.Vector3(0, 1, 0).applyQuaternion(group.quaternion).normalize();

      const uRadius = { value: R };
      const uRing = { value: new THREE.Vector4(0, 1, 0, 0) };
      const uInner = { value: 1 };
      const uOuter = { value: 2 };
      if (style.ring) uRing.value.set(R * style.ring.inner, R * style.ring.outer, 1, 0);

      const seed = new THREE.Vector3(index * 17.31 + 3.7, index * 5.13 + 11.9, index * 9.77 + 23.1);
      const stormDir = new THREE.Vector3(Math.cos(index * 2.1), -0.36, Math.sin(index * 2.1)).normalize();
      const material = new THREE.ShaderMaterial({
        vertexShader: PLANET_VERT,
        fragmentShader: PLANET_FRAG,
        defines: {
          PLANET_TYPE: style.type,
          ...(style.map ? { PLANET_MAP: 1 } : {}),
          ...(style.deck ? { PLANET_DECK: 1 } : {}),
        },
        uniforms: {
          uSunPos: { value: this.sunPos },
          uCenter: { value: center },
          uRadius,
          uTime: this.uTime,
          uSeed: { value: seed },
          uColA: { value: new THREE.Color(style.colors[0]) },
          uColB: { value: new THREE.Color(style.colors[1]) },
          uColC: { value: new THREE.Color(style.colors[2]) },
          uColD: { value: new THREE.Color(style.colors[3]) },
          uColE: { value: new THREE.Color(style.colors[4]) },
          uAtmColor: { value: new THREE.Color(style.atm) },
          uAtm: { value: style.atmStrength },
          uParams: { value: new THREE.Vector4(...style.params) },
          uStorm: { value: new THREE.Vector4(stormDir.x, stormDir.y, stormDir.z, style.storm ?? 0) },
          uRing,
          uRingNormal: { value: ringNormal },
          uMap: { value: this.blankTex },
          uMapMix: { value: 0 },
          uRingMap: { value: this.blankTex },
          uRingMix: { value: 0 },
          uDeckMix: { value: 0 },
          uDeckFrame: { value: new THREE.Matrix3() },
          uDeckCut: { value: 0 },
          uDeckWin: { value: new THREE.Vector4(0, 0, 0, 0) },
        },
      });
      if (style.map) {
        this.loadMap(style.map, true, (tex) => {
          material.uniforms.uMap.value = tex;
          material.uniforms.uMapMix.value = 1;
        });
      }
      const mesh = new THREE.Mesh(sphere, material);
      mesh.scale.setScalar(R);
      mesh.layers.enable(MASK_PLANET_LAYER);
      mesh.rotation.y = index * 1.9;
      group.add(mesh);

      if (style.atmStrength > 0) {
        const atm = new THREE.Mesh(
          shellGeo,
          new THREE.ShaderMaterial({
            vertexShader: WORLD_VERT,
            fragmentShader: ATMOSPHERE_FRAG,
            uniforms: {
              uCenter: { value: center },
              uSunPos: { value: this.sunPos },
              uColor: { value: new THREE.Color(style.atm) },
              uRadius,
              uShell: { value: style.shell },
              uStrength: { value: 1.5 * style.atmStrength },
              uDusk: {
                value:
                  style.type === 1 && style.params[3] > 0
                    ? new THREE.Color(style.atm).multiply(new THREE.Color(0.25, 0.45, 0.9))
                    : new THREE.Color(1.0, 0.4, 0.15),
              },
            },
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            transparent: true,
          }),
        );
        atm.scale.setScalar(R * style.shell);
        atm.renderOrder = 2;
        group.add(atm);
      }

      if (style.ring) {
        uInner.value = R * style.ring.inner;
        uOuter.value = R * style.ring.outer;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(R * style.ring.inner, R * style.ring.outer, 200, 1),
          new THREE.ShaderMaterial({
            vertexShader: WORLD_VERT,
            fragmentShader: RING_FRAG,
            uniforms: {
              uCenter: { value: center },
              uSunPos: { value: this.sunPos },
              uColA: { value: new THREE.Color(style.ring.colA) },
              uColB: { value: new THREE.Color(style.ring.colB) },
              uRadius,
              uInner,
              uOuter,
              uRingNormal: { value: ringNormal },
              uRingMap: { value: this.blankTex },
              uRingMix: { value: 0 },
            },
            side: THREE.DoubleSide,
            transparent: true,
            depthWrite: false,
          }),
        );
        if (style.ring.map) {
          const ringMat = ring.material;
          this.loadMap(style.ring.map, false, (tex) => {
            for (const m of [ringMat, material]) {
              m.uniforms.uRingMap.value = tex;
              m.uniforms.uRingMix.value = 1;
            }
          });
        }
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 1;
        group.add(ring);
      }

      let halo: THREE.Mesh | null = null;
      let haloMat: THREE.ShaderMaterial | null = null;
      if (!spec.placeholder) {
        haloMat = new THREE.ShaderMaterial({
          vertexShader: BILLBOARD_VERT,
          fragmentShader: HALO_FRAG,
          uniforms: { uColor: { value: new THREE.Color(style.atm) }, uIntensity: { value: 0 } },
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        });
        halo = new THREE.Mesh(quad, haloMat);
        halo.scale.setScalar(R * 3.4);
        halo.renderOrder = 0;
        this.scene.add(halo);
      }

      // orbit ring
      const pts: number[] = [];
      const seg = 240;
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * TAU;
        pts.push(Math.cos(a) * orbitR, 0, Math.sin(a) * orbitR);
      }
      const orbitGeo = new LineGeometry();
      orbitGeo.setPositions(pts);
      orbitGeo.instanceCount = 0;
      const orbitOpacity = spec.placeholder ? 0.17 : 0.5;
      const orbitMat = new LineMaterial({
        color: new THREE.Color(spec.placeholder ? "#8791a0" : style.accent),
        linewidth: spec.placeholder ? 1 : 1.3,
        transparent: true,
        opacity: orbitOpacity,
        depthWrite: false,
        dashed: spec.placeholder,
        dashSize: 1.1,
        gapSize: 1.1,
      });
      const orbit = new Line2(orbitGeo, orbitMat);
      orbit.computeLineDistances();
      orbit.frustumCulled = false;
      this.scene.add(orbit);
      this.scene.add(group);

      const world: World = {
        spec,
        style,
        index,
        orbitR,
        angle: 0.9 + index * 2.3999,
        speed: 0.05 * Math.pow(ORBIT_0 / orbitR, 1.5),
        center,
        group,
        mesh,
        halo,
        haloMat,
        orbit,
        orbitMat,
        orbitOpacity,
        appear: 0,
        spinRate: 1,
        uRadius,
        uRing,
        uInner,
        uOuter,
      };
      this.worlds.push(world);
    });
  }

  private buildWarp() {
    const count = 1500;
    const depth = 260;
    const rand = mulberry32(4242);
    const seeds = new Float32Array(count * 3);
    const tint = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = rand() * TAU;
      const r = 3 + Math.pow(rand(), 0.7) * 70;
      seeds.set([Math.cos(a) * r, Math.sin(a) * r, rand() * depth], i * 3);
      tint[i] = rand();
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 3));
    geo.setAttribute("aTint", new THREE.InstancedBufferAttribute(tint, 1));
    geo.instanceCount = count;
    this.warpMat = new THREE.ShaderMaterial({
      vertexShader: WARP_VERT,
      fragmentShader: WARP_FRAG,
      uniforms: {
        uTravel: { value: 0 },
        uStretch: { value: 0 },
        uDepth: { value: depth },
        uWidth: { value: 1.3 * this.pixelRatio },
        uResolution: { value: new THREE.Vector2(this.width * this.pixelRatio, this.height * this.pixelRatio) },
        uIntensity: { value: 0 },
      },
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.warp = new THREE.Mesh(geo, this.warpMat);
    this.warp.frustumCulled = false;
    this.warp.renderOrder = 10;
    this.warp.visible = false;
    this.scene.add(this.warp);
  }

  private buildSurface() {
    // The landscape is ray-marched once into this texture after touchdown and
    // then simply laid over the live sky (see surface.ts).
    this.surfaceTarget = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    const quad = new THREE.PlaneGeometry(2, 2);
    this.bakeQuad = new THREE.Mesh(quad);
    this.bakeQuad.frustumCulled = false;
    this.bakeScene.add(this.bakeQuad);

    this.surfaceShowMat = new THREE.ShaderMaterial({
      vertexShader: SURFACE_VERT,
      fragmentShader: SURFACE_SHOW_FRAG,
      uniforms: { uMap: { value: this.surfaceTarget.texture }, uDrop: this.uSurfaceDrop },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      // the texture is premultiplied by its coverage
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.surfacePhotoMat = new THREE.ShaderMaterial({
      vertexShader: SURFACE_VERT,
      fragmentShader: SURFACE_PHOTO_FRAG,
      uniforms: {
        uMap: { value: null },
        uDrop: this.uSurfaceDrop,
        uFit: { value: new THREE.Vector3(1, 1, 0) },
        uExposure: { value: this.renderer.toneMappingExposure },
        uKey: { value: new THREE.Vector2(0, 0) },
        uPeak: { value: 0.9 },
        uZoom: { value: 1 },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.surfacePanoMat = new THREE.ShaderMaterial({
      vertexShader: SURFACE_PANO_VERT,
      fragmentShader: SURFACE_PANO_FRAG,
      uniforms: {
        uMap: { value: null },
        uFrame: { value: new THREE.Matrix3() },
        uBand: { value: new THREE.Vector2(-0.5, 0.9) },
        uHeading: { value: 0.5 },
        uSpan: { value: 1 },
        uLook: { value: new THREE.Vector2() },
        uTexel: { value: new THREE.Vector2(1 / 8192, 1 / 1821) },
        uSharpen: { value: 0.8 },
        uExposure: { value: this.renderer.toneMappingExposure },
        uPeak: { value: 0.9 },
        uFade: { value: 1 },
        uWater: { value: 0 },
        uTime: this.uTime,
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.surface = new THREE.Mesh(quad, this.surfaceShowMat);
    this.surface.frustumCulled = false;
    this.surface.visible = false;
    // over the sky, the planet and its air; under the hyperspace streaks
    this.surface.renderOrder = 8;
    this.scene.add(this.surface);

    // one material per kind of solid planet in this galaxy, compiled up front
    for (const w of this.worlds) {
      if (w.style.type === 1) continue;
      const key = String(w.style.type);
      if (this.surfaceMats.has(key)) continue;
      const mat = new THREE.ShaderMaterial({
        vertexShader: SURFACE_VERT,
        fragmentShader: SURFACE_BAKE_FRAG,
        defines: { PLANET_TYPE: w.style.type },
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uProjInv: { value: this.bakeProjInv },
          uViewToLocal: { value: new THREE.Matrix3() },
          uCamPos: { value: new THREE.Vector3() },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uSeed: { value: 0 },
          uParams: { value: new THREE.Vector4() },
          uColA: { value: new THREE.Color() },
          uColB: { value: new THREE.Color() },
          uColC: { value: new THREE.Color() },
          uColD: { value: new THREE.Color() },
          uAtmColor: { value: new THREE.Color() },
          uAtm: { value: 0 },
          uSky: { value: 0 },
          uPixel: { value: 0.001 },
        },
      });
      this.surfaceMats.set(key, mat);
      // compile now, so the first landing does not stall on it
      this.bakeQuad.material = mat;
      // for the buffer it will draw into: see prewarm()
      this.renderer.setRenderTarget(this.surfaceTarget);
      this.renderer.compile(this.bakeScene, this.bakeCamera);
      this.renderer.setRenderTarget(null);
    }
  }

  /**
   * Hands over the console's lower window. Over a giant, the part of the view
   * that lies behind it is painted into it each frame, so it shows what a hole
   * cut through the console there would.
   */
  setPorthole(el: HTMLCanvasElement | null) {
    this.porthole = el;
    this.portholeCtx = el ? el.getContext("2d") : null;
    this.portholeBox = null;
  }

  /** Finds where the window sits over the view, and has the cloud drawn in full behind it. */
  private placePorthole() {
    this.portholeBox = null;
    const world = this.deckWorld;
    const el = this.porthole;
    if (world) {
      const win = (world.mesh.material as THREE.ShaderMaterial).uniforms.uDeckWin.value as THREE.Vector4;
      win.set(0, 0, 0, 0);
      if (el && el.isConnected && this.portholeCtx) {
        const view = this.renderer.domElement.getBoundingClientRect();
        const pane = el.getBoundingClientRect();
        if (view.width > 1 && pane.width > 1 && pane.height > 1) {
          // the stage may be enlarged: measure in the view's own pixels
          const k = view.width / this.width;
          const box = { x: (pane.left - view.left) / k, y: (pane.top - view.top) / k, w: pane.width / k, h: pane.height / k };
          this.portholeBox = box;
          const pr = this.pixelRatio;
          win.set((box.x - 2) * pr, (this.height - box.y - box.h - 2) * pr, (box.x + box.w + 2) * pr, (this.height - box.y + 2) * pr);
        }
      }
    }
  }

  /** Copies the view behind the window into it. Called straight after the frame is drawn, while it is still there. */
  private paintPorthole() {
    const box = this.portholeBox;
    const el = this.porthole;
    const ctx = this.portholeCtx;
    if (!box || !el || !ctx) return;
    const src = this.renderer.domElement;
    const sx = src.width / this.width;
    const sy = src.height / this.height;
    const w = Math.max(1, Math.round(box.w * sx));
    const h = Math.max(1, Math.round(box.h * sy));
    if (el.width !== w || el.height !== h) {
      el.width = w;
      el.height = h;
    }
    ctx.drawImage(src, box.x * sx, box.y * sy, box.w * sx, box.h * sy, 0, 0, w, h);
  }

  /**
   * Turns a giant planet's detailed cloud tops on for the one the ship is over.
   * The console hides the lower part of the view, so that part is left plain.
   */
  private setDeck(world: World | null) {
    this.deckWorld = world;
    const consoleH = THREE.MathUtils.clamp(this.height * 0.51, 320, 580);
    const cut = this.width < 700 ? 0 : Math.max(0, consoleH - 90) * this.pixelRatio;
    for (const w of this.worlds) {
      if (!w.style.deck) continue;
      const u = (w.mesh.material as THREE.ShaderMaterial).uniforms;
      u.uDeckMix.value = w === world ? 1 : 0;
      u.uDeckCut.value = cut;
    }
  }

  /** Fetches a planet's photograph. It starts when the jump does, so it is ready by touchdown. */
  /** Loads a surface or ring map once and hands it to every planet that uses it. */
  private mapWaiting = new Map<string, ((tex: THREE.Texture) => void)[]>();
  private loadMap(src: string, wrap: boolean, use: (tex: THREE.Texture) => void) {
    const ready = this.maps.get(src);
    if (ready) return use(ready);
    const waiting = this.mapWaiting.get(src);
    if (waiting) {
      waiting.push(use);
      return;
    }
    this.mapWaiting.set(src, [use]);
    // the ring's profile is the one map with transparency in it
    this.fetchTexture(
      src,
      wrap,
      (tex) => {
        if (this.disposed) return tex.dispose();
        tex.colorSpace = THREE.SRGBColorSpace;
        // longitude wraps around the planet; a ring's profile does not
        if (wrap) tex.wrapS = THREE.RepeatWrapping;
        tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.sendTexture(tex);
        this.maps.set(src, tex);
        for (const fn of this.mapWaiting.get(src) ?? []) fn(tex);
        this.mapWaiting.delete(src);
      },
      () => this.mapWaiting.delete(src),
    );
  }

  /**
   * Fetches a picture as a texture. An opaque one is decoded off the main
   * thread, so that a large photograph arriving mid-flight does not hold a frame
   * up while it is unpacked. Anything with transparency in it, and any browser
   * that cannot do this, goes through an image element as before.
   */
  private fetchTexture(src: string, opaque: boolean, ready: (tex: THREE.Texture) => void, failed: () => void) {
    const viaImage = () => void new THREE.TextureLoader().load(src, ready, undefined, failed);
    if (!opaque || typeof createImageBitmap !== "function" || typeof fetch !== "function") return viaImage();
    const max = this.renderer.capabilities.maxTextureSize;
    fetch(src)
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`${res.status} for ${src}`))))
      // WebGL wants the bottom row first, and its own setting for that does not apply to a bitmap
      .then((blob) => createImageBitmap(blob, { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" }))
      .then(async (full) => {
        let bitmap = full;
        const size = { width: full.width, height: full.height };
        if (full.width > max || full.height > max) {
          // more than this graphics card can hold: shrink it here, off the main thread too
          const k = max / Math.max(full.width, full.height);
          bitmap = await createImageBitmap(full, {
            resizeWidth: Math.floor(full.width * k),
            resizeHeight: Math.floor(full.height * k),
            resizeQuality: "high",
          });
          full.close();
        }
        const tex = new THREE.Texture(bitmap);
        // the decoded picture is let go of once the graphics card has it: keep its size
        tex.userData.size = size;
        tex.needsUpdate = true;
        return tex;
      })
      .then(ready, viaImage);
  }

  /** Hands a texture to the graphics card now, and frees the decoded copy that is no longer needed. */
  private sentTextures = new WeakSet<THREE.Texture>();
  private sendTexture(tex: THREE.Texture) {
    if (this.sentTextures.has(tex)) return;
    this.sentTextures.add(tex);
    this.renderer.initTexture(tex);
    const image = tex.image as unknown;
    if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) image.close();
  }

  /** A texture's size in pixels as the picture was made, whatever has become of the picture since. */
  private textureSize(tex: THREE.Texture): { width?: number; height?: number } | undefined {
    return (tex.userData.size as { width: number; height: number } | undefined) ?? (tex.image as { width?: number; height?: number } | undefined);
  }

  /**
   * Starts a planet's photograph downloading as soon as the pointer shows an
   * interest in it, so the browser already holds the file when the jump begins.
   */
  private warmedPhotos = new Set<string>();
  private warmPhoto(id: string) {
    const src = this.worlds.find((w) => w.spec.id === id)?.style.surfacePhoto?.src;
    if (!src || this.warmedPhotos.has(src) || this.photos.has(src) || typeof fetch !== "function") return;
    this.warmedPhotos.add(src);
    fetch(src)
      .then((res) => res.blob())
      .catch(() => undefined);
  }

  private loadPhoto(world: World) {
    const src = world.style.surfacePhoto?.src;
    if (!src || this.photos.has(src) || this.photoLoading.has(src)) return;
    this.photoLoading.add(src);
    this.fetchTexture(
      src,
      true,
      (tex) => {
        this.photoLoading.delete(src);
        if (this.disposed) return tex.dispose();
        tex.colorSpace = THREE.SRGBColorSpace;
        // only a panorama that runs all the way round has ends that meet
        const span = world.style.surfacePhoto?.pano?.span;
        if (span === 1) tex.wrapS = THREE.RepeatWrapping;
        // a short stretch can run out on a very wide screen: fold it back on itself there
        else if (span && span < 0.5) tex.wrapS = THREE.MirroredRepeatWrapping;
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        // Sending a picture this size to the graphics card takes longer than a
        // frame. Mid-flight that would show as a hitch in the streaks, so it
        // waits for touchdown (showPhoto), when the flash has the screen white.
        this.photos.set(src, tex);
        // it came in after touchdown: swap it in for the rendered view
        if (this.photoWanted?.style.surfacePhoto?.src === src && this.showPhoto(this.photoWanted)) this.skyStale = true;
      },
      () => this.photoLoading.delete(src),
    );
  }

  /** Lays the planet's photograph over the view in place of a rendered landscape. */
  private showPhoto(world: World) {
    const spec = world.style.surfacePhoto;
    const tex = spec && this.photos.get(spec.src);
    if (!spec || !tex) return false;
    this.sendTexture(tex);
    this.photo = { tex, focus: spec.focus, pano: !!spec.pano };
    this.bake = null;
    if (spec.pano) {
      // The panorama's horizon is level ground at the landing site. The ship
      // noses down a few degrees when parked, so level is that far above the
      // middle of the view.
      const q = this.landedQuat;
      const camF = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      const camU = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      const e = THREE.MathUtils.degToRad(this.width / this.height < 0.9 ? 12 : 7);
      const fwd = camF.clone().multiplyScalar(Math.cos(e)).addScaledVector(camU, Math.sin(e));
      const up = camU.clone().multiplyScalar(Math.cos(e)).addScaledVector(camF, -Math.sin(e));
      const u = this.surfacePanoMat.uniforms;
      u.uFrame.value.set(right.x, right.y, right.z, up.x, up.y, up.z, fwd.x, fwd.y, fwd.z);
      u.uBand.value.set(THREE.MathUtils.degToRad(spec.pano.band[0]), THREE.MathUtils.degToRad(spec.pano.band[1]));
      u.uHeading.value = spec.pano.heading;
      u.uSpan.value = spec.pano.span;
      u.uPeak.value = spec.peak ?? 0.9;
      u.uWater.value = spec.pano.water ? 1 : 0;
      u.uFade.value = 1;
      u.uLook.value.set(0, 0);
      u.uMap.value = tex;
      const img = this.textureSize(tex);
      u.uTexel.value.set(1.1 / (img?.width || 8192), 1.1 / (img?.height || 1821));
      this.surface.material = this.surfacePanoMat;
      this.surface.visible = true;
      this.uSurfaceDrop.value = 0;
      return true;
    }
    this.surfacePhotoMat.uniforms.uKey.value.set(spec.sky ? (spec.sky.key === "white" ? 1 : 2) : 0, spec.sky?.until ?? 0);
    this.surfacePhotoMat.uniforms.uPeak.value = spec.peak ?? 0.9;
    this.surfacePhotoMat.uniforms.uZoom.value = 1;
    this.surfacePhotoMat.uniforms.uMap.value = tex;
    this.surface.material = this.surfacePhotoMat;
    this.surface.visible = true;
    this.uSurfaceDrop.value = 0;
    this.fitPhoto();
    return true;
  }

  /** Scales the photograph to span the screen's width and fill the windscreen, keeping its subject in view. */
  private fitPhoto() {
    if (!this.photo) return;
    const img = this.textureSize(this.photo.tex);
    const iw = img?.width || 16;
    const ih = img?.height || 9;
    const windowH = this.height * WINDOW_FRAC;
    const scale = Math.max(this.width / iw, windowH / ih);
    const shownH = ih * scale;
    // rows to skip at the top so the subject sits a little below the middle of the windscreen
    const skip = THREE.MathUtils.clamp(this.photo.focus * shownH - windowH * 0.55, 0, Math.max(0, shownH - windowH));
    this.surfacePhotoMat.uniforms.uFit.value.set(this.width / (iw * scale), this.height / shownH, skip / shownH);
  }

  /** Sets up the landscape for the planet the ship has landed on and starts rendering it. */
  private showSurface(
    world: World,
    site: { origin: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3 },
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
  ) {
    const mat = this.surfaceMats.get(String(world.style.type));
    if (!mat) {
      this.surface.visible = false;
      this.bake = null;
      return;
    }
    const u = mat.uniforms;
    // everything the shader needs is expressed in the site's own frame
    const toLocal = (v: THREE.Vector3, out: THREE.Vector3) => out.set(v.dot(site.right), v.dot(site.up), v.dot(site.fwd));
    const rel = pos.clone().sub(site.origin);
    toLocal(rel, u.uCamPos.value).divideScalar(SITE);
    toLocal(this.sunPos.clone().sub(site.origin).normalize(), u.uSunDir.value).normalize();
    const basis = new THREE.Matrix4().makeBasis(site.right, site.up, site.fwd).transpose();
    basis.multiply(new THREE.Matrix4().makeRotationFromQuaternion(quat));
    u.uViewToLocal.value.setFromMatrix4(basis);
    u.uSeed.value = world.index * 7.31 + 2.17;
    u.uParams.value.set(...world.style.params);
    u.uColA.value.set(world.style.colors[0]);
    u.uColB.value.set(world.style.colors[1]);
    u.uColC.value.set(world.style.colors[2]);
    u.uColD.value.set(world.style.colors[3]);
    u.uAtmColor.value.set(world.style.atm);
    u.uAtm.value = world.style.atmStrength;
    u.uSky.value = 1.5 * world.style.atmStrength;
    this.photo = null;
    this.surface.material = this.surfaceShowMat;
    this.surface.visible = true;
    this.uSurfaceDrop.value = 0;
    this.bakeQuad.material = mat;
    this.startBake(mat);
  }

  /** Clears the landscape texture at the current canvas size and queues it for rendering. */
  private startBake(mat: THREE.ShaderMaterial) {
    const w = Math.max(2, Math.round(this.width * this.pixelRatio));
    const h = Math.max(2, Math.round(this.height * this.pixelRatio));
    const target = this.surfaceTarget;
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    const parked = new THREE.PerspectiveCamera(LANDED_FOV, this.camera.aspect, this.camera.near, this.camera.far);
    this.bakeProjInv.copy(parked.projectionMatrixInverse);
    mat.uniforms.uPixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(LANDED_FOV / 2))) / h;
    target.scissorTest = false;
    const alpha = this.renderer.getClearAlpha();
    this.renderer.setRenderTarget(target);
    this.renderer.setClearAlpha(0);
    this.renderer.clear(true, false, false);
    this.renderer.setClearAlpha(alpha);
    this.renderer.setRenderTarget(null);
    this.bake = { mat, row: 0 };
  }

  /** Renders the next strip of the landscape. Spreading it out keeps every frame short. */
  private stepBake() {
    const bake = this.bake;
    if (!bake) return;
    const target = this.surfaceTarget;
    const rows = Math.ceil(target.height / 22);
    const count = Math.min(rows, target.height - bake.row);
    target.scissorTest = true;
    target.scissor.set(0, bake.row, target.width, count);
    this.bakeQuad.material = bake.mat;
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.bakeScene, this.bakeCamera);
    this.renderer.setRenderTarget(null);
    this.renderer.autoClear = autoClear;
    target.scissorTest = false;
    bake.row += count;
    if (bake.row >= target.height) {
      this.bake = null;
      this.skyStale = true;
    }
  }

  private setNear(near: number) {
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ camera

  private homePose() {
    const aspect = this.width / this.height;
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(22.5)) * aspect);
    const fit = this.outerOrbit / (0.84 * Math.tan(hHalf));
    const portrait = aspect < 0.9;
    const dist = portrait ? Math.min(fit, 210) : THREE.MathUtils.clamp(fit, 92, 240);
    const elev = THREE.MathUtils.degToRad(portrait ? 40 : 17);
    return {
      pos: new THREE.Vector3(0, Math.sin(elev) * dist, Math.cos(elev) * dist),
      target: new THREE.Vector3(0, 0, 0),
    };
  }

  /** k = 0 is far out and high above the disc, k = 1 is the home view. */
  private placeIntroCamera(k: number) {
    const home = this.homePose();
    const dist1 = home.pos.length();
    const elev1 = Math.asin(home.pos.y / dist1);
    const e = easeInOutCubic(clamp01(k));
    const dist = THREE.MathUtils.lerp(dist1 * 2.3, dist1, e);
    const elev = THREE.MathUtils.lerp(THREE.MathUtils.degToRad(52), elev1, e);
    const yaw = THREE.MathUtils.lerp(-0.85, 0, e);
    this.camera.position.set(
      Math.sin(yaw) * Math.cos(elev) * dist,
      Math.sin(elev) * dist,
      Math.cos(yaw) * Math.cos(elev) * dist,
    );
    this.camera.lookAt(0, 0, 0);
  }

  private saveView() {
    this.saved.pos.copy(this.camera.position);
    this.saved.target.copy(this.controls.target);
  }

  private lookQuat(from: THREE.Vector3, to: THREE.Vector3, up = new THREE.Vector3(0, 1, 0)) {
    const m = new THREE.Matrix4().lookAt(from, to, up);
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }

  private flyTo(p1: THREE.Vector3, target: THREE.Vector3, duration: number, done: () => void) {
    this.flight = {
      kind: "fly",
      t: 0,
      duration: this.opts.reducedMotion ? duration * 0.4 : duration,
      p0: this.camera.position.clone(),
      q0: this.camera.quaternion.clone(),
      p1: p1.clone(),
      target: target.clone(),
      done,
    };
  }

  private returnToOverview() {
    this.camera.position.copy(this.saved.pos);
    this.controls.target.copy(this.saved.target);
    this.camera.fov = 45;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.saved.target);
    this.controls.enabled = true;
    this.controls.update();
    this.activeId = null;
    this.setDeck(null);
    this.overSun = false;
    this.setPhase("overview");
  }

  /** Where the ship sits once landed, and which way the windscreen faces. */
  private landingPose(world: World) {
    const C = world.center;
    const R = world.style.radius;
    const giant = world.style.type === 1;
    const portrait = this.width / this.height < 0.9;
    const L = this.sunPos.clone().sub(C).normalize();
    const Y = new THREE.Vector3(0, 1, 0);
    const T = new THREE.Vector3().crossVectors(Y, L).normalize();
    // The site is picked so the star sits low and the disc of the galaxy climbs
    // out of the horizon at a shallow angle, crossing the windscreen.
    const elev = THREE.MathUtils.degToRad(giant ? 22 : 15);
    const phi = THREE.MathUtils.degToRad(giant ? 40 : 20);
    const rhat = L.clone()
      .multiplyScalar(Math.sin(elev))
      .addScaledVector(Y, Math.cos(phi) * Math.cos(elev))
      .addScaledVector(T, Math.sin(phi) * Math.cos(elev))
      .normalize();
    const sunFlat = L.clone().addScaledVector(rhat, -L.dot(rhat)).normalize();
    const forward = sunFlat.applyAxisAngle(rhat, THREE.MathUtils.degToRad(this.landingYaw));
    const right = new THREE.Vector3().crossVectors(forward, rhat).normalize();

    if (giant) {
      // No ground to stand on: the ship holds station above the cloud tops.
      const alt = world.style.altitude;
      const pos = C.clone().addScaledVector(rhat, R * (1 + alt));
      const dip = Math.acos(1 / (1 + alt));
      // the nose dips to take in the cloud belts below
      const pitch = dip + THREE.MathUtils.degToRad(portrait ? 10.5 : world.style.deck ? 12.5 : 4.5);
      const dir = forward.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(rhat, -Math.sin(pitch));
      if (world.style.deck) {
        const frame = (world.mesh.material as THREE.ShaderMaterial).uniforms.uDeckFrame.value as THREE.Matrix3;
        frame.set(right.x, right.y, right.z, rhat.x, rhat.y, rhat.z, forward.x, forward.y, forward.z);
      }
      return {
        pos,
        quat: this.lookQuat(pos, pos.clone().add(dir), rhat),
        site: null,
      };
    }

    const origin = C.clone().addScaledVector(rhat, R + 0.004);
    const pos = origin.clone().addScaledVector(rhat, (SITE_PAD + SITE_EYE) * SITE);
    // eye level sits a little above the middle of the windscreen
    const pitch = THREE.MathUtils.degToRad(portrait ? 12 : 7);
    const dir = forward.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(rhat, -Math.sin(pitch));
    return {
      pos,
      quat: this.lookQuat(pos, pos.clone().add(dir), rhat),
      site: { origin, right, up: rhat, fwd: forward },
    };
  }

  /**
   * Where the ship holds station over the star: on the side it came in from, above the
   * sunspot belt, looking along the surface with the limb across the windscreen.
   */
  private sunPose(from: THREE.Vector3) {
    const portrait = this.width / this.height < 0.9;
    const Y = new THREE.Vector3(0, 1, 0);
    const flat = from.clone().sub(this.sunPos).setY(0);
    if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1);
    flat.normalize();
    const lat = THREE.MathUtils.degToRad(34);
    const rhat = flat.multiplyScalar(Math.cos(lat)).addScaledVector(Y, Math.sin(lat)).normalize();
    // face down the star's own equator, the way its spots are carried
    const east = new THREE.Vector3().crossVectors(Y, rhat).normalize();
    const south = new THREE.Vector3().crossVectors(rhat, east).normalize();
    const heading = THREE.MathUtils.degToRad(28);
    const forward = east.multiplyScalar(Math.cos(heading)).addScaledVector(south, -Math.sin(heading)).normalize();
    const pos = this.sunPos.clone().addScaledVector(rhat, SUN_R * (1 + SUN_ALTITUDE));
    // the limb sits this far below level; the nose dips to put it across the windscreen
    const dip = Math.acos(1 / (1 + SUN_ALTITUDE));
    // (a phone's windscreen is a short strip at the top of a tall view, so it dips further)
    const pitch = dip + THREE.MathUtils.degToRad(portrait ? 15.5 : 11);
    const dir = forward.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(rhat, -Math.sin(pitch));
    return { pos, quat: this.lookQuat(pos, pos.clone().add(dir), rhat) };
  }

  // -------------------------------------------------------------------- loop

  private tick = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    this.uTime.value += dt;

    const moving = this.phase === "overview" || this.phase === "loading";
    this.orbitRate += ((moving ? 1 : 0) - this.orbitRate) * (1 - Math.exp(-dt * 5));

    for (const w of this.worlds) {
      w.angle += w.speed * dt * this.orbitRate;
      w.center.set(Math.cos(w.angle) * w.orbitR, 0, Math.sin(w.angle) * w.orbitR);
      w.group.position.copy(w.center);
      const landedHere = w.spec.id === this.activeId && this.phase !== "overview";
      w.spinRate += ((landedHere ? 0 : 1) - w.spinRate) * (1 - Math.exp(-dt * 4));
      w.mesh.rotation.y += w.style.spin * dt * w.spinRate;
      const hovered = this.hoverId === w.spec.id;
      const targetOpacity = w.orbitOpacity * (hovered ? 1.9 : 1);
      w.orbitMat.opacity += (targetOpacity - w.orbitMat.opacity) * (1 - Math.exp(-dt * 8));
      if (w.halo && w.haloMat) {
        w.halo.position.copy(w.center);
        w.halo.quaternion.copy(this.camera.quaternion);
        const d = this.camera.position.distanceTo(w.center);
        const far = smooth(w.style.radius * 3.5, w.style.radius * 12, d);
        // the soft aura is a hover highlight only: it fades in under the pointer and out again
        const glow = w.haloMat.uniforms.uIntensity;
        glow.value += ((hovered ? 0.67 * far * w.appear : 0) - glow.value) * (1 - Math.exp(-dt * 7));
        w.halo.visible = glow.value > 0.002;
      }
    }
    this.dust.rotation.y -= 0.014 * dt * this.orbitRate;
    const haze = this.dustMat.uniforms.uHaze;
    haze.value += (this.hazeTarget - haze.value) * (1 - Math.exp(-dt * 6));

    if (this.phase === "loading") this.updateIntro(dt);
    if (this.flight) this.updateFlight(dt);
    if (this.controls.enabled) this.controls.update();

    this.sky.position.copy(this.camera.position);
    // the star turns slowly, carrying its spots, loops and corona round with it
    this.sun.rotation.y -= 0.012 * dt;
    this.coronaMat.uniforms.uSpin.value = this.sun.rotation.y;
    this.corona.quaternion.copy(this.camera.quaternion);
    // From a ship holding station just above the surface the outer corona is all around
    // it, and would fill the windscreen with haze. Thin it there so the limb, the loops
    // and the stars stay sharp; the bright skin along the limb is left as it is.
    this.coronaMat.uniforms.uOuter.value = this.overSun
      ? THREE.MathUtils.lerp(SUN_OUTER_NEAR, 1, smooth(SUN_R * 2, SUN_R * 4, this.camera.position.distanceTo(this.sunPos)))
      : 1;
    {
      const far = smooth(SUN_R * 3.5, SUN_R * 12, this.camera.position.distanceTo(this.sunPos));
      const lit = this.hoverId === SUN_ID ? 0.67 * far * (this.sun.scale.x / SUN_R) : 0;
      const glow = this.sunHaloMat.uniforms.uIntensity;
      glow.value += (lit - glow.value) * (1 - Math.exp(-dt * 7));
      this.sunHalo.visible = glow.value > 0.002;
      this.sunHalo.quaternion.copy(this.camera.quaternion);
    }
    this.dustMat.uniforms.uScale.value = this.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));

    if (this.warp.visible) {
      this.warpTravel += this.warpSpeed * dt;
      this.warpMat.uniforms.uTravel.value = this.warpTravel;
    }

    // ease the head-turn in while parked, and back to centre for the climb out
    const look = this.surfacePanoMat.uniforms.uLook.value as THREE.Vector2;
    // the body the ship is holding station over, if it is not on the ground
    const station = this.deckWorld ? this.deckWorld.center : this.overSun ? this.sunPos : null;
    const parked = this.phase === "landed" && (!!this.photo?.pano || !!station);
    const ease = 1 - Math.exp(-dt * 3.2);
    look.x += ((parked ? this.lookTarget.x : 0) - look.x) * ease;
    look.y += ((parked ? this.lookTarget.y : 0) - look.y) * ease;
    // Over a giant or the star, the body, its rings and the sky are all really
    // there, so the camera itself turns.
    if (station && (this.phase === "landed" || this.phase === "jumpOut")) {
      if (!this.flight) this.camera.quaternion.copy(this.landedQuat);
      if (Math.abs(look.x) + Math.abs(look.y) > 1e-5) {
        // turn about straight up from the body, so the horizon stays level
        const up = this.landedPos.clone().sub(station).normalize();
        this.camera.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(up, -look.x));
        this.camera.rotateX(look.y);
      }
    }

    this.updateLabels();
    this.stepBake();
    this.placePorthole();
    this.renderGlowMask(dt);
    if (this.skyPreviewDue) {
      const done = this.skyPreviewDue;
      this.skyPreviewDue = null;
      this.previewSky(done);
    }
    // the buffer the finished frame is in when the output pass puts it on screen
    const shown = this.composer.readBuffer;
    this.composer.render(dt);
    if (this.skyStale && this.phase === "landed" && !this.flight && !this.bake) {
      this.skyStale = false;
      this.captureSky(shown, [(pixels) => pixels && !this.disposed && this.opts.onSky?.(pixels)]);
    }
    this.paintPorthole();
  };

  private sizeGlowMask() {
    this.glowMask.setSize(
      Math.max(1, Math.round(this.width * this.pixelRatio)),
      Math.max(1, Math.round(this.height * this.pixelRatio)),
    );
  }

  // White everywhere, black where a planet is in front of everything else.
  // The sun is drawn into depth only, so a planet behind it leaves no hole.
  private renderGlowMask(dt: number) {
    // On the ground the landscape is a flat layer over the planet, so the mask
    // would cut the glow along the hidden sphere; it is only for views from space.
    const want = this.phase === "landed" || this.surface.visible ? 0 : 1;
    const amount = this.glowMaskAmount;
    amount.value += (want - amount.value) * (1 - Math.exp(-dt * 6));
    if (amount.value < 0.01) return;
    const r = this.renderer;
    const background = this.scene.background;
    const layers = this.camera.layers.mask;
    const autoClear = r.autoClear;
    this.scene.background = null;
    r.setRenderTarget(this.glowMask);
    r.setClearColor(0xffffff, 1);
    r.clear(true, true, false);
    r.autoClear = false;
    this.scene.overrideMaterial = this.maskSunMat;
    this.camera.layers.set(MASK_SUN_LAYER);
    r.render(this.scene, this.camera);
    this.scene.overrideMaterial = this.maskPlanetMat;
    this.camera.layers.set(MASK_PLANET_LAYER);
    r.render(this.scene, this.camera);
    this.scene.overrideMaterial = null;
    this.camera.layers.mask = layers;
    this.scene.background = background;
    r.autoClear = autoClear;
    r.setClearColor(0x000000, 1);
    r.setRenderTarget(null);
  }

  private setAppear(w: World, a: number) {
    if (a === w.appear) return;
    w.appear = a;
    const s = Math.max(a, 0.0001);
    w.group.scale.setScalar(s);
    const R = w.style.radius * s;
    w.uRadius.value = R;
    if (w.style.ring) {
      w.uRing.value.x = R * w.style.ring.inner;
      w.uRing.value.y = R * w.style.ring.outer;
      w.uInner.value = R * w.style.ring.inner;
      w.uOuter.value = R * w.style.ring.outer;
    }
  }

  private updateIntro(dt: number) {
    this.introT += dt * this.introSpeed;
    const t = this.introT;
    const END = 8.2;

    const starFade = smooth(0, 1.3, t);
    this.starMat.uniforms.uFade.value = starFade;
    this.virgoStarMat.uniforms.uFade.value = starFade;
    this.dustMat.uniforms.uBuild.value = clamp01((t - 0.2) / 4.3);

    const sunK = easeOutCubic(clamp01((t - 1.0) / 1.7));
    const sunR = Math.max(SUN_R * sunK, 0.0001);
    this.sun.scale.setScalar(sunR);
    this.sunMat.uniforms.uIntensity.value = SUN_GLOW * sunK;
    // the corona grows with the star, so it never hangs off an empty ring while igniting
    this.corona.scale.setScalar(sunR * CORONA_SIZE);
    this.coronaMat.uniforms.uRadius.value = sunR;
    this.coronaMat.uniforms.uIntensity.value = CORONA_GLOW * sunK;

    const n = this.worlds.length;
    this.worlds.forEach((w, i) => {
      const ringStart = 2.4 + (i * 2.2) / n;
      const ringK = easeInOutCubic(clamp01((t - ringStart) / 0.95));
      w.orbit.geometry.instanceCount = Math.floor(ringK * 240);
      const k = clamp01((t - ringStart - 0.45) / 0.85);
      this.setAppear(w, k <= 0 ? 0 : k >= 1 ? 1 : Math.max(0.0001, easeOutBack(k)));
    });

    const virgoK = clamp01((t - 4.9) / 2.7);
    this.virgoLines.geometry.instanceCount = Math.floor(virgoK * this.virgoSegments);
    this.virgoStarMat.uniforms.uReveal.value = virgoK * 0.92 + smooth(0.95, 1, virgoK) * 0.4;
    if (this.dom.virgo) this.dom.virgo.dataset.on = virgoK > 0.82 ? "1" : "0";

    this.placeIntroCamera(t / 6.6);

    const stage =
      t < 1.0
        ? "Scattering starlight"
        : t < 2.4
          ? "Igniting the central star"
          : t < 4.9
            ? "Charting orbits"
            : t < 7.6
              ? "Connecting Virgo"
              : "Systems ready";
    const pct = Math.round(clamp01(t / 7.9) * 100);
    if (pct !== this.lastPct || stage !== this.lastStage) {
      this.lastPct = pct;
      this.lastStage = stage;
      this.opts.onLoad(pct / 100, stage);
    }

    if (t >= END) {
      this.worlds.forEach((w) => {
        this.setAppear(w, 1);
        w.orbit.geometry.instanceCount = 240;
      });
      const home = this.homePose();
      this.saved.pos.copy(home.pos);
      this.saved.target.copy(home.target);
      this.returnToOverview();
    }
  }

  private setWarp(stretch: number, intensity: number, speed: number) {
    this.warp.visible = intensity > 0.002;
    this.warpMat.uniforms.uStretch.value = stretch;
    this.warpMat.uniforms.uIntensity.value = intensity * 2.4;
    this.warpSpeed = speed;
  }

  private setFlash(v: number) {
    if (this.dom.flash) this.dom.flash.style.opacity = v <= 0.001 ? "0" : v.toFixed(3);
  }

  private setFov(fov: number) {
    if (Math.abs(this.camera.fov - fov) < 0.01) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private updateFlight(dt: number) {
    const f = this.flight!;
    const slow = this.opts.reducedMotion;
    f.t += dt;

    if (f.kind === "fly") {
      const k = clamp01(f.t / f.duration);
      const e = easeInOutCubic(k);
      this.camera.position.lerpVectors(f.p0, f.p1, e);
      const q1 = this.lookQuat(this.camera.position, f.target);
      this.camera.quaternion.slerpQuaternions(f.q0, q1, easeInOutCubic(clamp01(k * 1.35)));
      if (k >= 1) {
        this.flight = null;
        f.done();
      }
      return;
    }

    if (f.kind === "jumpIn") {
      const T1 = slow ? 0.3 : 0.75;
      const T2 = slow ? 0.9 : 2.35;
      const T3 = slow ? 1.6 : 3.7;
      const C = f.body.center;
      const world = f.body.world;
      const qLook = this.lookQuat(f.p0, C);
      if (f.t < T1) {
        const k = easeInOutCubic(f.t / T1);
        this.camera.quaternion.slerpQuaternions(f.q0, qLook, k);
        // a small pull back before the jump
        const back = f.p0.clone().sub(C).normalize();
        this.camera.position.copy(f.p0).addScaledVector(back, k * 2.5);
      } else if (f.t < T2) {
        const k = (f.t - T1) / (T2 - T1);
        const back = f.p0.clone().sub(C).normalize();
        const pA = f.p0.clone().addScaledVector(back, 2.5);
        const pB = C.clone().addScaledVector(back, f.body.radius * 5);
        this.camera.position.lerpVectors(pA, pB, Math.pow(k, 4));
        this.camera.quaternion.copy(qLook);
        this.setWarp(slow ? 0 : easeInCubic(k), slow ? 0 : clamp01(k * 2.5), 40 + 900 * k * k);
        this.setFov(45 + (slow ? 0 : 58 * k * k));
        this.setFlash(smooth(0.72, 1, k));
      } else {
        if (!f.cut) {
          f.cut = true;
          const pose = world ? this.landingPose(world) : { ...this.sunPose(f.p0), site: null };
          this.landedPos.copy(pose.pos);
          this.landedQuat.copy(pose.quat);
          this.photoWanted = world;
          this.photo = null;
          if (world && this.showPhoto(world)) {
            // the photograph is the whole view
          } else if (world && pose.site) {
            this.showSurface(world, pose.site, pose.pos, pose.quat);
            this.setNear(0.008);
          } else {
            // a giant or the star: the body itself is the view
            this.bake = null;
            this.surface.visible = false;
          }
          this.setDeck(world?.style.deck ? world : null);
          this.overSun = !world;
          // seen from inside the disc the diffuse glow would wash out the sky
          this.hazeTarget = 0.3;
          // orbit guides are a map overlay; they do not belong in a real sky
          for (const w of this.worlds) w.orbit.visible = false;
          // read the sky for the cockpit's lighting from this frame, under the flash
          this.settledSky = new Promise((resolve) => (this.skyPreviewDue = resolve));
          this.skyStale = false;
          this.revealHold = performance.now() + 650;
          this.setPhase("landed");
        }
        // The flash stays at full white until the cockpit behind it is ready to be
        // seen (see revealReady): the clock stops just short of where it starts to fade.
        if (this.revealHold) {
          if (performance.now() > this.revealHold) this.revealHold = 0;
          else f.t = Math.min(f.t, T2 + 0.12 * (T3 - T2));
        }
        const k = clamp01((f.t - T2) / (T3 - T2));
        this.camera.position.copy(this.landedPos);
        this.camera.quaternion.copy(this.landedQuat);
        // the jolt of dropping out of the jump
        const jolt = slow ? 0 : (1 - smooth(0, 0.6, k)) * 0.012;
        if (jolt > 0) {
          const tt = f.t * 38;
          this.camera.rotateX(Math.sin(tt) * jolt);
          this.camera.rotateZ(Math.cos(tt * 1.3) * jolt * 0.6);
        }
        this.setWarp(1 - smooth(0, 0.3, k), slow ? 0 : 1 - smooth(0.05, 0.4, k), 500);
        this.setFov(50 + (slow ? 0 : 26 * (1 - easeOutCubic(k))));
        this.setFlash(1 - smooth(0.12, 0.8, k));
        if (k >= 1) {
          this.setWarp(0, 0, 0);
          this.setFlash(0);
          this.setFov(50);
          this.flight = null;
        }
      }
      return;
    }

    if (f.kind === "jumpOut") {
      const T0 = slow ? 0.25 : 0.55;
      const T1 = slow ? 0.8 : 2.0;
      const T2 = slow ? 1.5 : 3.6;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(f.q0);
      const qUp = f.q0.clone().premultiply(new THREE.Quaternion().setFromAxisAngle(right, THREE.MathUtils.degToRad(f.lift)));
      if (f.t < T0 && this.photo && !this.photo.pano) {
        // A photograph has no depth, so it cannot fall away under the ship the
        // way rendered ground does. It surges towards the ship as the engines
        // fire and is gone inside the launch flash; the nose lifts only once
        // the flash has covered the view, so the sky never slides behind it.
        const k = f.t / T0;
        const gone = k >= 0.5;
        this.surface.visible = !gone;
        this.surfacePhotoMat.uniforms.uZoom.value = 1 + 0.16 * easeInCubic(Math.min(1, k / 0.5));
        this.camera.position.copy(f.p0);
        this.camera.quaternion.slerpQuaternions(f.q0, qUp, easeInOutCubic(clamp01((k - 0.5) / 0.5)));
        this.setFlash(0.92 * smooth(0.05, 0.5, k) * (1 - smooth(0.6, 1, k)));
      } else if (f.t < T0) {
        const k = easeInOutCubic(f.t / T0);
        this.camera.position.copy(f.p0);
        this.camera.quaternion.slerpQuaternions(f.q0, qUp, k);
        // a panorama surrounds the ship, so the ground drops away by itself as
        // the nose lifts; its sky thins out to space on the way up
        if (this.photo?.pano) this.surfacePanoMat.uniforms.uFade.value = 1 - smooth(0.45, 1, f.t / T0);
        // the landscape is a picture of the parked view: slide it down the
        // screen by as much as the nose has lifted
        const lift = Math.tan(THREE.MathUtils.degToRad(f.lift) * k) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
        this.uSurfaceDrop.value = lift * 0.5;
      } else if (f.t < T1) {
        // the ground is below and behind the ship from here on
        this.photoWanted = null;
        this.photo = null;
        this.surface.visible = false;
        this.bake = null;
        const k = (f.t - T0) / (T1 - T0);
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(qUp);
        this.camera.quaternion.copy(qUp);
        this.camera.position.copy(f.p0).addScaledVector(fwd, Math.pow(k, 3) * 60);
        this.setWarp(slow ? 0 : easeInCubic(k), slow ? 0 : clamp01(k * 2.5), 40 + 900 * k * k);
        this.setFov(50 + (slow ? 0 : 55 * k * k));
        this.setFlash(smooth(0.72, 1, k));
      } else {
        if (!f.cut) {
          f.cut = true;
          this.surface.visible = false;
          this.bake = null;
          this.setNear(NEAR);
          this.hazeTarget = 1;
          for (const w of this.worlds) w.orbit.visible = true;
          const back = this.saved.pos.clone().sub(this.saved.target).normalize();
          f.from.copy(this.saved.pos).addScaledVector(back, 380);
        }
        const k = clamp01((f.t - T1) / (T2 - T1));
        this.camera.position.lerpVectors(f.from, this.saved.pos, easeOutExpo(k));
        this.camera.quaternion.copy(this.lookQuat(this.camera.position, this.saved.target));
        this.setWarp(1 - smooth(0, 0.4, k), slow ? 0 : 1 - smooth(0.1, 0.5, k), 600 * (1 - k));
        this.setFov(45 + (slow ? 0 : 60 * (1 - easeOutCubic(k))));
        this.setFlash(1 - smooth(0.08, 0.6, k));
        if (k >= 1) {
          this.setWarp(0, 0, 0);
          this.setFlash(0);
          this.flight = null;
          this.returnToOverview();
        }
      }
    }
  }

  private updateLabels() {
    const show = this.phase === "overview" || this.phase === "loading";
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const pxPerUnit = this.height / (2 * half);
    const cam = this.camera.position;
    const v = new THREE.Vector3();

    // every body as a disc on screen, with how far away it is
    const discs: { center: THREE.Vector3; x: number; y: number; r: number; dist: number }[] = [];
    if (show) {
      const add = (center: THREE.Vector3, radius: number) => {
        v.copy(center).project(this.camera);
        if (v.z >= 1 || v.z <= -1) return;
        const dist = cam.distanceTo(center);
        discs.push({
          center,
          x: (v.x * 0.5 + 0.5) * this.width,
          y: (-v.y * 0.5 + 0.5) * this.height,
          // the outline of a sphere seen in perspective is a little wider than r / d
          r: (radius / Math.sqrt(Math.max(dist * dist - radius * radius, 1e-6))) * pxPerUnit,
          dist,
        });
      };
      add(this.sunPos, SUN_R);
      for (const w of this.worlds) if (w.appear > 0.6) add(w.center, w.style.radius);
    }

    const place = (el: HTMLElement | undefined | null, world: THREE.Vector3, radius: number, below: boolean, on: boolean) => {
      if (!el) return;
      v.copy(world).project(this.camera);
      const visible = on && show && v.z < 1 && v.z > -1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15;
      if (!visible) {
        if (el.style.visibility !== "hidden") el.style.visibility = "hidden";
        return;
      }
      const dist = cam.distanceTo(world);
      const rpx = (radius / dist) * pxPerUnit;
      const x = (v.x * 0.5 + 0.5) * this.width;
      const y = (-v.y * 0.5 + 0.5) * this.height + (below ? rpx : -rpx);
      el.style.visibility = "visible";
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, ${below ? "0" : "-100%"})`;

      // A label lives at its own body's depth. Any body nearer the camera cuts
      // its disc out of the label, so the text passes behind the planet and the
      // part that is not covered stays readable.
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = x - w / 2;
      const top = below ? y : y - h;
      let mask = "";
      for (const d of discs) {
        if (d.center === world || d.dist >= dist) continue;
        const nx = Math.max(left, Math.min(d.x, left + w));
        const ny = Math.max(top, Math.min(d.y, top + h));
        if ((d.x - nx) ** 2 + (d.y - ny) ** 2 > d.r * d.r) continue;
        const cut = `radial-gradient(circle at ${(d.x - left).toFixed(1)}px ${(d.y - top).toFixed(1)}px, transparent ${d.r.toFixed(1)}px, #000 ${(d.r + 1.5).toFixed(1)}px)`;
        mask = mask ? `${mask}, ${cut}` : cut;
      }
      if (el.dataset.mask !== mask) {
        el.dataset.mask = mask;
        el.style.setProperty("-webkit-mask-image", mask || "none");
        el.style.setProperty("mask-image", mask || "none");
      }
    };
    for (const w of this.worlds) {
      const extra = w.style.ring ? 1.25 : 1;
      place(this.dom.labels.get(w.spec.id), w.center, w.style.radius * extra, false, w.appear > 0.6);
    }
    place(this.dom.labels.get(SUN_ID), this.sunPos, SUN_R, true, this.sun.scale.x > SUN_R * 0.9);
    if (this.dom.virgo) {
      v.copy(this.virgoAnchor).add(cam);
      place(this.dom.virgo, v, 0, false, true);
    }
  }

  // ------------------------------------------------------------- interaction

  private setPhase(phase: Phase) {
    this.phase = phase;
    this.opts.onPhase(phase, this.activeId);
  }

  private setHover(id: string | null) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.opts.canvas.style.cursor = id ? "pointer" : "";
    if (id) this.warmPhoto(id);
    this.opts.onHover(id);
  }

  /** Lets a focused or hovered label light up the same ring as the planet. */
  highlight(id: string | null) {
    if (this.phase === "overview") this.setHover(id);
  }

  private pick(clientX: number, clientY: number): string | null {
    const rect = this.opts.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const ray = this.raycaster.ray;
    const hit = new THREE.Vector3();
    let best: string | null = null;
    let bestT = Infinity;
    const test = (id: string, center: THREE.Vector3, radius: number) => {
      const dist = this.camera.position.distanceTo(center);
      // widen small, far targets so they stay easy to hit
      const r = Math.max(radius * 1.25, dist * 0.016);
      if (ray.intersectSphere(new THREE.Sphere(center, r), hit)) {
        const t = hit.distanceTo(this.camera.position);
        if (t < bestT) {
          bestT = t;
          best = id;
        }
      }
    };
    for (const w of this.worlds) test(w.spec.id, w.center, w.style.radius);
    test(SUN_ID, this.sunPos, SUN_R);
    return best;
  }

  private onPointerMove = (e: PointerEvent) => {
    if (this.phase !== "overview" || this.flight) return;
    if (e.buttons !== 0) return;
    this.setHover(this.pick(e.clientX, e.clientY));
  };

  private onPointerDown = (e: PointerEvent) => {
    this.pointer.downX = e.clientX;
    this.pointer.downY = e.clientY;
    this.pointer.downT = performance.now();
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.phase !== "overview" || this.flight) return;
    const moved = Math.hypot(e.clientX - this.pointer.downX, e.clientY - this.pointer.downY);
    if (moved > 6 || performance.now() - this.pointer.downT > 600) return;
    const id = this.pick(e.clientX, e.clientY);
    if (id) this.landOn(id);
  };

  private onPointerLeave = () => {
    this.setHover(null);
  };

  private resize() {
    if (this.disposed) return;
    const parent = this.opts.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h);
    this.sizeGlowMask();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.warpMat.uniforms.uResolution.value.set(w * this.pixelRatio, h * this.pixelRatio);
    this.warpMat.uniforms.uWidth.value = 1.3 * this.pixelRatio;
    this.starMat.uniforms.uPixelRatio.value = this.pixelRatio;
    this.virgoStarMat.uniforms.uPixelRatio.value = this.pixelRatio;
    this.dustMat.uniforms.uPixelRatio.value = this.pixelRatio;
    if (this.deckWorld) this.setDeck(this.deckWorld);
    // the parked view is a picture of one canvas size: render it again
    if (this.surface.visible) {
      if (this.photo) this.fitPhoto();
      else this.startBake(this.bakeQuad.material as THREE.ShaderMaterial);
      if (this.phase === "landed") this.skyStale = true;
    }
  }
}
