// GLSL for the galaxy. Everything is procedural: no texture downloads.
// Written GLSL1-style (varying / gl_FragColor); three.js upgrades it to GLSL ES 3.0,
// which is what makes the integer hash and derivative functions below available.

export const NOISE = /* glsl */ `
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash3(vec3 cell) {
  uvec3 h = pcg3d(uvec3(ivec3(cell)));
  return vec3(h) * (2.0 / 4294967295.0) - 1.0;
}
float gnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(hash3(i), f);
  float b = dot(hash3(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));
  float c = dot(hash3(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));
  float d = dot(hash3(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));
  float e = dot(hash3(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));
  float g = dot(hash3(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));
  float h = dot(hash3(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));
  float k = dot(hash3(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z) * 1.5;
}
// fw is the size of one pixel in the units of p. Octaves finer than a pixel are
// faded out, so distant planets do not shimmer and close ones gain detail.
float fbm(vec3 p, float fw, int oct) {
  float s = 0.0;
  float a = 0.5;
  float f = 1.0;
  for (int i = 0; i < oct; i++) {
    float w = 1.0 - smoothstep(0.3, 0.8, fw * f);
    if (w <= 0.0) break;
    s += a * w * gnoise(p * f);
    f *= 2.02;
    a *= 0.5;
    p += vec3(13.7, 7.1, 3.3);
  }
  return s;
}
`;

export const RING_DENSITY = /* glsl */ `
float ringDensity(float t) {
  float d = 0.55 + 0.75 * fbm(vec3(t * 16.0, 3.7, 1.2), 0.0, 5);
  d *= 0.75 + 0.5 * gnoise(vec3(t * 90.0, 8.1, 2.4));
  d *= smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.95, t);
  d *= 1.0 - 0.92 * smoothstep(0.022, 0.006, abs(t - 0.63));
  d *= mix(0.3, 1.0, smoothstep(0.08, 0.3, t));
  return clamp(d, 0.0, 1.0);
}
`;

export const PLANET_VERT = /* glsl */ `
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
  vObj = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normalize(position));
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

// PLANET_TYPE: 0 terran, 1 gas / ice giant, 2 rocky (desert or barren), 3 lava
export const PLANET_FRAG = /* glsl */ `
uniform vec3 uSunPos;
uniform vec3 uCenter;
uniform float uRadius;
uniform float uTime;
uniform vec3 uSeed;
uniform vec3 uColA;
uniform vec3 uColB;
uniform vec3 uColC;
uniform vec3 uColD;
uniform vec3 uColE;
uniform vec3 uAtmColor;
uniform float uAtm;
uniform vec4 uParams;
uniform vec4 uStorm;
uniform vec4 uRing;
uniform vec3 uRingNormal;
// An image of the whole surface, wrapped around the sphere. uMapMix is 0 until
// it has loaded; uRingMap is the ring's profile from its inner to its outer edge.
uniform sampler2D uMap;
uniform float uMapMix;
uniform sampler2D uRingMap;
uniform float uRingMix;
#ifdef PLANET_DECK
// A giant planet's cloud tops round the spot the ship holds station over, worked
// out afresh for every pixel so they stay sharp however close the ship is.
// uDeckFrame turns a world direction into the site's own frame: to the right,
// straight up, and ahead. Pixels below uDeckCut are behind the console and are
// spared the work, all but those inside uDeckWin, the pane of glass set into
// the console (its left, bottom, right and top edges, in pixels).
uniform float uDeckMix;
uniform mat3 uDeckFrame;
uniform float uDeckCut;
uniform vec4 uDeckWin;
#endif
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormalW;

${NOISE}
${RING_DENSITY}

#ifdef PLANET_MAP
vec3 mapColor(vec3 P) {
  float v = asin(clamp(P.y, -1.0, 1.0)) / 3.14159265 + 0.5;
  // Longitude jumps from 1 back to 0 on one meridian. Measured from the far
  // side it is smooth there, so each pixel uses whichever copy is smooth.
  float u = atan(P.z, -P.x) / 6.2831853 + 0.5;
  float u2 = fract(u + 0.5) - 0.5;
  bool first = fwidth(u) <= fwidth(u2);
  vec2 uv = vec2(u, v);
  vec2 alt = vec2(u2, v);
  return textureGrad(uMap, uv, first ? dFdx(uv) : dFdx(alt), first ? dFdy(uv) : dFdy(alt)).rgb;
}
#endif

struct Surf {
  vec3 albedo;
  float height;
  float spec;
  float gloss;
  vec3 emissive;
  float cloud;
};

vec3 bumpNormal(vec3 N, vec3 wp, float h, float scale) {
  vec3 dpdx = dFdx(wp);
  vec3 dpdy = dFdy(wp);
  float dhdx = dFdx(h);
  float dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, N);
  vec3 r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 g = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * N - scale * g);
}

#if PLANET_TYPE == 2
float craters(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  float h = 0.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = hash3(i + g) * 0.5 + 0.5;
    vec3 rr = hash3(i + g + vec3(57.0, 113.0, 31.0)) * 0.5 + 0.5;
    float r = 0.16 + 0.34 * rr.x * rr.x;
    float d = length(g + o - f) / r;
    float bowl = d < 1.0 ? d * d - 1.0 : 0.0;
    float rim = exp(-(d - 1.0) * (d - 1.0) * 40.0);
    h += r * (bowl * 0.6 + rim * 0.22) * step(0.35, rr.y);
  }
  return h;
}
#endif

#if PLANET_TYPE == 0
#define BUMP 0.05
// A world that is all sea (uParams.w). It has no continents and no ice caps:
// only chains of small islands standing on pale reef shelves, under spiral
// storms and long streaks of trade-wind cloud.
Surf oceanWorld(vec3 P, float fw) {
  Surf s;
  vec3 q = P * 2.3 + uSeed;
  float f0 = fw * 2.3;
  vec3 warp = vec3(
    fbm(q + vec3(5.2, 1.3, 7.1), f0, 3),
    fbm(q + vec3(1.7, 9.2, 3.4), f0, 3),
    fbm(q + vec3(8.3, 2.8, 4.5), f0, 3));
  float h = fbm(q + warp * 1.4, f0, 9);
  float sea = uParams.x;
  float detail = fbm(q * 7.0 + 21.0, f0 * 7.0, 4);
  // the sea floor shows through: abyss, open water, then the shelf round each island
  float abyss = smoothstep(0.1, -0.35, h);
  float shelf = smoothstep(sea - 0.14, sea - 0.01, h);
  vec3 water = mix(uColD, uColD * vec3(0.16, 0.3, 0.58), abyss);
  water = mix(water, uColB, shelf * shelf * 0.7);
  float isLand = smoothstep(sea - 0.004, sea + 0.004, h);
  float e = clamp((h - sea) / 0.2, 0.0, 1.0);
  vec3 land = mix(uColC, uColA, smoothstep(0.2, 0.7, e + detail * 0.2)) * (0.9 + 0.4 * detail);
  s.albedo = mix(water, land, isLand);
  s.height = max(h, sea) + detail * 0.02 * isLand;
  s.spec = mix(1.0, 0.03, isLand);
  s.gloss = 180.0;
  s.emissive = vec3(0.0);
  // storms: a pair of cyclones, one north of the equator and one south, turning opposite ways
  float cyc = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float lon = fi * 2.9 + uSeed.x * 3.0 + uTime * 0.0012;
    float lat = (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0) * (0.28 + 0.24 * fract(fi * 0.618 + uSeed.y));
    vec3 c = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
    vec3 d3 = P - c;
    float d = length(d3) / (0.3 + 0.13 * fract(fi * 0.37 + uSeed.z));
    if (d < 1.0) {
      vec3 t1 = normalize(cross(vec3(0.0, 1.0, 0.0), c));
      vec3 t2 = cross(c, t1);
      float ang = atan(dot(d3, t2), dot(d3, t1));
      float n = fbm(P * 9.0 + uSeed + fi * 7.0, fw * 9.0, 4);
      float arms = 0.5 + 0.5 * sin(2.0 * ang + sign(lat) * (6.5 * log(d + 0.07) + uTime * 0.03) + n * 2.2);
      float body = smoothstep(1.0, 0.25, d);
      float eye = smoothstep(0.035, 0.09, d);
      float core = smoothstep(0.42, 0.1, d);
      cyc = max(cyc, eye * body * max(core, smoothstep(0.35, 0.8, arms + n * 0.5)));
    }
  }
  // and between them only a few thin wisps drawn out along the wind: the sea is left bare
  float st = fbm(vec3(P.x * 2.2, P.y * 11.0, P.z * 2.2) + uSeed.zxy + vec3(uTime * 0.005, 0.0, 0.0), fw * 11.0, 6);
  float puffs = fbm(P * 13.0 + uSeed.yzx + st, fw * 13.0, 4);
  float streaks = smoothstep(0.3, 0.62, st + puffs * 0.3) * (0.25 + 0.35 * smoothstep(-0.25, 0.3, puffs));
  s.cloud = clamp(max(cyc, streaks), 0.0, 1.0) * 0.95;
  return s;
}

Surf surface(vec3 P, float fw) {
  if (uParams.w > 0.5) return oceanWorld(P, fw);
  Surf s;
  vec3 q = P * 1.7 + uSeed;
  float f0 = fw * 1.7;
  vec3 warp = vec3(
    fbm(q + vec3(5.2, 1.3, 7.1), f0, 3),
    fbm(q + vec3(1.7, 9.2, 3.4), f0, 3),
    fbm(q + vec3(8.3, 2.8, 4.5), f0, 3));
  float h = fbm(q + warp * 1.1, f0, 10);
  float sea = uParams.x;
  float e = clamp((h - sea) / 0.42, 0.0, 1.0);
  float lat = abs(P.y);
  float detail = fbm(q * 6.0 + 21.0, f0 * 6.0, 5);
  float dry = fbm(q * 0.9 + vec3(31.0, 17.0, 5.0), f0 * 0.9, 4) + (0.3 - abs(lat - 0.3)) * 0.6;
  vec3 low = mix(uColA, uColB, smoothstep(-0.1, 0.32, dry));
  vec3 land = mix(low, uColC, smoothstep(0.35, 0.7, e + detail * 0.3));
  land = mix(vec3(0.42, 0.37, 0.24), land, smoothstep(0.0, 0.04, e));
  land *= 0.85 + 0.6 * detail;
  float snow = smoothstep(0.6, 0.8, e + detail * 0.25);
  float ice = smoothstep(0.74, 0.86, lat + warp.x * 0.3 + e * 0.12);
  float depth = clamp((sea - h) / 0.35, 0.0, 1.0);
  vec3 ocean = mix(uColD, uColD * vec3(0.1, 0.2, 0.42), smoothstep(0.0, 0.5, depth));
  float isLand = smoothstep(sea - 0.004, sea + 0.004, h);
  vec3 col = mix(ocean, land, isLand);
  col = mix(col, vec3(0.86, 0.9, 0.95), max(snow * isLand, ice));
  s.albedo = col;
  s.height = max(h, sea) + detail * 0.03 * isLand;
  s.spec = mix(0.9, 0.02, isLand) * (1.0 - ice);
  s.gloss = 140.0;
  s.emissive = vec3(0.0);
  vec3 cq = P * 2.1 + uSeed.zxy * 0.7 + vec3(uTime * 0.006, 0.0, uTime * 0.003);
  vec3 cw = vec3(
    fbm(cq * 0.7 + vec3(4.1, 0.0, 0.0), fw * 1.5, 3),
    fbm(cq * 0.7 + vec3(0.0, 9.3, 0.0), fw * 1.5, 3),
    fbm(cq * 0.7 + vec3(0.0, 0.0, 6.6), fw * 1.5, 3));
  float c = fbm(cq + cw * 1.6, fw * 2.1, 7);
  float cdet = fbm(cq * 5.0 + cw, fw * 10.5, 4);
  s.cloud = smoothstep(0.03, 0.4, c + cdet * 0.2) * 0.95;
  return s;
}
#endif

#if PLANET_TYPE == 1
#define BUMP 0.0
Surf surface(vec3 P, float fw) {
  Surf s;
  float lat = P.y;
  float drift = uTime * 0.004;
  float turb = fbm(vec3(P.x * 2.0, P.y * 4.5, P.z * 2.0) + uSeed + vec3(drift, 0.0, -drift), fw * 4.5, 6);
  float wave = fbm(vec3(P.x * 1.1, P.y * 1.6, P.z * 1.1) + uSeed.yzx, fw * 1.6, 3);
  float b = lat * uParams.x + turb * uParams.y + wave * 0.6;
  float t = 0.5 + 0.5 * sin(b * 3.14159);
  float streak = fbm(vec3(P.x * 3.5, P.y * 42.0, P.z * 3.5) + uSeed.zxy + vec3(turb * 1.5), fw * 42.0, 5);
  float eddies = fbm(P * 9.0 + uSeed + turb * 2.0, fw * 9.0, 6);
  t = clamp(t + streak * uParams.z + eddies * uParams.z * 0.6, 0.0, 1.0);
  // An ice giant (uParams.w) is not striped like a gas giant: its bands are a
  // faint change of blue under a deep haze, so their contrast is pulled in.
  float ice = uParams.w;
  t = mix(t, 0.5 + (t - 0.5) * 0.42, ice);
  vec3 col = mix(uColA, uColB, smoothstep(0.0, 0.4, t));
  col = mix(col, uColC, smoothstep(0.35, 0.72, t));
  col = mix(col, uColD, smoothstep(0.7, 1.0, t));
  vec3 dS = (P - uStorm.xyz) * vec3(1.0, 2.0, 1.0);
  float sdist = length(dS) / max(uStorm.w, 0.001);
  float swirl = fbm(P * 12.0 + uSeed + vec3(sdist * 2.5), fw * 12.0, 4);
  float sm = smoothstep(1.0, 0.45, sdist) * step(0.001, uStorm.w);
  col = mix(col, uColE * (0.85 + 0.6 * swirl), sm);
  if (ice > 0.0) {
    // high, bright streaks of cloud, drawn out along the wind and gathered in patches
    float cir = fbm(vec3(P.x * 2.6, P.y * 30.0, P.z * 2.6) + uSeed.zyx + vec3(drift * 3.0, 0.0, turb), fw * 30.0, 5);
    float patches = fbm(P * 1.7 + uSeed + 11.0, fw * 1.7, 3);
    float cirrus = smoothstep(0.1, 0.36, cir) * smoothstep(0.02, 0.3, patches);
    // and a bright cloud riding the poleward rim of the dark storm
    float arc = exp(-pow((sdist - 1.12) / 0.16, 2.0)) * smoothstep(0.0, 0.7, dS.y / max(uStorm.w, 0.001)) * step(0.001, uStorm.w);
    col = mix(col, vec3(0.86, 0.94, 1.0), clamp(cirrus * 0.6 + arc * 0.85, 0.0, 1.0) * ice);
  }
  col *= mix(1.0, 0.7, smoothstep(0.55, 0.98, abs(lat)));
  s.albedo = col;
  s.height = 0.0;
  s.spec = 0.0;
  s.gloss = 1.0;
  s.emissive = vec3(0.0);
  s.cloud = 0.0;
  return s;
}
#endif

#if PLANET_TYPE == 2
#define BUMP 0.07
Surf surface(vec3 P, float fw) {
  Surf s;
  vec3 q = P * 2.0 + uSeed;
  float f0 = fw * 2.0;
  float base = fbm(q, f0, 10);
  float rid = clamp(1.0 - abs(fbm(q * 1.6 + 9.0, f0 * 1.6, 6) * 3.0), 0.0, 1.0);
  rid *= rid;
  float cr = craters(P * 4.0 + uSeed) * (1.0 - smoothstep(0.15, 0.4, fw * 4.0))
    + craters(P * 9.0 + uSeed.yzx) * 0.55 * (1.0 - smoothstep(0.15, 0.4, fw * 9.0))
    + craters(P * 21.0 + uSeed.zxy) * 0.3 * (1.0 - smoothstep(0.15, 0.4, fw * 21.0));
  cr *= uParams.x;
  float h = base * 0.8 + rid * 0.18 * uParams.y + cr;
  float tone = fbm(q * 0.6 + 40.0, f0 * 0.6, 4);
  vec3 col = mix(uColA, uColB, smoothstep(-0.3, 0.3, base + tone * 0.5));
  col = mix(col, uColC, smoothstep(0.1, 0.5, tone - base * 0.3));
  col *= 0.8 + 0.7 * fbm(q * 8.0, f0 * 8.0, 4);
  col *= clamp(1.0 + cr * 1.6, 0.5, 1.4);
  float cap = smoothstep(0.8, 0.9, abs(P.y) + base * 0.08) * uParams.z;
  col = mix(col, vec3(0.85, 0.88, 0.92), cap);
  s.albedo = col;
  s.height = h;
  s.spec = 0.02 + cap * 0.2;
  s.gloss = 30.0;
  s.emissive = vec3(0.0);
  s.cloud = 0.0;
  return s;
}
#endif

#if PLANET_TYPE == 3
#define BUMP 0.06
Surf surface(vec3 P, float fw) {
  Surf s;
  vec3 q = P * 2.4 + uSeed;
  float f0 = fw * 2.4;
  float w = fbm(q * 0.8 + 7.0, f0 * 0.8, 3);
  float n = fbm(q + w * 0.8, f0, 9);
  float crack = fbm(q * 1.8 + w * 1.5 + vec3(0.0, uTime * 0.004, 0.0), f0 * 1.8, 7);
  float cracks = pow(clamp(1.0 - abs(crack) * 5.0, 0.0, 1.0), 3.0);
  float pools = smoothstep(-0.08, -0.3, n);
  float heat = clamp(cracks * smoothstep(0.25, -0.1, n) + pools, 0.0, 1.0);
  vec3 crust = mix(uColA, uColB, smoothstep(-0.2, 0.3, n)) * (0.7 + 0.8 * fbm(q * 7.0, f0 * 7.0, 4));
  s.albedo = crust * (1.0 - heat * 0.8);
  s.height = n - heat * 0.12;
  s.spec = 0.08;
  s.gloss = 40.0;
  float pulse = 0.85 + 0.15 * sin(uTime * 0.6 + n * 24.0);
  s.emissive = mix(uColC, uColD, heat * heat) * heat * 2.6 * pulse;
  s.cloud = 0.0;
  return s;
}
#endif

#ifdef PLANET_DECK
#define DECK_COS 0.643
#define DECK_SIN 0.766
#define DECK_RELIEF 0.0014
const mat2 DM = mat2(0.8, -0.6, 0.6, 0.8);

float dHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float dNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(dHash(i), dHash(i + vec2(1.0, 0.0)), u.x),
    mix(dHash(i + vec2(0.0, 1.0)), dHash(i + vec2(1.0, 1.0)), u.x),
    u.y);
}

// px is the size of a pixel in the units of p. Detail finer than a pixel is
// left out, and its average put back, so distant cloud keeps its tone.
float dFbm(vec2 p, int oct, float px) {
  float s = 0.0;
  float a = 0.5;
  float f = 1.0;
  for (int i = 0; i < oct; i++) {
    float w = 1.0 - smoothstep(0.45, 1.1, px * f);
    if (w <= 0.0) { s += a; break; }
    s += a * mix(0.5, dNoise(p), w);
    p = DM * p * 2.03 + 17.1;
    f *= 2.03;
    a *= 0.5;
  }
  return s;
}

// Storms: here and there the cloud is wound round a centre, tighter towards
// the middle, the way an oval storm winds the belts it sits between.
vec2 deckStorms(vec2 p) {
  vec2 g = floor(p / 3.0);
  vec2 o = p;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = g + vec2(float(i), float(j));
      if (dHash(c + 5.3) < 0.42) continue;
      vec2 centre = (c + 0.25 + 0.5 * vec2(dHash(c + 1.7), dHash(c + 9.2))) * 3.0;
      float rad = mix(0.45, 1.25, dHash(c + 3.3));
      vec2 dv = p - centre;
      float t = length(dv * vec2(0.7, 1.0)) / rad;
      float turn = 4.5 * exp(-1.7 * t * t) * (dHash(c + 7.7) > 0.5 ? 1.0 : -1.0);
      float cs = cos(turn);
      float sn = sin(turn);
      o += vec2(cs * dv.x - sn * dv.y, sn * dv.x + cs * dv.y) - dv;
    }
  }
  return o;
}

// Cloud belts from just above them: bands that follow the wind, torn into
// eddies and long filaments where two of them rub. q is the angle from the
// point under the ship, across the wind and along it. h is how high the
// cloud stands.
vec3 deckSurface(vec2 q, float px, out float h) {
  vec2 p = deckStorms(q * 34.0 + uSeed.xy * 3.0);
  // some belts flow smoothly and others churn
  float churn = mix(0.5, 1.7, smoothstep(0.3, 0.72, dNoise(vec2(3.7, p.y * 0.42 + uSeed.z))));
  // everything is drawn out along the wind
  vec2 ps = vec2(p.x * 0.55, p.y);
  vec2 w1 = vec2(dFbm(ps * 0.55 + 11.3, 4, 0.0), dFbm(ps * 0.55 + 47.9, 4, 0.0)) - 0.47;
  vec2 w2 = vec2(dFbm(ps * 1.4 + 3.4 * w1 + 5.2, 4, 0.0), dFbm(ps * 1.4 + 3.4 * w1 + 23.7, 4, 0.0)) - 0.47;
  vec2 d = ps + churn * (3.0 * w1 + 1.9 * w2);
  // A gas giant's deck is drawn a little softer than it could be: its finest
  // threads are left out and its tones roll into each other, so it reads as
  // cloud and not as engraving. An ice giant (uParams.w) keeps all its detail.
  float soft = 1.0 - step(0.5, uParams.w);
  float ppx = px * 34.0 * 2.4 * mix(1.0, 2.0, soft);
  float fine = dFbm(d * 2.4, soft > 0.5 ? 7 : 9, ppx);
  float f = smoothstep(0.3 - 0.05 * soft, 0.7 + 0.05 * soft, fine);

  // which belt this is, with its edge carried along by the eddies
  float bl = p.y * 0.5 + churn * (1.5 * w1.y + 0.6 * w2.y);
  float n = dNoise(vec2(1.3 + uSeed.x, bl)) + (fine - 0.5) * mix(0.55, 0.44, soft);
  vec3 c = mix(uColA, uColB, smoothstep(0.26, 0.4, n));
  c = mix(c, uColC, smoothstep(0.46, 0.58, n));
  c = mix(c, uColD, smoothstep(0.66, 0.78, n));
  // the odd belt in the planet's storm colour
  float rare = smoothstep(0.66, 0.8, dNoise(vec2(9.1, bl * 0.7 + 4.0 + uSeed.y)));
  c = mix(c, uColE, 0.7 * rare * (1.0 - smoothstep(0.46, 0.6, n)));
  c *= 0.66 + 0.62 * f;
  h = fine;
  if (uParams.w > 0.5) {
    // an ice giant's high white streaks of frozen methane
    float ci = dFbm(vec2(d.x * 0.2, d.y * 2.6) + 31.0, 7, ppx * 1.1);
    // they gather in a few belts, and fray into wisps
    float belt = smoothstep(0.42, 0.66, dNoise(vec2(5.5, bl * 0.8 + uSeed.z)));
    float streak = smoothstep(0.6, 0.69, ci) * belt * smoothstep(0.34, 0.6, fine);
    c = mix(c, vec3(0.88, 0.95, 1.0), 0.85 * streak);
    h += 0.5 * streak;
  }
  return c;
}
#endif

void main() {
  vec3 P = normalize(vObj);
  float fw = length(fwidth(vObj));
#ifdef PLANET_MAP
  // From space the planet wears its image. Close to the cloud tops or the
  // ground an image would smear, so the generated surface takes over there.
  float mapMix = uMapMix * smoothstep(0.12, 0.5, length(cameraPosition - uCenter) / uRadius - 1.0);
  Surf s;
  if (mapMix < 0.999) {
    s = surface(P, fw);
  } else {
    s.albedo = vec3(0.0);
    s.height = 0.0;
    s.spec = 0.0;
    s.gloss = 1.0;
    s.emissive = vec3(0.0);
    s.cloud = 0.0;
  }
  if (mapMix > 0.0) {
    vec3 tex = mapColor(P);
    s.albedo = mix(s.albedo, tex, mapMix);
    // lighter ground stands a little proud, which gives craters and ridges relief
    s.height = mix(s.height, dot(tex, vec3(0.3333)) * 0.22, mapMix);
    s.spec *= 1.0 - mapMix;
    s.emissive *= 1.0 - mapMix;
    s.cloud *= 1.0 - mapMix;
  }
#else
  Surf s = surface(P, fw);
#endif
  float deck = 0.0;
#ifdef PLANET_DECK
  // Down near the cloud tops the belts are drawn in full detail.
  deck = uDeckMix * (1.0 - smoothstep(0.12, 0.5, length(cameraPosition - uCenter) / uRadius - 1.0));
  if (deck > 0.0) {
    vec3 dn = uDeckFrame * normalize(vNormalW);
    // angles from the point under the ship: across the view, and ahead
    vec2 ang = vec2(atan(dn.x, dn.y), atan(dn.z, dn.y));
    // the belts run away from the ship at a slant
    vec2 q = vec2(DECK_COS * ang.x + DECK_SIN * ang.y, -DECK_SIN * ang.x + DECK_COS * ang.y);
    vec2 qx = dFdx(q);
    vec2 qy = dFdy(q);
    // Seen this low a pixel covers a long thin strip of cloud. Its width, not
    // its length, sets how fine the detail goes, or the far cloud would smear.
    float px = sqrt(max(abs(qx.x * qy.y - qx.y * qy.x), 1e-16));
    px = min(px, 1.6 * min(length(qx), length(qy)));
    vec3 dc = uColB;
    float dh = 0.5;
    bool pane = gl_FragCoord.x > uDeckWin.x && gl_FragCoord.x < uDeckWin.z
      && gl_FragCoord.y > uDeckWin.y && gl_FragCoord.y < uDeckWin.w;
    if (gl_FragCoord.y > uDeckCut || pane) dc = deckSurface(q, px, dh);
    s.albedo = mix(s.albedo, dc, deck);
    s.height = mix(s.height, dh, deck);
    s.spec *= 1.0 - deck;
    s.emissive *= 1.0 - deck;
    s.cloud *= 1.0 - deck;
  }
#endif
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunPos - vWorld);
  vec3 V = normalize(cameraPosition - vWorld);
#if PLANET_TYPE == 1
  vec3 Nb = N;
#ifdef PLANET_DECK
  // the low sun picks out every ridge of cloud
  // gentler relief on a gas giant, to go with its softer deck
  if (deck > 0.0) Nb = bumpNormal(N, vWorld, s.height, DECK_RELIEF * mix(0.65, 1.0, step(0.5, uParams.w)) * uRadius * deck);
#endif
#else
  float bumpFade = 1.0 - smoothstep(0.004, 0.03, fw);
  vec3 Nb = bumpNormal(N, vWorld, s.height, BUMP * uRadius * bumpFade);
#endif
  float gndl = dot(N, L);
  float ndl = dot(Nb, L);
  // air softens the terminator a little; past it the ground gets no light at all
  float soft = mix(0.012, 0.07, uAtm);
  float term = smoothstep(-soft, soft * 1.6, gndl);
  float diff = max(ndl, 0.0) * term + uAtm * 0.03 * term;

  float shadow = 1.0;
  if (uRing.z > 0.5) {
    float dn = dot(L, uRingNormal);
    if (abs(dn) > 1e-4) {
      float tt = dot(uCenter - vWorld, uRingNormal) / dn;
      if (tt > 0.0) {
        float rr = length(vWorld + L * tt - uCenter);
        float rt = (rr - uRing.x) / (uRing.y - uRing.x);
        if (rt > 0.0 && rt < 1.0) shadow = 1.0 - 0.8 * mix(ringDensity(rt), texture2D(uRingMap, vec2(rt, 0.5)).a, uRingMix);
      }
    }
  }

  vec3 sunCol = vec3(1.0, 0.96, 0.9) * 1.75;
  // the night side has only starlight on it: all but black
  vec3 col = s.albedo * (diff * shadow * sunCol + vec3(0.0012, 0.0014, 0.002));
  vec3 H = normalize(L + V);
  float sp = pow(max(dot(normalize(mix(N, Nb, 0.35)), H), 0.0), s.gloss) * s.spec * term * shadow;
  col += sunCol * sp * 0.6;

  if (s.cloud > 0.0) {
    float cl = max(gndl, 0.0) * 0.9 + 0.1 * term;
    vec3 cc = mix(vec3(1.0, 0.5, 0.25), vec3(1.0), smoothstep(0.0, 0.35, gndl)) * cl * 2.0 * shadow + vec3(0.001);
    col = mix(col * (1.0 - 0.35 * s.cloud), cc, s.cloud);
  }

  // a thin bright line of air, hard against the edge of the disc
  float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 dusk = vec3(1.0, 0.42, 0.18);
#if PLANET_TYPE == 1
  // methane swallows red light: an ice giant's twilight is deep blue, not orange,
  // and its disc darkens towards the edge
  dusk = mix(dusk, uAtmColor * vec3(0.25, 0.45, 0.9), uParams.w);
  col *= mix(1.0, 0.45 + 0.55 * pow(max(dot(N, V), 0.0), 0.55), uParams.w * (1.0 - deck));
#endif
  vec3 scat = mix(dusk, uAtmColor, smoothstep(-0.05, 0.3, gndl));
  // From far away haze gathers at the limb. From inside the atmosphere it
  // builds with distance instead, so nearby ground stays clear.
  float camAlt = length(cameraPosition - uCenter) / uRadius - 1.0;
  float near = 1.0 - smoothstep(0.08, 0.5, camAlt);
  float dist = length(cameraPosition - vWorld) / uRadius;
  float haze = mix(fres * 2.2 + 0.015, (1.0 - exp(-dist * 2.2)) * 0.75, near);
  // only where the sun reaches: the rim stops at the terminator
  float lit = mix(smoothstep(-0.06, 0.2, gndl), smoothstep(-0.25, 0.25, gndl), near);
  col += scat * haze * uAtm * lit * shadow;
  col += s.emissive;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const WORLD_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec3 vObj;
void main() {
  vObj = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

// Limb glow: brightness falls off exponentially with how far above the surface
// the view ray passes, lit only on the side that faces the star.
export const ATMOSPHERE_FRAG = /* glsl */ `
uniform vec3 uCenter;
uniform vec3 uSunPos;
uniform vec3 uColor;
uniform float uRadius;
uniform float uShell;
uniform float uStrength;
// the colour of the air at twilight: orange for most worlds, blue for an ice giant
uniform vec3 uDusk;
varying vec3 vWorld;
void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorld - ro);
  vec3 oc = uCenter - ro;
  float tca = max(dot(oc, rd), 0.0);
  vec3 off = ro + rd * tca - uCenter;
  float b = length(off);
  float hgt = (b - uRadius) / uRadius;
  float maxH = uShell - 1.0;
  float dens = exp(-max(hgt, 0.0) / (maxH * 0.13)) * smoothstep(maxH, maxH * 0.35, hgt);
  // seen from space the glow is a rim on the sunlit edge only
  float edge = 0.07;
  vec3 n = off / max(b, 1e-5);
  vec3 L = normalize(uSunPos - uCenter);
  float camAlt = (length(oc) - uRadius) / uRadius;
  float whiten = 0.0;
  if (camAlt < maxH) {
    // Standing in the air: brightness follows how much atmosphere the view ray
    // crosses, which is thick toward the horizon and thin overhead.
    vec3 up = -normalize(oc);
    float mu = dot(rd, up);
    float air = 0.075 / (max(mu, 0.0) + 0.075);
    dens = exp(-max(camAlt, 0.0) / (maxH * 0.6)) * air * air * 0.9;
    n = up;
    whiten = air * air;
    edge = 0.3;
  }
  float d = dot(n, L);
  float sun = smoothstep(-edge, edge * 3.0, d);
  vec3 col = mix(uDusk, uColor, smoothstep(-0.1, 0.35, d));
  // thick air toward the horizon scatters every colour, so the sky pales there
  // (surface.ts repeats this so its haze matches)
  col = mix(col, col * 0.45 + vec3(0.3) * (col.r + col.g + col.b), whiten);
  float fwd = pow(max(dot(rd, L), 0.0), 6.0);
  gl_FragColor = vec4(col * dens * sun * uStrength * (1.0 + 2.0 * fwd), 1.0);
}
`;

export const RING_FRAG = /* glsl */ `
uniform vec3 uCenter;
uniform vec3 uSunPos;
uniform vec3 uColA;
uniform vec3 uColB;
uniform float uRadius;
uniform float uInner;
uniform float uOuter;
uniform vec3 uRingNormal;
uniform sampler2D uRingMap;
uniform float uRingMix;
varying vec3 vWorld;
varying vec3 vObj;
${NOISE}
${RING_DENSITY}
void main() {
  float r = length(vWorld - uCenter);
  float t = (r - uInner) / (uOuter - uInner);
  float d = ringDensity(t);
  vec4 ringTex = texture2D(uRingMap, vec2(clamp(t, 0.0, 1.0), 0.5));
  d = mix(d, ringTex.a, uRingMix);
  vec3 L = normalize(uSunPos - vWorld);
  vec3 oc = vWorld - uCenter;
  float b = dot(oc, L);
  float d2 = dot(oc, oc) - b * b;
  float sh = b < 0.0 ? 1.0 - smoothstep(uRadius * 0.96, uRadius * 1.04, sqrt(max(d2, 0.0))) : 0.0;
  float tone = 0.5 + gnoise(vec3(t * 9.0, 1.7, 4.4));
  vec3 col = mix(uColA, uColB, clamp(tone, 0.0, 1.0));
  col = mix(col, ringTex.rgb * 1.5, uRingMix);
  vec3 V = normalize(cameraPosition - vWorld);
  float lit = 0.45 + 0.55 * abs(dot(uRingNormal, L));
  // back-lit rings scatter forward and look brighter where they are thin
  float fwd = pow(max(dot(-V, L), 0.0), 4.0) * (1.0 - d) * 0.8;
  col *= (lit + fwd) * 2.2 * (1.0 - sh * 0.94) + 0.012;
  gl_FragColor = vec4(col, d * 0.92);
}
`;

// How many sunspots and sunspot groups the star's shader is told about.
export const SUN_SPOT_COUNT = 18;
export const SUN_REGION_COUNT = 6;

export const SUN_FRAG = /* glsl */ `
#define SPOT_N ${SUN_SPOT_COUNT}
#define REGION_N ${SUN_REGION_COUNT}
uniform float uTime;
uniform float uIntensity;
// xyz: where the spot sits on the unit sphere, w: its radius
uniform vec4 uSpots[SPOT_N];
// xyz: the middle of a sunspot group, w: how far its bright surroundings reach
uniform vec4 uRegions[REGION_N];
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormalW;
${NOISE}
// Convection cells that slowly shift and reform. x: distance to the middle of
// the nearest cell, y: distance to the dark lane between it and its neighbour.
vec2 granules(vec3 p, float t) {
  vec3 i = floor(p);
  vec3 f = p - i;
  float d1 = 8.0;
  float d2 = 8.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      for (int z = -1; z <= 1; z++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 h = hash3(i + g);
        vec3 r = g + 0.5 + 0.36 * sin(t * (0.7 + 0.3 * h.yzx) + h * 6.2832) - f;
        float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
      }
    }
  }
  d1 = sqrt(d1);
  return vec2(d1, sqrt(d2) - d1);
}
vec3 heatColor(float h) {
  vec3 c = mix(vec3(0.08, 0.01, 0.0), vec3(0.6, 0.07, 0.004), smoothstep(0.0, 0.3, h));
  c = mix(c, vec3(1.0, 0.2, 0.014), smoothstep(0.24, 0.52, h));
  c = mix(c, vec3(1.0, 0.36, 0.05), smoothstep(0.5, 0.8, h));
  c = mix(c, vec3(1.0, 0.7, 0.3), smoothstep(0.78, 1.25, h));
  return c * (0.4 + 0.8 * h);
}
void main() {
  vec3 P = normalize(vObj);
  float fw = length(fwidth(vObj));
  float t = uTime * 0.03;
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float mu = max(dot(N, V), 0.0);

  // the slow churn that carries everything else along with it
  vec3 w = vec3(fbm(P * 2.0 + vec3(0.0, t, 0.0), fw * 2.0, 3), fbm(P * 2.0 + vec3(t, 5.0, 0.0), fw * 2.0, 3), fbm(P * 2.0 + vec3(9.0, 0.0, t), fw * 2.0, 3));
  float cells = fbm(P * 3.4 + w * 1.4 + vec3(0.0, t * 0.6, 0.0), fw * 3.4, 5);

  // granulation: bright tops of rising gas, outlined by the cooler gas sinking between them
  const float GF = 66.0;
  float gk = 1.0 - smoothstep(0.22, 0.6, fw * GF);
  float gran = 0.0;
  if (gk > 0.0) {
    vec2 g = granules(P * GF + w * 4.0, uTime * 0.3);
    gran = (smoothstep(-0.02, 0.34, g.y) * (1.0 - 0.6 * g.x) - 0.55) * gk;
  }
  float fine = fbm(P * 130.0 + w * 6.0 + vec3(t * 3.0, 0.0, -t * 2.0), fw * 130.0, 3);
  // patches where the cells are larger or smaller, brighter or duller
  float mott = fbm(P * 9.0 + w * 2.0 + 19.0, fw * 9.0, 4);

  // faculae: a bright stringy network, crowded around the sunspot groups
  float act = 0.0;
  for (int i = 0; i < REGION_N; i++) {
    act = max(act, 1.0 - smoothstep(0.3, 1.0, length(P - uRegions[i].xyz) / uRegions[i].w));
  }
  float net = 1.0 - abs(fbm(P * 17.0 + w * 3.0 + 7.0, fw * 17.0, 4)) * 4.5;
  net = smoothstep(0.3, 0.95, net);

  // Sunspots: a dark core with a ragged edge, inside a paler ring combed into
  // threads that point away from the middle.
  float rough = fbm(P * 15.0 + 31.0, fw * 15.0, 3);
  float umbra = 0.0;
  float pen = 0.0;
  float comb = 0.0;
  for (int i = 0; i < SPOT_N; i++) {
    vec3 c = uSpots[i].xyz;
    float r = uSpots[i].w;
    vec3 dl = P - c;
    float d = length(dl) / r;
    if (d > 1.9) continue;
    float dd = d * (1.0 + 0.5 * rough);
    vec3 e1 = normalize(cross(c, vec3(0.0, 1.0, 0.0)));
    vec3 e2 = cross(c, e1);
    vec2 q = vec2(dot(dl, e1), dot(dl, e2));
    vec2 dir = q / max(length(q), 1e-5);
    float k = float(i) * 3.1;
    float threads = gnoise(vec3(dir * 8.0, k + dd * 1.2)) + 0.6 * gnoise(vec3(dir * 21.0, k * 0.7 + dd * 2.2));
    float aa = fw / r;
    float pm = 1.0 - smoothstep(0.84 - aa, 1.0 + aa, dd + threads * 0.13);
    float um = 1.0 - smoothstep(0.36 - aa, 0.5 + aa, dd + threads * 0.05);
    comb = mix(comb, threads, pm);
    pen = max(pen, pm);
    umbra = max(umbra, um);
  }

  float heat = 0.6 + cells * 0.42 + mott * 0.2 + gran * (0.26 + 0.2 * mott) + fine * 0.16 * gk + net * 0.04;
  // faculae show best where the surface is seen at a slant, toward the limb
  heat += net * act * (0.22 + 0.3 * (1.0 - mu));
  heat = mix(heat, 0.33 + 0.2 * comb + gran * 0.08, pen);
  heat = mix(heat, 0.06 + 0.05 * fine, umbra);

  vec3 col = heatColor(heat);
  // limb darkening: at the edge the view only reaches the cooler, redder upper layers
  float limb = 0.34 + 0.66 * pow(mu, 0.55);
  col = mix(col * vec3(1.0, 0.5, 0.24), col, pow(mu, 0.45));
  gl_FragColor = vec4(col * limb * uIntensity, 1.0);
}
`;

// Magnetic loops: thin tubes of glowing gas arching between a pair of sunspots.
export const LOOP_VERT = /* glsl */ `
attribute float aSeed;
attribute vec3 aSway;
uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
  vUv = uv;
  vSeed = aSeed;
  // the top of each loop leans slowly from side to side; its feet stay put
  float arch = sin(3.14159 * uv.x);
  vec3 p = position + aSway * arch * arch * sin(uTime * (0.22 + 0.2 * fract(aSeed * 5.3)) + aSeed * 40.0);
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const LOOP_FRAG = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying float vSeed;
varying vec3 vWorld;
varying vec3 vNormalW;
${NOISE}
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  // a strand of thin gas is brightest through its middle and fades out at its edges
  float core = pow(abs(dot(N, V)), 1.25);
  float s = vUv.x;
  float arch = sin(3.14159 * s);
  // knots of plasma streaming along the strand from one foot to the other
  float way = fract(vSeed * 9.7) < 0.5 ? 1.0 : -1.0;
  float speed = 0.22 + 0.3 * fract(vSeed * 7.3);
  float knots = gnoise(vec3(s * 7.0 - way * uTime * speed, vSeed * 31.0, 0.5));
  knots += 0.5 * gnoise(vec3(s * 19.0 - way * uTime * speed * 1.6, vSeed * 17.0, 2.5));
  float flow = clamp(0.6 + knots * 0.95, 0.08, 1.5);
  // each strand brightens and dims on its own slow clock
  float life = 0.5 + 0.5 * sin(uTime * (0.1 + 0.12 * fract(vSeed * 3.7)) + vSeed * 50.0);
  life = 0.22 + 0.78 * smoothstep(0.05, 0.75, life);
  // denser, so brighter, low down near the feet
  float dense = mix(1.0, 0.5, arch);
  vec3 col = mix(vec3(1.0, 0.27, 0.04), vec3(1.0, 0.8, 0.42), clamp(flow * 0.75, 0.0, 1.0));
  gl_FragColor = vec4(col * core * flow * life * dense * uIntensity, 1.0);
}
`;

export const BILLBOARD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// The corona is drawn on a card facing the camera, but its structure is looked
// up by direction from the star, so its streamers stay fixed to the star and
// change as the view moves around it instead of sliding with the screen.
export const CORONA_FRAG = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSize;
uniform float uRadius;
uniform float uSpin;
// how much of the wide outer corona to draw: 1 from afar, less from a ship close in
uniform float uOuter;
uniform vec3 uCenter;
varying vec3 vWorld;
${NOISE}
void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorld - ro);
  vec3 oc = uCenter - ro;
  // the point where this line of sight passes closest to the star
  vec3 off = ro + rd * dot(oc, rd) - uCenter;
  float len = length(off);
  float b = len / uRadius;
  if (b < 0.985) discard;
  vec3 n = off / max(len, 1e-5);
  float cs = cos(uSpin);
  float sn = sin(uSpin);
  n = vec3(n.x * cs - n.z * sn, n.y, n.x * sn + n.z * cs);
  float fw = length(fwidth(n));
  float h = max(b - 1.0, 0.0);
  float t = uTime * 0.02;

  // streamers: a few broad tongues, mostly over the low latitudes, that reach further out
  float lowLat = 1.0 - 0.7 * smoothstep(0.35, 0.95, abs(n.y));
  float streamer = smoothstep(-0.08, 0.4, fbm(n * 1.8 + vec3(4.0, t, 0.0), 0.0, 3)) * lowLat;
  // fine rays running straight out from the surface
  vec3 q = n * (1.0 + 0.05 * b);
  float rays = fbm(q * 10.0 + vec3(0.0, 0.0, t * 2.0), fw * 10.0, 4) * 1.5 + fbm(q * 31.0 + 3.0, fw * 31.0, 3) * 0.9;
  float thread = clamp(1.0 + rays * 1.1, 0.2, 2.2);

  // a thin red skin right at the limb, then a bright inner corona that hugs
  // the star and thins out steeply with height
  float skin = exp(-h * 70.0);
  float inner = exp(-h * 19.0) * 0.6;
  float outer = (0.1 * pow(b, -7.0) + 0.1 * streamer * pow(b, -3.4)) * uOuter;
  float glow = inner * (0.7 + 0.3 * thread) + outer * thread * smoothstep(0.0, 0.12, h);
  glow *= 1.0 - smoothstep(uSize * 0.5, uSize * 0.92, b);

  vec3 col = mix(vec3(1.0, 0.6, 0.3), vec3(1.0, 0.84, 0.6), exp(-h * 5.0)) * glow;
  col += vec3(1.0, 0.24, 0.06) * skin * (0.7 + 0.5 * thread);
  gl_FragColor = vec4(col * uIntensity, 1.0);
}
`;

export const HALO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float g = exp(-r * r * 5.5) * (1.0 - smoothstep(0.7, 1.0, r));
  gl_FragColor = vec4(uColor * g * uIntensity, 1.0);
}
`;

export const STAR_VERT = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aPhase;
attribute float aAppear;
uniform float uTime;
uniform float uPixelRatio;
uniform float uFade;
uniform float uReveal;
varying vec3 vColor;
void main() {
  float on = smoothstep(aAppear - 0.01, aAppear + 0.04, uReveal);
  float pulse = 1.0 + 1.4 * on * (1.0 - smoothstep(aAppear, aAppear + 0.14, uReveal));
  float tw = 0.86 + 0.14 * sin(uTime * (0.6 + aPhase * 0.25) + aPhase * 40.0);
  vColor = aColor * tw * uFade * mix(0.55, 1.0, on);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio * mix(0.8, 1.0, on) * pulse;
}
`;

export const STAR_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 5.0) * (1.0 - smoothstep(0.8, 1.0, d));
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

export const DUST_VERT = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aColor;
attribute float aSize;
attribute float aDelay;
uniform float uBuild;
uniform float uPixelRatio;
uniform float uScale;
uniform float uOpacity;
uniform float uHaze;
varying vec3 vColor;
void main() {
  float t = clamp(uBuild * 1.7 - aDelay * 0.7, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - t, 3.0);
  // particles spiral in from a scattered shell to their place in the disc
  float ang = (1.0 - e) * 2.6;
  float c = cos(ang);
  float s = sin(ang);
  vec3 start = vec3(aStart.x * c - aStart.z * s, aStart.y, aStart.x * s + aStart.z * c);
  vec3 pos = mix(start, position, e);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float ps = aSize * uPixelRatio * uScale / max(-mv.z, 0.001);
  // haze sprites may grow large; stars stay pin-points however close they get
  float cap = (aSize > 1.0 ? 150.0 : 4.5) * uPixelRatio;
  float fade = min(1.0, ps * ps) * smoothstep(0.4, 3.0, -mv.z) * min(1.0, cap / max(ps, 0.001));
  if (aSize > 1.0) fade *= smoothstep(6.0, 40.0, -mv.z) * uHaze;
  gl_PointSize = clamp(ps, 1.0, cap);
  vColor = aColor * uOpacity * fade * smoothstep(0.0, 0.25, t);
}
`;

export const DUST_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 4.0) * (1.0 - smoothstep(0.75, 1.0, d));
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

export const NEBULA_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const NEBULA_FRAG = /* glsl */ `
uniform vec3 uBandNormal;
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  float bd = dot(d, uBandNormal);
  float band = exp(-bd * bd / 0.05);
  float n = fbm(d * 3.0 + 11.0, 0.0, 6);
  float n2 = fbm(d * 6.5 + 37.0, 0.0, 6);
  float lanes = smoothstep(-0.05, 0.3, fbm(d * 5.0 + vec3(40.0, 3.0, 9.0), 0.0, 6));
  vec3 col = vec3(0.0025, 0.003, 0.0055);
  col += vec3(0.5, 0.56, 0.72) * band * (0.55 + n * 1.3) * 0.032 * (1.0 - 0.75 * lanes);
  col += vec3(0.5, 0.14, 0.32) * smoothstep(0.12, 0.45, n2) * 0.012 * (0.35 + band);
  col += vec3(0.08, 0.22, 0.46) * smoothstep(0.1, 0.45, fbm(d * 2.0 + 90.0, 0.0, 5)) * 0.01;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

// Hyperspace streaks live in camera space: each one is a thin quad stretched
// along the view axis, so it projects to a line radiating from the centre.
export const WARP_VERT = /* glsl */ `
attribute vec3 aSeed;
attribute float aTint;
uniform float uTravel;
uniform float uStretch;
uniform float uDepth;
uniform float uWidth;
uniform vec2 uResolution;
varying float vAlong;
varying float vAcross;
varying float vFade;
varying float vTint;
void main() {
  float z = -(mod(aSeed.z + uTravel, uDepth) + 1.5);
  float len = 0.05 + uStretch * (50.0 + 90.0 * aTint);
  vec3 head = vec3(aSeed.xy, z);
  vec3 tail = vec3(aSeed.xy, z - len);
  vec4 ch = projectionMatrix * vec4(head, 1.0);
  vec4 ct = projectionMatrix * vec4(tail, 1.0);
  vec2 radial = ch.xy / ch.w;
  radial.x *= uResolution.x / uResolution.y;
  vec2 dir = normalize(radial + vec2(1e-5));
  vec2 nrm = vec2(-dir.y, dir.x);
  vec4 clip = mix(ch, ct, position.x);
  vec2 px = nrm * position.y * uWidth * (1.0 + uStretch);
  clip.xy += px / uResolution * 2.0 * clip.w;
  gl_Position = clip;
  vAlong = position.x;
  vAcross = position.y;
  vTint = aTint;
  vFade = smoothstep(uDepth, uDepth * 0.55, -z) * smoothstep(1.5, 7.0, -z);
}
`;

export const WARP_FRAG = /* glsl */ `
uniform float uIntensity;
varying float vAlong;
varying float vAcross;
varying float vFade;
varying float vTint;
void main() {
  float across = exp(-vAcross * vAcross * 3.5);
  float along = pow(1.0 - vAlong, 1.6);
  vec3 col = mix(vec3(0.55, 0.75, 1.0), vec3(1.0), vTint);
  gl_FragColor = vec4(col * across * along * vFade * uIntensity, 1.0);
}
`;

// ---------------------------------------------------------------------------
// Landing site. A patch of real terrain laid on the planet under the ship: a
// flat pad where it touched down, rolling ground beyond, ranges on the horizon.
// Coordinates are in "site units" (uScale world units each): x to the right of
// the windscreen, y forward.
