import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CSSProperties,
  FocusEvent as ReactFocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { GalaxyEngine, SUN_ID, worldLook, type Phase, type WorldSpec } from "./GalaxyEngine";
import { MIN_ORBITS, PLANET_KINDS, bio, projects, type Project } from "../../data/projects";
import { attachLiquidGlass } from "./liquidGlass";
import "./galaxy.css";

interface WorldView extends WorldSpec {
  project: Project | null;
  kind: string;
  accent: string;
  /** the colour of the sky over the landing site: it lights the cockpit */
  sky: string;
  /** a giant with no ground: the ship holds station over its cloud */
  deck: boolean;
  orbit: number;
}

/** The central star stands for Rachel herself. The ship holds station over it, as over a giant. */
const SUN_WORLD: WorldView = {
  id: SUN_ID,
  name: bio.name,
  placeholder: false,
  project: null,
  kind: "Central star",
  accent: "#ffb45e",
  sky: "#ffab5c",
  deck: false,
  orbit: 0,
};

/** What the two cockpit screens show for a world: the pictures on the monitor, the links on the terminal. */
interface Readout {
  gallery: { src: string; alt: string }[];
  fit: "cover" | "contain";
  links: { label: string; href: string; external?: boolean }[];
}

const NO_READOUT: Readout = { gallery: [], fit: "cover", links: [] };

function readoutFor(world: WorldView | null): Readout {
  if (!world) return NO_READOUT;
  if (world.id === SUN_ID) {
    return {
      gallery: [{ src: bio.portrait, alt: bio.portraitAlt }],
      fit: "cover",
      links: bio.links.map((l) => ({ ...l, external: true })),
    };
  }
  const p = world.project;
  if (!p) return NO_READOUT;
  return {
    gallery: p.gallery?.length ? p.gallery : [{ src: p.image, alt: p.imageAlt }],
    fit: p.fit ?? "cover",
    links: p.link ? [p.link] : [],
  };
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

// In development, /?demo=5 fills that many orbits with stand-in projects
// so every planet type can be looked at before the real projects exist.
function demoProjects(): Project[] {
  if (!import.meta.env.DEV || typeof window === "undefined") return [];
  const n = Number(new URLSearchParams(window.location.search).get("demo") ?? 0);
  if (!n || !projects.length) return [];
  return Array.from({ length: Math.max(0, Math.min(10, n) - projects.length) }, (_, i) => ({
    ...projects[i % projects.length],
    id: `demo-${i + 1}`,
    name: `Demo project ${i + 1}`,
    tagline: "Stand-in entry, visible in development only",
    link: undefined,
    planet: undefined,
  }));
}

function buildWorlds(): WorldView[] {
  const list = [...projects, ...demoProjects()];
  const total = Math.max(MIN_ORBITS, list.length);
  let placeholderIndex = 0;
  return Array.from({ length: total }, (_, i) => {
    const project = list[i] ?? null;
    const placeholder = !project;
    const style = project?.planet ? PLANET_KINDS.indexOf(project.planet) : undefined;
    const look = worldLook(i, placeholder, placeholder ? placeholderIndex++ : 0, style);
    return {
      id: project ? project.id : `empty-orbit-${i + 1}`,
      name: project ? project.name : `Orbit ${ROMAN[i] ?? i + 1}`,
      placeholder,
      style,
      project,
      kind: look.kind,
      accent: look.accent,
      sky: look.sky,
      deck: look.deck,
      orbit: i + 1,
    };
  });
}

interface TermLine {
  text: string;
  /** "gap" is the space between paragraphs: half a line, where an empty line is a whole one */
  tone?: "cmd" | "key" | "dim" | "body" | "gap";
}

function terminalLines(world: WorldView): TermLine[] {
  if (world.id === SUN_ID) {
    return [
      { text: "> whoami", tone: "cmd" },
      { text: bio.name, tone: "key" },
      { text: bio.role, tone: "dim" },
      ...bio.paragraphs.flatMap((text): TermLine[] => [{ text: "", tone: "gap" }, { text, tone: "body" }]),
      { text: "", tone: "gap" },
    ];
  }
  const p = world.project;
  if (!p) {
    return [
      { text: "> scan --surface", tone: "cmd" },
      { text: `${world.name}: no project found`, tone: "key" },
      { text: "" },
      { text: "Nothing has been built here yet.", tone: "dim" },
      { text: "This orbit is reserved for a future project. Its planet stays dark until one arrives.", tone: "body" },
    ];
  }
  const lines: TermLine[] = [
    { text: `> open ${p.id}`, tone: "cmd" },
    { text: p.name, tone: "key" },
    { text: p.tagline, tone: "dim" },
    { text: "" },
    { text: p.description, tone: "body" },
  ];
  if (p.tech?.length) lines.push({ text: "" }, { text: `Toolkit: ${p.tech.join(" / ")}`, tone: "dim" });
  return lines;
}

/**
 * What the mission computer has typed so far. It is a component of its own so that
 * each character typed redraws these few lines, and not the whole cockpit around them.
 */
const TerminalText = memo(function TerminalText({
  lines,
  links,
  on,
  startAt,
  instant,
}: {
  lines: TermLine[];
  links: Readout["links"];
  on: boolean;
  /** when to start typing, on the page's clock; null while that is not yet known */
  startAt: number | null;
  instant: boolean;
}) {
  const { count, done } = useTypewriter(lines, on, startAt, instant);
  // A terminal follows its output: when the text runs past the bottom of the tube it
  // scrolls up, so the line being typed, and the links after it, are never out of sight.
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bodyRef.current;
    if (el && on) el.scrollTop = el.scrollHeight;
  }, [count, done, on]);

  // only lines the typewriter has reached are rendered, so the caret follows the text
  let budget = count;
  const rendered: React.ReactNode[] = [];
  for (let i = 0; i < lines.length && budget > 0; i++) {
    const line = lines[i];
    rendered.push(
      <p key={i} className="gx-term-line" data-tone={line.tone ?? "body"}>
        {line.text.slice(0, budget) || "\u00a0"}
      </p>,
    );
    budget -= line.text.length + 1;
  }

  return (
    <div className="gx-term-body" ref={bodyRef}>
      {rendered}
      {done && links.length > 0 && (
        <p className="gx-term-line" data-tone="cmd">
          {"> "}
          {links.map((link, i) => (
            <span key={link.href}>
              {i > 0 && " / "}
              <a
                className="gx-term-link"
                href={link.href}
                target={link.external ? "_blank" : undefined}
                rel={link.external ? "noreferrer" : undefined}
                onClick={(e) => e.stopPropagation()}
                tabIndex={on ? 0 : -1}
              >
                {link.label}
              </a>
            </span>
          ))}
        </p>
      )}
      <p className="gx-term-line" data-tone="cmd">
        {done ? "> " : ""}
        <span className="gx-caret" />
      </p>
    </div>
  );
});

function useTypewriter(lines: TermLine[], active: boolean, startAt: number | null, instant: boolean) {
  const total = useMemo(() => lines.reduce((n, l) => n + l.text.length + 1, 0), [lines]);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!active) {
      setCount(0);
      return;
    }
    if (instant) {
      setCount(total);
      return;
    }
    if (startAt === null) return;
    let raf = 0;
    const start = startAt;
    const step = (now: number) => {
      const c = Math.max(0, Math.floor(((now - start) / 1000) * 110));
      setCount(Math.min(total, c));
      if (c < total) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [active, startAt, instant, total]);
  return { count, done: count >= total };
}

// decorative cockpit hardware
const ROOF_RIVETS = Array.from({ length: 18 }, (_, i) => 290 + i * 60);
const ROOF_SEAMS = [500, 800, 1100];
const ANNUNCIATORS: [string, "ok" | "warn" | "off"][] = [
  ["Pwr", "ok"],
  ["Nav", "ok"],
  ["Com", "ok"],
  ["Env", "ok"],
  ["Fuel", "warn"],
  ["Aux", "off"],
];
const KEYPAD = ["1", "2", "3", "A", "4", "5", "6", "B", "7", "8", "9", "C"];

/** How long a feed key stays down when it is worked from the keyboard, in ms. */
const KEY_TRAVEL_MS = 130;

/**
 * One of the two round keys beside the monitor: a steel cap in a collar, with a backlit
 * arrow. The cap goes down under the pointer for as long as it is held, and for a moment
 * when the key is worked from the keyboard.
 */
function FeedKey({
  dir,
  label,
  enabled,
  onStep,
}: {
  dir: "up" | "down";
  label: string;
  enabled: boolean;
  onStep: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const arrow = dir === "up" ? "M12 7 L18.2 16.6 H5.8 Z" : "M12 17 L18.2 7.4 H5.8 Z";
  return (
    <button
      type="button"
      className="gx-feedkey"
      data-pressed={pressed ? "1" : "0"}
      aria-label={label}
      tabIndex={enabled ? 0 : -1}
      onClick={(e) => {
        e.stopPropagation();
        onStep();
        setPressed(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setPressed(false), KEY_TRAVEL_MS);
      }}
    >
      <span className="gx-feedkey-cap">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path className="gx-feedkey-window" d={arrow} />
          <path className="gx-feedkey-lamp" d={arrow} />
        </svg>
      </span>
    </button>
  );
}

/** A panel label: a riveted placard strip with its legend engraved and paint-filled. */
function Placard({ children }: { children: string }) {
  return (
    <span className="gx-placard">
      <span className="gx-engraved">{children}</span>
    </span>
  );
}

/** A domed rivet with the shadow it throws. */
function Rivet({ x, y, r = 3.4 }: { x: number; y: number; r?: number }) {
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
      <ellipse className="gx-fx-shadow" cy={r * 0.45} rx={r * 1.25} ry={r * 1.1} />
      <circle r={r} fill="url(#gx-rivet-g)" stroke="#030405" strokeWidth={0.6} />
    </g>
  );
}

/** A hex bolt on a washer. `turn` is how far round it happened to stop when it was torqued. */
function HexBolt({ x, y, r = 4.2, turn = 0 }: { x: number; y: number; r?: number; turn?: number }) {
  const points = Array.from({ length: 6 }, (_, i) => {
    const t = (Math.PI / 3) * i + (turn * Math.PI) / 180;
    return `${(Math.cos(t) * r).toFixed(2)},${(Math.sin(t) * r).toFixed(2)}`;
  }).join(" ");
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
      <ellipse className="gx-fx-shadow" cy={r * 0.5} rx={r * 1.5} ry={r * 1.35} />
      <circle r={r * 1.36} fill="url(#gx-washer-g)" stroke="#030405" strokeWidth={0.6} />
      <polygon points={points} fill="url(#gx-hex-g)" stroke="#07080a" strokeWidth={0.6} strokeLinejoin="round" />
      <circle r={r * 0.6} fill="url(#gx-rivet-g)" />
    </g>
  );
}

// A windscreen strut runs from the roof beam down behind the console. Its outer face is
// steel in shadow, its inner face an aluminium trim in four plates.
const STRUT_TILT = 16.4; // degrees off vertical: the brushing follows the strut
const STRUT_JOINTS = [0.02, 0.25, 0.5, 0.75, 0.985];
/** A point on the trim: `t` runs down the strut, `u` across it towards the glass. */
const trimPoint = (t: number, u: number): [number, number] => {
  const ax = 262 - 166 * t;
  const ay = 44 + 516 * t;
  return [ax + (326 - 136 * t - ax) * u, ay + (48 + 512 * t - ay) * u];
};

/** The faces of one strut. Drawn inside the paint-grain filter. */
function StrutFaces() {
  return (
    <>
      <polygon points="214,52 262,44 96,560 36,560" fill="url(#gx-strut-dark)" />
      <g transform={`rotate(${STRUT_TILT} 262 44)`}>
        <g filter="url(#gx-brushed)">
          <g transform={`rotate(${-STRUT_TILT} 262 44)`}>
            <polygon points="262,44 326,48 190,560 96,560" fill="url(#gx-strut-lit)" />
          </g>
        </g>
      </g>
      <polygon points="326,48 337,49 203,560 190,560" fill="#040506" />
    </>
  );
}

/** What is fixed to a strut: plate joints, bolts, rivets, worn edges and the seal against the glass. */
function StrutFittings() {
  return (
    <>
      {STRUT_JOINTS.slice(1, -1).map((t) => {
        const [ax, ay] = trimPoint(t, 0);
        const [bx, by] = trimPoint(t, 1);
        return (
          <g key={t}>
            <path className="gx-seam" d={`M${ax} ${ay} L${bx} ${by}`} />
            <path className="gx-seam-hi" d={`M${ax + 1} ${ay + 3.2} L${bx - 1} ${by + 3.2}`} />
            <path className="gx-dustline" d={`M${ax + 4} ${ay + 5.4} L${bx - 6} ${by + 5.4}`} />
          </g>
        );
      })}
      {STRUT_JOINTS.slice(0, -1).flatMap((t0, i) => {
        const t1 = STRUT_JOINTS[i + 1];
        return [
          [t0 + 0.034, 0.24],
          [t0 + 0.034, 0.78],
          [t1 - 0.034, 0.24],
          [t1 - 0.034, 0.78],
        ].map(([t, u], j) => {
          const [x, y] = trimPoint(t, u);
          return <HexBolt key={`${i}-${j}`} x={x} y={y} turn={(i * 37 + j * 23) % 60} />;
        });
      })}
      {Array.from({ length: 13 }, (_, i) => 0.1 + i * 0.07).map((t) => (
        <Rivet key={t} x={238 - 172 * t} y={48 + 512 * t} r={3} />
      ))}
      <path className="gx-seam" d="M262 44 L96 560" />
      <path className="gx-wearline" d="M263.5 44 L97.5 560" />
      <path className="gx-wearline" d="M214 52 L36 560" style={{ strokeDashoffset: 23, strokeOpacity: 0.3 }} />
      {/* sky light: a wash across the trim from the glass side, then the lit edges and their bloom */}
      <g transform="translate(338.75 0) scale(-1 1)">
        <rect x="0" y="48" width="46" height="512" fill="url(#gx-glare-edge)" fillOpacity="0.3" transform="skewX(14.87)" />
      </g>
      <path className="gx-rim-glow" fill="none" d="M334 49 L200 560" />
      <path className="gx-rim-glow" fill="none" d="M214 52 L36 560" style={{ strokeOpacity: 0.16 }} />
      <path className="gx-rim" d="M214.6 52 L36.6 560" style={{ strokeOpacity: 0.34 }} />
      <path className="gx-rim" d="M337 49 L203 560" />
    </>
  );
}

/** The two screens that can be enlarged. */
type ZoomTarget = "terminal" | "monitor";

/**
 * The colour of the sky through the windscreen, from the pixels the engine hands over:
 * the upper middle of the frame it has just drawn, where the centre pane looks out. Bright
 * pixels count for more, so black space and stars do not drag a hazy sky towards grey.
 * Returns null when there is nothing to go on (open space).
 */
function skyColour(data: Uint8Array): string | null {
  let r = 0;
  let g = 0;
  let b = 0;
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255;
    const weight = lum * lum;
    r += data[i] * weight;
    g += data[i + 1] * weight;
    b += data[i + 2] * weight;
    total += weight;
  }
  if (total < (data.length / 4) * 0.004) return null;
  const peak = Math.max(r, g, b) / total;
  if (peak < 40) return null;
  // keep the hue, set the brightness: this is a light, not a paint sample
  const k = 236 / peak;
  const to = (v: number) => Math.round(Math.min(255, (v / total) * k));
  return `rgb(${to(r)} ${to(g)} ${to(b)})`;
}

/** True when two sky readings are too alike for the eye to tell apart. */
function sameSky(a: string, b: string): boolean {
  const pa = a.match(/\d+/g);
  const pb = b.match(/\d+/g);
  if (!pa || !pb || pa.length < 3 || pb.length < 3) return a === b;
  return [0, 1, 2].every((i) => Math.abs(Number(pa[i]) - Number(pb[i])) < 12);
}

function Cockpit({
  world,
  sky,
  skyEase,
  on,
  armed,
  typeAt,
  zoomed,
  reducedMotion,
  terminalRef,
  monitorRef,
  portholeRef,
  onToggleZoom,
  onDepart,
}: {
  world: WorldView | null;
  /** the sky as measured through the windscreen, once there is a reading */
  sky: string | null;
  /** whether a change of sky eases across, or is simply there */
  skyEase: boolean;
  on: boolean;
  /** the jump in is under way: the cockpit is drawn ahead of time, unseen */
  armed: boolean;
  /** when the mission computer starts typing (a time on the page's clock), once that is known */
  typeAt: number | null;
  zoomed: ZoomTarget | null;
  reducedMotion: boolean;
  terminalRef: React.RefObject<HTMLDivElement>;
  monitorRef: React.RefObject<HTMLDivElement>;
  /** receives the lower window's canvas, when the ship is over a giant */
  portholeRef: (el: HTMLCanvasElement | null) => void;
  onToggleZoom: (target: ZoomTarget) => void;
  onDepart: () => void;
}) {
  const lines = useMemo(() => (world ? terminalLines(world) : []), [world]);
  // over a giant the left screen is a pane of glass looking down on the cloud
  const windowed = !!world?.deck;
  const monitorName = windowed ? "Lower window" : "Visual feed";
  // nothing to stand on at the star either: the ship goes back to its orbit, not up through air
  const overStar = world?.id === SUN_ID;

  // The monitor's pictures are frames on one strip, wound up or down past the glass.
  // `frame` counts frames wound, and runs on in both directions: the strip is a loop.
  const { gallery, fit, links } = useMemo(() => readoutFor(world), [world]);
  const [frame, setFrame] = useState(0);
  useEffect(() => setFrame(0), [gallery]);
  const hasKeys = !windowed && gallery.length > 1;
  // the frame behind the glass, and two either side so one that is leaving is still there to be seen
  const slots = gallery.length > 1 ? [-2, -1, 0, 1, 2].map((d) => frame + d) : [frame];
  const pictureAt = (slot: number) => gallery[((slot % gallery.length) + gallery.length) % gallery.length];

  // A screen reached with the mouse or a finger shows no focus ring; one
  // reached with the keyboard still does.
  const byPointer = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      e.currentTarget.dataset.pointer = "1";
    },
    onBlur: (e: ReactFocusEvent<HTMLDivElement>) => {
      delete e.currentTarget.dataset.pointer;
    },
  };

  const onZoomKey = (target: ZoomTarget) => (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onToggleZoom(target);
    }
  };

  return (
    <div
      className="gx-cockpit"
      data-on={on ? "1" : "0"}
      data-armed={armed ? "1" : "0"}
      data-sky-ease={on && skyEase ? "1" : "0"}
      data-zoomed={zoomed ?? "0"}
      style={{ "--accent": world?.accent ?? "#8cc4ff", "--sky-src": sky ?? world?.sky ?? "#cfd6dc" } as CSSProperties}
      aria-hidden={!on}
      onClick={() => zoomed && onToggleZoom(zoomed)}
    >
      <div className="gx-glass" />
      <svg className="gx-canopy" viewBox="0 0 1600 560" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="gx-roof" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#08090b" />
            <stop offset="0.6" stopColor="#191d21" />
            <stop offset="1" stopColor="#2a3035" />
          </linearGradient>
          <linearGradient id="gx-strut-lit" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#22262a" />
            <stop offset="0.5" stopColor="#373d43" />
            <stop offset="1" style={{ stopColor: "color-mix(in srgb, var(--sky) 34%, #535c64)" }} />
          </linearGradient>
          <linearGradient id="gx-strut-dark" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#050607" />
            <stop offset="1" stopColor="#16191c" />
          </linearGradient>
          <linearGradient id="gx-hex-g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#cfd5da" />
            <stop offset="0.42" stopColor="#737b82" />
            <stop offset="1" stopColor="#272b2f" />
          </linearGradient>
          <linearGradient id="gx-washer-g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#7f878e" />
            <stop offset="0.45" stopColor="#3a4046" />
            <stop offset="1" stopColor="#121417" />
          </linearGradient>
          <radialGradient id="gx-rivet-g" cx="0.44" cy="0.26" r="0.85">
            <stop offset="0" stopColor="#a4acb3" />
            <stop offset="0.38" stopColor="#535b62" />
            <stop offset="1" stopColor="#14171a" />
          </radialGradient>
          {/* glass: a reflection band (soft on both sides) and the glare where a pane meets its frame */}
          <linearGradient id="gx-glare-band" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: "var(--sky)" }} stopOpacity="0" />
            <stop offset="0.3" style={{ stopColor: "var(--sky)" }} stopOpacity="1" />
            <stop offset="0.52" style={{ stopColor: "var(--sky)" }} stopOpacity="0.42" />
            <stop offset="1" style={{ stopColor: "var(--sky)" }} stopOpacity="0" />
          </linearGradient>
          <linearGradient id="gx-glare-edge" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: "var(--sky)" }} stopOpacity="1" />
            <stop offset="0.3" style={{ stopColor: "var(--sky)" }} stopOpacity="0.34" />
            <stop offset="1" style={{ stopColor: "var(--sky)" }} stopOpacity="0" />
          </linearGradient>
          <linearGradient id="gx-glare-top" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--sky)" }} stopOpacity="1" />
            <stop offset="0.3" style={{ stopColor: "var(--sky)" }} stopOpacity="0.34" />
            <stop offset="1" style={{ stopColor: "var(--sky)" }} stopOpacity="0" />
          </linearGradient>
          <radialGradient id="gx-glare-spot">
            <stop offset="0" style={{ stopColor: "var(--sky)" }} stopOpacity="1" />
            <stop offset="1" style={{ stopColor: "var(--sky)" }} stopOpacity="0" />
          </radialGradient>
          <clipPath id="gx-pane-mid">
            <polygon points="337,49 1263,49 1397,560 203,560" />
          </clipPath>
          <clipPath id="gx-pane-side">
            <polygon points="0,60 214,52 36,560 0,560" />
          </clipPath>
          {/* Engraved lettering, used by the placards (as a CSS filter). Paint thinned in streaks
              along the grain; inside each cut, a pixel of shadow under its upper wall; outside,
              a pixel of light on its lower lip. */}
          <filter id="gx-engrave" x="-3%" y="-30%" width="106%" height="170%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.03 1.3" numOctaves="2" seed="3" />
            <feColorMatrix type="matrix" values="1 0 0 0 0.45  1 0 0 0 0.45  1 0 0 0 0.45  0 0 0 0 1" result="grain" />
            <feComposite in="SourceGraphic" in2="grain" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="paint" />
            <feOffset in="SourceAlpha" dy="1" result="lower" />
            <feComposite in="SourceAlpha" in2="lower" operator="out" result="upperEdge" />
            <feFlood floodColor="#000" floodOpacity="0.48" />
            <feComposite in2="upperEdge" operator="in" result="innerShadow" />
            <feComposite in="lower" in2="SourceAlpha" operator="out" result="lowerLip" />
            <feFlood floodColor="#fff" floodOpacity="0.22" />
            <feComposite in2="lowerLip" operator="in" result="lipLight" />
            <feMerge>
              <feMergeNode in="lipLight" />
              <feMergeNode in="paint" />
              <feMergeNode in="innerShadow" />
            </feMerge>
          </filter>
          {/* powder coat: a fine orange-peel surface, lit from the windscreen, over every painted face */}
          <filter id="gx-grain" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="1.1 0.9" numOctaves="2" seed="11" />
            <feDiffuseLighting surfaceScale="1.5" diffuseConstant="1" lightingColor="#fff">
              <feDistantLight azimuth="90" elevation="50" />
            </feDiffuseLighting>
            <feColorMatrix type="matrix" values="0.9 0 0 0 -0.189  0.9 0 0 0 -0.189  0.9 0 0 0 -0.189  0 0 0 0 1" result="bump" />
            <feBlend in="bump" in2="SourceGraphic" mode="overlay" result="lit" />
            <feComposite in="lit" in2="SourceGraphic" operator="in" />
          </filter>
          {/* brushed aluminium: long streaks along the length of whatever it is applied to */}
          <filter id="gx-brushed" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.8 0.004" numOctaves="2" seed="7" />
            <feDiffuseLighting surfaceScale="1.3" diffuseConstant="1" lightingColor="#fff">
              <feDistantLight azimuth="0" elevation="42" />
            </feDiffuseLighting>
            <feColorMatrix type="matrix" values="1 0 0 0 -0.169  1 0 0 0 -0.169  1 0 0 0 -0.169  0 0 0 0 1" result="bump" />
            <feBlend in="bump" in2="SourceGraphic" mode="overlay" result="lit" />
            <feComposite in="lit" in2="SourceGraphic" operator="in" />
          </filter>
        </defs>
        {/* The windscreen is three flat panes, each tilted its own way, so the reflection
            that crosses them breaks at every strut. Each pane also glows along its frame. */}
        <g className="gx-panes">
          <g clipPath="url(#gx-pane-mid)">
            <rect x="560" y="40" width="250" height="520" fill="url(#gx-glare-band)" fillOpacity="0.04" transform="skewX(-22)" />
            <rect x="968" y="40" width="170" height="520" fill="url(#gx-glare-band)" fillOpacity="0.085" transform="skewX(-22)" />
            <rect x="1160" y="40" width="34" height="520" fill="url(#gx-glare-band)" fillOpacity="0.06" transform="skewX(-22)" />
            {/* a soft specular hot spot high on the pane */}
            <ellipse cx="560" cy="132" rx="210" ry="44" fill="url(#gx-glare-spot)" fillOpacity="0.1" transform="rotate(-12 560 132)" />
            <rect x="260" y="57" width="1080" height="46" fill="url(#gx-glare-top)" fillOpacity="0.2" />
            <rect x="349.8" y="49" width="52" height="511" fill="url(#gx-glare-edge)" fillOpacity="0.2" transform="skewX(-14.7)" />
            <g transform="translate(1600 0) scale(-1 1)">
              <rect x="349.8" y="49" width="52" height="511" fill="url(#gx-glare-edge)" fillOpacity="0.2" transform="skewX(-14.7)" />
            </g>
          </g>
          {[false, true].map((mirrored) => (
            <g key={String(mirrored)} transform={mirrored ? "translate(1600 0) scale(-1 1)" : undefined}>
              <g clipPath="url(#gx-pane-side)">
                <rect x="150" y="40" width="64" height="520" fill="url(#gx-glare-band)" fillOpacity={mirrored ? 0.09 : 0.06} transform="skewX(-12)" />
                <g transform="translate(232.2 0) scale(-1 1)">
                  <rect x="0" y="52" width="44" height="508" fill="url(#gx-glare-edge)" fillOpacity="0.17" transform="skewX(19.3)" />
                </g>
              </g>
            </g>
          ))}
        </g>
        <g filter="url(#gx-grain)">
          {/* roof beam */}
          <path d="M0 0 H1600 V92 L1340 46 H260 L0 92 Z" fill="url(#gx-roof)" />
          {/* side frames */}
          <polygon points="0,0 34,0 10,560 0,560" fill="#07080a" />
          <polygon points="1600,0 1566,0 1590,560 1600,560" fill="#07080a" />
          <g className="gx-pillars">
            <StrutFaces />
            <g transform="translate(1600 0) scale(-1 1)">
              <StrutFaces />
            </g>
          </g>
        </g>
        <path className="gx-underside" d="M0 92 L260 46 H1340 L1600 92 V104 L1340 57 H260 L0 104 Z" />
        {/* the roof is skinned in plates: one long joint, short ones across it, staggered */}
        <path className="gx-seam" d="M262 22 H1338 M130 0 V69 M1470 0 V69 M650 0 V22 M950 0 V22" />
        <path className="gx-seam-hi" d="M262 24.2 H1338" />
        <path className="gx-dustline" d="M300 20 H1300" />
        {ROOF_SEAMS.map((x) => (
          <g key={x}>
            <path className="gx-seam" d={`M${x} 22 V46`} />
            <path className="gx-seam-hi" d={`M${x + 2.4} 24 V46`} />
          </g>
        ))}
        {ROOF_RIVETS.map((x) => (
          <Rivet key={x} x={x} y={34} />
        ))}
        {[110, 150, 1450, 1490].map((x) => (
          <Rivet key={x} x={x} y={30} />
        ))}
        {[628, 672, 928, 972].map((x, i) => (
          <HexBolt key={x} x={x} y={11} turn={i * 17} />
        ))}
        <g className="gx-pillars">
          <StrutFittings />
          <g transform="translate(1600 0) scale(-1 1)">
            <StrutFittings />
          </g>
        </g>
        <path className="gx-wearline" d="M0 91 L260 45 H1340 L1600 91" />
        <path className="gx-rim-glow" fill="none" d="M0 102 L260 55 H1340 L1600 102" />
        <path className="gx-rim" d="M0 104 L260 57 H1340 L1600 104" />
      </svg>

      <div className="gx-console">
        <svg className="gx-lip" viewBox="0 0 1600 90" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="gx-cowl" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: "color-mix(in srgb, var(--sky) 46%, #555e66)" }} />
              <stop offset="0.24" stopColor="#30363b" />
              <stop offset="1" stopColor="#1d2125" />
            </linearGradient>
          </defs>
          <g filter="url(#gx-grain)">
            <path d="M0 90 V62 L250 42 H548 L636 10 H964 L1052 42 H1350 L1600 62 V90 Z" fill="url(#gx-cowl)" />
          </g>
          {/* the cowl is five plates, butted */}
          <path className="gx-seam" d="M250 42 V90 M548 42 V90 M1052 42 V90 M1350 42 V90" />
          <path className="gx-seam" d="M0 72 L250 52 H552 L640 20 H960 L1048 52 H1350 L1600 72" />
          <path className="gx-seam-hi" d="M0 75 L250 55 H553 L641 23 H959 L1047 55 H1350 L1600 75" />
          <path className="gx-dustline" d="M30 66 L250 48.5 H550 L638 16.5 H962 L1050 48.5 H1350 L1570 66" />
          <path className="gx-rim-glow" fill="none" d="M0 64 L250 44 H549 L637 12 H963 L1051 44 H1350 L1600 64" />
          <path className="gx-rim gx-rim-sky" d="M0 62 L250 42 H548 L636 10 H964 L1052 42 H1350 L1600 62" />
          <path className="gx-wearline" d="M0 64 L250 44 H549 L637 12 H963 L1051 44 H1350 L1600 64" />
        </svg>
        <div className="gx-console-body">
          <div className="gx-dash">
            <aside className="gx-side gx-side-l" aria-hidden="true">
              <div className="gx-module">
                <Placard>Sys status</Placard>
                <div className="gx-annun">
                  {ANNUNCIATORS.map(([label, state]) => (
                    <i key={label} data-s={state}>
                      {label}
                    </i>
                  ))}
                </div>
              </div>
              <div className="gx-module">
                <Placard>Bus A</Placard>
                <span className="gx-switches">
                  <i data-on="1" />
                  <i />
                  <i data-on="1" />
                  <i data-on="1" />
                  <i />
                </span>
              </div>
              <div className="gx-module gx-opt">
                <Placard>Gain / Sel</Placard>
                <div className="gx-knobs">
                  <i className="gx-knob" style={{ "--a": "-48deg" } as CSSProperties} />
                  <i className="gx-knob" style={{ "--a": "62deg" } as CSSProperties} />
                  <i className="gx-knob" style={{ "--a": "14deg" } as CSSProperties} />
                </div>
              </div>
              <div className="gx-module gx-keys">
                {KEYPAD.map((k) => (
                  <i key={k}>{k}</i>
                ))}
              </div>
            </aside>

            <div className="gx-screens">
              <figure className="gx-monitor" data-window={windowed ? "1" : "0"} data-keys={hasKeys ? "1" : "0"}>
                <div className="gx-monitor-unit" ref={monitorRef}>
                  <div
                    className="gx-bezel"
                    role="button"
                    tabIndex={on ? 0 : -1}
                    aria-label={`${monitorName}. Activate to ${zoomed === "monitor" ? "step back" : "enlarge"}.`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleZoom("monitor");
                    }}
                    onKeyDown={onZoomKey("monitor")}
                    {...byPointer}
                  >
                    <div className="gx-well">
                      <div className="gx-screen">
                        {windowed ? (
                          <canvas className="gx-porthole" ref={portholeRef} aria-hidden="true" />
                        ) : gallery.length ? (
                          <>
                            {slots.map((slot) => {
                              const picture = pictureAt(slot);
                              const shown = slot === frame;
                              return (
                                <img
                                  key={slot}
                                  className="gx-feed"
                                  src={picture.src}
                                  alt={shown ? picture.alt : ""}
                                  aria-hidden={!shown}
                                  draggable={false}
                                  data-fit={fit}
                                  style={{ "--slot": slot - frame } as CSSProperties}
                                />
                              );
                            })}
                            <div className="gx-viewfinder" aria-hidden="true" />
                          </>
                        ) : (
                          <div className="gx-nosignal">
                            <span className="gx-nosignal-ring" />
                            <strong>No signal</strong>
                            <span>Awaiting project uplink</span>
                          </div>
                        )}
                        <div className="gx-screen-fx" />
                      </div>
                    </div>
                  </div>
                  {hasKeys && (
                    <div className="gx-feedkeys">
                      <FeedKey dir="up" label="Next picture" enabled={on} onStep={() => setFrame((f) => f + 1)} />
                      <FeedKey dir="down" label="Previous picture" enabled={on} onStep={() => setFrame((f) => f - 1)} />
                    </div>
                  )}
                </div>
              </figure>

              <div
                className="gx-terminal"
                ref={terminalRef}
                role="button"
                tabIndex={on ? 0 : -1}
                aria-label={zoomed === "terminal" ? "Mission computer. Activate to step back." : "Mission computer. Activate to enlarge."}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleZoom("terminal");
                }}
                onKeyDown={onZoomKey("terminal")}
                {...byPointer}
              >
                <div className="gx-bezel">
                  <div className="gx-well">
                    <div className="gx-screen gx-crt">
                      <TerminalText lines={lines} links={links} on={on} startAt={typeAt} instant={reducedMotion} />
                      <div className="gx-screen-fx" />
                    </div>
                  </div>
                </div>
              </div>

              {/* a stencilled note for the crew, bracketing both screens: either one enlarges */}
              <div className="gx-zoomhint" aria-hidden="true">
                <span className="gx-engraved">Select either display to magnify</span>
              </div>
            </div>

            <aside className="gx-side gx-side-r" aria-hidden="true">
              <div className="gx-module">
                <Placard>Reactor</Placard>
                <div className="gx-gauges">
                  <span className="gx-dial" style={{ "--v": "0.18" } as CSSProperties} />
                  <span className="gx-dial" style={{ "--v": "0.62" } as CSSProperties} />
                </div>
              </div>
              <div className="gx-module gx-readouts">
                <span>
                  <b>Engines</b>
                  <em>Standby</em>
                </span>
                <span>
                  <b>Gear</b>
                  <em>Down</em>
                </span>
              </div>
              <div className="gx-module gx-guard">
                <Placard>Emer release</Placard>
                <i className="gx-lever" />
              </div>
              <div className="gx-module gx-opt">
                <Placard>Cabin air</Placard>
                <i className="gx-vent" />
              </div>
            </aside>
          </div>

          <span className="gx-gap" aria-hidden="true" />
          <div className="gx-deck">
            <span className="gx-hazard" aria-hidden="true" />
            <div className="gx-bay">
              <button
                type="button"
                className="gx-depart gx-liquid"
                onClick={(e) => {
                  e.stopPropagation();
                  onDepart();
                }}
                tabIndex={on ? 0 : -1}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3 L20 13 H15 V21 H9 V13 H4 Z" />
                </svg>
                {overStar ? "Return to orbit" : "Depart from atmosphere"}
              </button>
            </div>
            <span className="gx-hazard" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function GalaxyLanding() {
  const worlds = useMemo(buildWorlds, []);
  const rootRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const portholeEl = useRef<HTMLCanvasElement | null>(null);
  const setPorthole = useCallback((el: HTMLCanvasElement | null) => {
    portholeEl.current = el;
    engineRef.current?.setPorthole(el);
  }, []);
  const zoomedRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<HTMLDivElement>(null);
  const monitorRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef(new Map<string, HTMLElement>());
  const engineRef = useRef<GalaxyEngine | null>(null);

  const [phase, setPhase] = useState<Phase>("loading");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [load, setLoad] = useState({ progress: 0, stage: "Scattering starlight" });
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState<{ x: number; y: number; s: number; target: ZoomTarget } | null>(null);
  const [lastWorldId, setLastWorldId] = useState<string | null>(null);
  /** the sky as last measured through the windscreen, by world */
  const [skies, setSkies] = useState<Record<string, string>>({});
  const skiesRef = useRef(skies);
  skiesRef.current = skies;
  const [skyEase, setSkyEase] = useState(false);
  const onSkyRef = useRef<((pixels: Uint8Array) => void) | null>(null);
  /** when the mission computer starts typing: set once the flash is let go */
  const [typeAt, setTypeAt] = useState<number | null>(null);

  const reducedMotion = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let engine: GalaxyEngine;
    try {
      engine = new GalaxyEngine({
        canvas,
        worlds: worlds.map(({ id, name, placeholder, style }) => ({ id, name, placeholder, style })),
        reducedMotion,
        onLoad: (progress, stage) => setLoad({ progress, stage }),
        onPhase: (p, id) => {
          setPhase(p);
          setActiveId(id);
          if (id) setLastWorldId(id);
        },
        onHover: setHoverId,
        onSky: (pixels) => onSkyRef.current?.(pixels),
      });
    } catch (err) {
      console.error("Galaxy could not start", err);
      setFailed(true);
      return;
    }
    engine.dom = { labels: labelRefs.current, virgo: null, flash: flashRef.current };
    engineRef.current = engine;
    engine.setPorthole(portholeEl.current);
    // dev-only handle for poking at the scene from the console
    if (import.meta.env.DEV) (window as unknown as { __galaxy?: GalaxyEngine }).__galaxy = engine;
    engine.start();
    // warm the image cache so the monitor is ready on touchdown
    [bio.portrait, ...projects.flatMap((p) => [p.image, ...(p.gallery ?? []).map((g) => g.src)])].forEach((src) => {
      const img = new Image();
      img.src = src;
    });
    const previousTitle = document.title;
    document.title = "Rachel Rafik · Galaxy";
    return () => {
      document.title = previousTitle;
      engine.dispose();
      engineRef.current = null;
    };
  }, [worlds, reducedMotion]);

  const landed = phase === "landed";

  const toggleZoom = useCallback((target: ZoomTarget) => {
    setZoom((current) => {
      if (current) return null;
      const el = (target === "monitor" ? monitorRef : terminalRef).current;
      const stage = stageRef.current;
      if (!el || !stage) return null;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // The stage may still be easing back from the last zoom. Measured as it
      // looks right now the screen would be too big and in the wrong place, so
      // undo the stage's current transform and work from where the screen rests.
      const sr = stage.getBoundingClientRect();
      const k = stage.offsetWidth > 0 ? sr.width / stage.offsetWidth : 1;
      const er = el.getBoundingClientRect();
      const r = { width: er.width / k, height: er.height / k, left: (er.left - sr.left) / k, top: (er.top - sr.top) / k };
      const s = Math.min((vw * 0.94) / r.width, (vh * 0.9) / r.height, 3.4);
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      // centre the screen, but never slide the stage past its own edges
      const clamp = (v: number, lo: number) => Math.min(0, Math.max(lo, v));
      return { x: clamp(vw / 2 - cx * s, vw * (1 - s)), y: clamp(vh / 2 - cy * s, vh * (1 - s)), s, target };
    });
  }, []);

  useEffect(() => {
    if (!landed) setZoom(null);
  }, [landed]);

  useEffect(() => {
    zoomedRef.current = !!zoom;
  }, [zoom]);

  // The cockpit is lit by what is outside: the colour of the sky through the windscreen.
  // The engine reads it on the frame the ship arrives, of the view as it will settle,
  // and the arrival is held at full white until the cockpit has been drawn in that
  // light. So the flash clears to a cockpit that is finished, with nothing left to
  // draw that could make it clear in steps.
  useEffect(() => {
    // The colour a world was last seen in is kept: it is still right while the ship
    // climbs away, and it is where the lighting starts from on the next visit.
    setSkyEase(false);
    setTypeAt(null);
    const engine = engineRef.current;
    if (!landed || !activeId || !engine) return;
    const id = activeId;
    const arrived = performance.now();
    let live = true;
    let released = false;
    const light = (pixels: Uint8Array) => {
      const reading = skyColour(pixels);
      if (reading) setSkies((prev) => (prev[id] && sameSky(prev[id], reading) ? prev : { ...prev, [id]: reading }));
    };
    const release = () => {
      if (released || !live) return;
      released = true;
      engine.revealReady();
      // The flash starts to clear a moment after the ship arrives, or now if it was
      // held for longer, and the mission computer starts typing as it clears.
      setTypeAt(Math.max(performance.now(), arrived + 160) + 740);
    };
    // two frames for the browser to draw what has changed, then the flash can go
    const settle = () => requestAnimationFrame(() => requestAnimationFrame(release));
    // a world seen before is already in its own light: nothing to wait for
    if (skiesRef.current[id]) settle();
    void engine.landingSky().then((pixels) => {
      if (!live) return;
      if (pixels) light(pixels);
      settle();
    });
    const giveUp = window.setTimeout(release, 650);
    // from then on a change of sky eases across
    const easing = window.setTimeout(() => setSkyEase(true), 1200);
    // After that the sky is read again only when the parked view itself changes. A new
    // colour restyles every lit edge in the cockpit, which redraws all of it for as long
    // as the colour eases across, so it is left alone while a screen is enlarged.
    onSkyRef.current = (pixels) => {
      if (!zoomedRef.current) light(pixels);
    };
    return () => {
      live = false;
      onSkyRef.current = null;
      window.clearTimeout(giveUp);
      window.clearTimeout(easing);
    };
  }, [landed, activeId]);

  useEffect(() => {
    const onResize = () => setZoom(null);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const depart = useCallback(() => {
    setZoom(null);
    engineRef.current?.depart();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (zoom) setZoom(null);
      else if (phase === "landed") depart();
      else if (phase === "loading") engineRef.current?.skipIntro();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoom, phase, depart]);

  // fit a refracting lens to every liquid-glass control
  useEffect(() => (rootRef.current ? attachLiquidGlass(rootRef.current) : undefined), [failed]);

  const cockpitId = landed ? activeId : lastWorldId;
  const cockpitWorld = cockpitId === SUN_ID ? SUN_WORLD : (worlds.find((w) => w.id === cockpitId) ?? null);
  const pct = Math.round(load.progress * 100);
  const stageStyle: CSSProperties | undefined = zoom
    ? { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})` }
    : undefined;

  if (failed) {
    return (
      <main className="gx-root gx-fallback">
        <h1 className="gx-title">Rachel Rafik</h1>
        <p>This page needs WebGL to draw the galaxy, and it is not available in this browser.</p>
        <ul>
          {projects.map((p) => (
            <li key={p.id}>
              <strong>{p.name}</strong>
              <span>{p.description}</span>
            </li>
          ))}
        </ul>
      </main>
    );
  }

  return (
    <main className="gx-root" data-phase={phase} ref={rootRef}>
      <div className="gx-stage" ref={stageRef} style={stageStyle} data-zoomed={zoom ? "1" : "0"}>
        <canvas ref={canvasRef} className="gx-canvas" aria-label="Interactive galaxy of projects" />
        <Cockpit
          world={cockpitWorld}
          sky={(cockpitId && skies[cockpitId]) || null}
          skyEase={skyEase}
          on={landed}
          armed={phase === "jumpIn"}
          typeAt={typeAt}
          zoomed={zoom?.target ?? null}
          reducedMotion={reducedMotion}
          terminalRef={terminalRef}
          monitorRef={monitorRef}
          portholeRef={setPorthole}
          onToggleZoom={toggleZoom}
          onDepart={depart}
        />
      </div>

      <div className="gx-flash" ref={flashRef} aria-hidden="true" />

      <div className="gx-labels">
        {worlds
          .filter((w) => !w.placeholder)
          .map((w) => (
            <button
              key={w.id}
              type="button"
              className="gx-label"
              data-hover={hoverId === w.id ? "1" : "0"}
              style={{ "--accent": w.accent } as CSSProperties}
              ref={(el) => {
                if (el) labelRefs.current.set(w.id, el);
                else labelRefs.current.delete(w.id);
              }}
              onClick={() => engineRef.current?.landOn(w.id)}
              onPointerEnter={() => engineRef.current?.highlight(w.id)}
              onPointerLeave={() => engineRef.current?.highlight(null)}
              onFocus={() => engineRef.current?.highlight(w.id)}
              onBlur={() => engineRef.current?.highlight(null)}
              tabIndex={phase === "overview" ? 0 : -1}
            >
              <span className="gx-label-name">{w.name}</span>
              <span className="gx-label-sub">{w.kind}</span>
            </button>
          ))}
        <button
          type="button"
          className="gx-label gx-label-sun"
          data-hover={hoverId === SUN_ID ? "1" : "0"}
          ref={(el) => {
            if (el) labelRefs.current.set(SUN_ID, el);
            else labelRefs.current.delete(SUN_ID);
          }}
          onClick={() => engineRef.current?.landOn(SUN_ID)}
          onPointerEnter={() => engineRef.current?.highlight(SUN_ID)}
          onPointerLeave={() => engineRef.current?.highlight(null)}
          onFocus={() => engineRef.current?.highlight(SUN_ID)}
          onBlur={() => engineRef.current?.highlight(null)}
          tabIndex={phase === "overview" ? 0 : -1}
        >
          <span className="gx-label-name">{bio.name}</span>
          <span className="gx-label-sub">About me</span>
        </button>
      </div>

      <header className="gx-hud gx-brand">
        <p className="gx-brand-name">{bio.name}</p>
        <p className="gx-brand-role">{bio.role}</p>
      </header>

      <nav className="gx-hud gx-nav">
        <button type="button" className="gx-liquid" onClick={() => engineRef.current?.resetView()}>
          Reset view
        </button>
      </nav>

      <p className="gx-hud gx-hint">Drag to orbit · Scroll to zoom · Select a world to land</p>

      <section className="gx-loading" aria-live="polite">
        <h1 className="gx-title">{bio.name}</h1>
        <div className="gx-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <span style={{ transform: `scaleX(${load.progress})` }} />
        </div>
        <div className="gx-progress-meta">
          <span>{load.stage}</span>
          <span>{String(pct).padStart(3, "0")}%</span>
        </div>
        <button type="button" className="gx-skip gx-liquid" onClick={() => engineRef.current?.skipIntro()} tabIndex={phase === "loading" ? 0 : -1}>
          Skip
        </button>
      </section>
    </main>
  );
}
