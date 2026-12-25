// The landscape seen through the windscreen after touchdown.
//
// It is ray-marched per pixel instead of drawn as a mesh: every pixel finds its
// own point on an eroded height field, then gets detail down to its own size,
// a cast shadow, coloured sky light and aerial perspective. That is far more
// work than the galaxy can afford every frame, but the ship is parked, so the
// engine renders it once into a texture (a few strips per frame, hidden by the
// landing flash) and afterwards only draws that texture over the live sky.

export const SURFACE_VERT = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Draws the baked landscape over the sky. The texture is premultiplied. */
export const SURFACE_SHOW_FRAG = /* glsl */ `
uniform sampler2D uMap;
// how far the picture has slid down the screen, in screen heights: the ship
// pitches its nose up on departure and the ground has to fall away with it
uniform float uDrop;
varying vec2 vNdc;
void main() {
  vec2 uv = vNdc * 0.5 + 0.5;
  uv.y += uDrop;
  if (uv.y > 1.0) discard;
  gl_FragColor = texture2D(uMap, uv);
}
`;

// A photograph standing in for the rendered landscape. It is laid over the
// whole view, and its colours are passed through the inverse of the tone curve
// the finished frame gets, so it reaches the screen looking as it was made.
export const SURFACE_PHOTO_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uDrop;
// x, y: how much of the picture one screen spans; z: rows skipped at its top
uniform vec3 uFit;
uniform float uExposure;
// x: which sky to cut out of the picture so the live one shows (0 none, 1 a
// blown-out white sky, 2 a black one); y: how far down the picture to look for it
uniform vec2 uKey;
// the brightest the picture is allowed to get; a daylight sky needs a lower one
// than a night scene, or it flares through the bloom and washes the view out
uniform float uPeak;
// 1 at rest; grows as the ship lifts off, pushing in on the middle of the windscreen
uniform float uZoom;
varying vec2 vNdc;

vec3 untone(vec3 c) {
  const mat3 IN = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 OUT = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  // highlights roll off towards the peak instead of clipping at it
  vec3 y = max(inverse(OUT) * c, 0.0);
  float knee = uPeak * 0.75;
  y = min(y, knee) + (uPeak - knee) * (1.0 - exp(-max(y - knee, 0.0) / (uPeak - knee)));
  vec3 a = 1.0 - 0.983729 * y;
  vec3 b = 0.0245786 - 0.432951 * y;
  vec3 k = -(0.000090537 + 0.238081 * y);
  vec3 v = (-b + sqrt(max(b * b - 4.0 * a * k, 0.0))) / (2.0 * a);
  return max(inverse(IN) * v, 0.0) * 0.6 / uExposure;
}

void main() {
  vec2 uv = vNdc * 0.5 + 0.5;
  uv = (uv - vec2(0.5, 0.69)) / uZoom + vec2(0.5, 0.69);
  uv.y += uDrop;
  if (uv.y > 1.0) discard;
  float down = uFit.z + (1.0 - uv.y) * uFit.y;
  vec3 col = vec3(0.0);
  float alpha = 1.0;
  if (down < 1.0) {
    vec3 px = texture2D(uMap, vec2(0.5 + (uv.x - 0.5) * uFit.x, 1.0 - down)).rgb;
    if (down < uKey.y) {
      float inSky = 1.0 - smoothstep(uKey.y * 0.85, uKey.y, down);
      if (uKey.x > 1.5) alpha = mix(1.0, smoothstep(0.012, 0.05, max(px.r, max(px.g, px.b))), inSky);
      else if (uKey.x > 0.5) {
        alpha = mix(1.0, 1.0 - smoothstep(0.5, 0.82, min(px.r, min(px.g, px.b))), inSky);
        // pixels on the skyline are part sky: take the white back out of them
        px = clamp((px - (1.0 - alpha)) / max(alpha, 0.08), 0.0, 1.0);
      }
    }
    col = untone(px);
  }
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * A 360-degree photograph of a landscape, shown as the ship's surroundings.
 * Each pixel looks up the direction it faces, so the view has true
 * perspective and turns with the ship.
 */
export const SURFACE_PANO_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
  vDir = transpose(mat3(viewMatrix)) * (v.xyz / v.w);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const SURFACE_PANO_FRAG = /* glsl */ `
uniform sampler2D uMap;
// world directions into the landing site's frame: right, up, straight ahead
uniform mat3 uFrame;
// the picture is a band around the horizon: the elevation of its bottom and top edges
uniform vec2 uBand;
// how far along the picture (0 to 1) straight ahead is, and how much of a
// full turn the picture covers
uniform float uHeading;
uniform float uSpan;
// a small turn of the head: to the right, and up
uniform vec2 uLook;
// the size of one pixel of the picture, and how hard to sharpen it
uniform vec2 uTexel;
uniform float uSharpen;
uniform float uExposure;
uniform float uPeak;
uniform float uFade;
// 1 where the picture looks out over open sea: everything below its horizon is
// then drawn live, as moving water that reflects the picture's own sky
uniform float uWater;
uniform float uTime;
varying vec3 vDir;

// Water, in metres. The ship's eye is this far above the mean sea level.
#define SEA_EYE 7.0
#define SEA_AMP 1.5
#define SEA_OCT 30.0

// The height of the sea at a point, about its mean level. It is a sum of swells
// running towards the ship from a spread of bearings, each shorter and lower
// than the last and each carried along a little by those before it, which is
// what gathers water into sharp crests and long flat troughs. Each swell moves
// at the speed water of its length does. Only the first n are summed, the last
// of them faded in, so that waves too small to see at a distance leave no noise.
float seaHeight(vec2 p, float n) {
  float f = 0.15;
  float a = 1.0;
  float sum = 0.0;
  float tot = 0.0;
  for (int i = 0; i < int(SEA_OCT); i++) {
    float fi = float(i);
    float w = clamp(n - fi, 0.0, 1.0);
    if (w > 0.0) {
      float ang = 0.3 + 1.05 * sin(fi * 2.399 + 0.6);
      vec2 dir = vec2(sin(ang), cos(ang));
      float x = dot(dir, p) * f + uTime * sqrt(9.8 * f) + fi * 1.7;
      float e = exp(sin(x) - 1.0);
      p -= dir * e * cos(x) * a * (0.3 / f) * w;
      sum += (e - 0.47) * a * w;
    }
    tot += a;
    a *= 0.83;
    f *= 1.17;
  }
  return SEA_AMP * sum / tot * 4.0;
}

vec3 untone(vec3 c) {
  const mat3 IN = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 OUT = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  vec3 y = max(inverse(OUT) * c, 0.0);
  float knee = uPeak * 0.75;
  y = min(y, knee) + (uPeak - knee) * (1.0 - exp(-max(y - knee, 0.0) / (uPeak - knee)));
  vec3 a = 1.0 - 0.983729 * y;
  vec3 b = 0.0245786 - 0.432951 * y;
  vec3 k = -(0.000090537 + 0.238081 * y);
  vec3 v = (-b + sqrt(max(b * b - 4.0 * a * k, 0.0))) / (2.0 * a);
  return max(inverse(IN) * v, 0.0) * 0.6 / uExposure;
}

// the picture's sky in a given direction, never lower than just clear of its horizon
vec3 skyAt(float yaw, float pitch) {
  float v = (clamp(pitch, 0.012, uBand.y) - uBand.x) / (uBand.y - uBand.x);
  return texture2D(uMap, vec2(clamp(uHeading + yaw / (6.2831853 * uSpan), 0.002, 0.998), min(v, 0.998))).rgb;
}

vec3 sea(float yaw, float pitch) {
  vec3 rd = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
  float down = max(-rd.y, 1e-4);
  // where the ray meets the mean level, and how much sea one pixel covers there:
  // little across the view, a great deal along it near the horizon
  float t = SEA_EYE / down;
  vec2 gnd = rd.xz * t;
  float across = max(min(length(dFdx(gnd)), length(dFdy(gnd))), 0.004);
  float along = max(max(length(dFdx(gnd)), length(dFdy(gnd))), across);
  // waves shorter than two pixels across are left out
  float n = clamp(log(3.1416 / (0.15 * across)) / log(1.17), 3.0, SEA_OCT);
  // walk the ray down onto the surface; the big swells are enough to place it
  float nm = min(n, 12.0);
  float tt = (SEA_EYE - SEA_AMP * 2.2) / down;
  vec3 p = vec3(0.0);
  for (int i = 0; i < 28; i++) {
    p = vec3(0.0, SEA_EYE, 0.0) + rd * tt;
    float gap = p.y - seaHeight(p.xz, nm);
    if (gap < 0.002 * tt) break;
    tt += gap / (down + 0.55);
  }
  // the slope there, measured over the pixel's footprint so that it is already smoothed
  vec2 fw = normalize(rd.xz);
  vec2 sd = vec2(fw.y, -fw.x);
  float ea = max(0.5 * along, 0.03);
  float es = max(0.5 * across, 0.03);
  float h0 = seaHeight(p.xz, n);
  float hf = seaHeight(p.xz + fw * ea, n);
  float hs = seaHeight(p.xz + sd * es, n);
  vec2 grad = fw * (hf - h0) / ea + sd * (hs - h0) / es;
  vec3 nrm = normalize(vec3(-grad.x, 1.0, -grad.y));
  // Slopes too small to draw still tip the surface every way at once, so far-off
  // water mirrors a blur of sky from well above the horizon, never the horizon itself.
  float lost = 1.0 - exp(-along / 6.0);
  float cosv = max(dot(nrm, -rd), 0.0);
  vec3 r = reflect(rd, nrm);
  float ryaw = atan(r.x, r.z);
  float rpitch = max(asin(clamp(abs(r.y), 0.0, 1.0)), 0.03) + 0.16 * lost;
  vec3 sky = 0.5 * (skyAt(ryaw, rpitch) + skyAt(ryaw + 0.05, rpitch * 1.6 + 0.03));
  float fres = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
  fres = mix(fres, 0.5, lost * 0.75);
  // the water's own colour: sky light that went in and came back out, blue-green and dim
  vec3 high = skyAt(yaw, 0.7);
  vec3 body = high * vec3(0.07, 0.2, 0.25);
  // brighter where a crest is thin enough for light to pass through
  body += high * vec3(0.03, 0.14, 0.12) * smoothstep(0.1, 1.6, h0) * (1.0 - lost);
  vec3 col = mix(body, sky, fres);
  // the last of it melts into the haze on the horizon
  return mix(col, skyAt(yaw, 0.0), smoothstep(-0.012, -0.0015, pitch) * 0.85);
}

void main() {
  vec3 d = uFrame * normalize(vDir);
  float yaw = atan(d.x, d.z) + uLook.x;
  float pitch = asin(clamp(d.y, -1.0, 1.0)) + uLook.y;
  if (uWater > 0.5 && pitch < 0.0) {
    gl_FragColor = vec4(untone(clamp(sea(yaw, pitch), 0.0, 1.0)), uFade);
    return;
  }
  float v = (pitch - uBand.x) / (uBand.y - uBand.x);
  // Below the picture's bottom edge there is nothing to show, and holding its last
  // row of pixels draws them out into vertical streaks under a hard line. The console
  // covers that part of the view while parked, but not as it fades on the way out.
  // So the ground carries on past the edge instead: the picture folded back on
  // itself, drawn out more the further down it goes, as ground underfoot is, and
  // never reaching back up as far as the horizon.
  float reach = max(-uBand.x / (uBand.y - uBand.x), 0.04) * 0.6;
  if (v < 0.0) v = reach * (1.0 - exp(v / reach));
  v = clamp(v, 0.002, 0.998);
  vec2 uv = vec2(uHeading + yaw / (6.2831853 * uSpan), v);
  vec3 px = texture2D(uMap, uv).rgb;
  // The picture is shown larger than it was shot, which softens it. Push each
  // pixel away from the average of its neighbours to bring the edges back.
  vec3 near = texture2D(uMap, uv + vec2(uTexel.x, 0.0)).rgb + texture2D(uMap, uv - vec2(uTexel.x, 0.0)).rgb
    + texture2D(uMap, uv + vec2(0.0, uTexel.y)).rgb + texture2D(uMap, uv - vec2(0.0, uTexel.y)).rgb;
  vec3 edge = px - near * 0.25;
  // leave large jumps alone so bright rims don't get halos
  px = clamp(px + edge * uSharpen / (1.0 + 14.0 * length(edge)), 0.0, 1.0);
  gl_FragColor = vec4(untone(px), uFade);
}
`;

export const SURFACE_BAKE_FRAG = /* glsl */ `
uniform mat4 uProjInv;
uniform mat3 uViewToLocal;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uSeed;
uniform vec4 uParams;
uniform vec3 uColA;
uniform vec3 uColB;
uniform vec3 uColC;
uniform vec3 uColD;
uniform vec3 uAtmColor;
uniform float uAtm;
uniform float uSky;
uniform float uPixel;
varying vec2 vNdc;

// Site units: 1.0 is the planet's radius; the ship stands at the origin.
#define PAD 0.004
#define LEVEL 0.0027
#define DROP 0.15
#define FREQ 6.5
#define AMP 0.088
#define HMAX 0.125
#define TMAX 0.95

const mat2 M2 = mat2(0.8, -0.6, 0.6, 0.8);

float hash2(ivec2 c) {
  uint x = uint(c.x) * 0x9E3779B1u;
  x = (x ^ (x >> 15)) + uint(c.y) * 0x85EBCA77u;
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return float(x) * (1.0 / 4294967295.0);
}

// value noise and its gradient
vec3 noised(vec2 x) {
  vec2 i = floor(x);
  vec2 f = x - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  ivec2 c = ivec2(i);
  float a = hash2(c);
  float b = hash2(c + ivec2(1, 0));
  float d = hash2(c + ivec2(0, 1));
  float e = hash2(c + ivec2(1, 1));
  float k = a - b - d + e;
  return vec3(a + (b - a) * u.x + (d - a) * u.y + k * u.x * u.y, du * (vec2(b - a, d - a) + k * u.yx));
}

float vfbm(vec2 p, int oct) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < oct; i++) {
    s += a * noised(p).x;
    p = M2 * p * 2.03;
    a *= 0.5;
  }
  return s;
}

// Fractal noise whose fine octaves are damped wherever the ground is already
// steep. It reads as weathering: sharp ridgelines, smooth valley floors, gullies
// that run downhill.
float erode(vec2 p, int oct) {
  float a = 0.0;
  float b = 1.0;
  vec2 d = vec2(0.0);
  for (int i = 0; i < oct; i++) {
    vec3 n = noised(p);
    d += n.yz;
    a += b * n.x / (1.0 + dot(d, d));
    b *= 0.5;
    p = M2 * p * 2.0;
  }
  return a;
}

#if PLANET_TYPE == 2
float craters(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  float h = 0.0;
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    ivec2 c = ivec2(i) + ivec2(x, y);
    if (hash2(c + ivec2(31, 97)) < 0.42) continue;
    vec2 o = vec2(float(x), float(y)) + vec2(hash2(c), hash2(c + ivec2(57, 113)));
    float rr = hash2(c + ivec2(11, 7));
    float r = 0.13 + 0.3 * rr * rr;
    float d = length(o - f) / r;
    float bowl = d < 1.0 ? d * d - 1.0 : 0.0;
    float rim = exp(-(d - 1.0) * (d - 1.0) * 16.0);
    h += r * (bowl * 0.55 + rim * 0.2);
  }
  return h;
}
#endif

// Height of the ground above the planet's datum.
float terrain(vec2 p, int oct) {
  float d = length(p);
  vec2 q = p * FREQ + vec2(uSeed * 17.31, uSeed * 9.17);
  float e = erode(q, oct);
  // low rolling country around the ship, climbing to a range in the distance
  float rise = mix(0.07, 1.0, smoothstep(0.05, 0.42, d));
  float h = (e - 0.3) * AMP * rise + 0.0031;
#if PLANET_TYPE == 2
  vec2 cq = p + vec2(uSeed * 3.1, uSeed * 5.7);
  // big craters shape the skyline; the smaller ones only matter up close
  float cr = craters(cq * 17.0);
  if (oct > 7) cr += craters(cq * 43.0 + 7.3) * 0.42;
  if (oct > 9) cr += craters(cq * 131.0 + 2.1) * 0.16;
  h += cr * 0.021 * uParams.x;
#endif
  h = mix(h, PAD, 1.0 - smoothstep(0.006, 0.034, d));
  // hummocks and outcrops, too small to matter until you are close
  if (oct > 8) h += (vfbm(p * 290.0 + 3.0, min(oct - 6, 7)) - 0.5) * 0.0009 * smoothstep(0.003, 0.012, d);
  return h;
}

// Where a ray meets the liquid that fills the lows. The surface follows the
// planet's curve, so this is a quadratic rather than a plane.
float liquidT(vec3 ro, vec3 rd) {
  float a = DROP * dot(rd.xz, rd.xz);
  float b = rd.y + 2.0 * DROP * dot(ro.xz, rd.xz);
  float c = ro.y + DROP * dot(ro.xz, ro.xz) - LEVEL;
  if (a < 1e-9) return b < 0.0 ? -c / b : 1e9;
  float disc = b * b - 4.0 * a * c;
  if (disc < 0.0) return 1e9;
  float t = (-b - sqrt(disc)) / (2.0 * a);
  return t > 0.0 ? t : 1e9;
}

// Marches until the ray dips under the ground. Heights are measured from the
// planet's curve, so far country sinks behind the horizon.
float trace(vec3 ro, vec3 rd, int steps, out bool hit) {
  hit = true;
  float tEnd = TMAX;
  bool wet = false;
#if PLANET_TYPE == 0 || PLANET_TYPE == 3
  float tw = liquidT(ro, rd);
  if (tw < tEnd) { tEnd = tw; wet = true; }
#endif
  float t = 0.0012;
  float prev = t;
  bool found = false;
  for (int i = 0; i < steps; i++) {
    vec3 p = ro + rd * t;
    float y = p.y + DROP * dot(p.xz, p.xz);
    if (y > HMAX && rd.y + 2.0 * DROP * dot(p.xz, rd.xz) > 0.0) { hit = false; return t; }
    float h = y - terrain(p.xz, t < 0.12 ? 9 : 7);
    if (h < 0.0007 * t + 1e-6) { found = true; break; }
    prev = t;
    t += h * 0.3 + t * 0.0008;
    if (t > tEnd) {
      if (wet) return tEnd;
      hit = false;
      return t;
    }
  }
  // out of steps while skimming the ground: it is as good as touching
  if (!found) return t;
  float lo = prev;
  float hi = t;
  for (int i = 0; i < 6; i++) {
    float m = 0.5 * (lo + hi);
    vec3 p = ro + rd * m;
    if (p.y + DROP * dot(p.xz, p.xz) - terrain(p.xz, 9) < 0.0) hi = m; else lo = m;
  }
  return 0.5 * (lo + hi);
}

// A coarser march for what the water mirrors. It ignores the water itself.
float traceMirror(vec3 ro, vec3 rd, out bool hit) {
  hit = false;
  float t = 0.004;
  float prev = 0.0;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float y = p.y + DROP * dot(p.xz, p.xz);
    if (y > HMAX || t > TMAX) return t;
    if (y - terrain(p.xz, 6) < 0.0) { hit = true; break; }
    prev = t;
    t += max((y - terrain(p.xz, 6)) * 0.4, 0.004 + t * 0.03);
  }
  if (!hit) return t;
  float lo = prev;
  float hi = t;
  for (int i = 0; i < 5; i++) {
    float m = 0.5 * (lo + hi);
    vec3 p = ro + rd * m;
    if (p.y + DROP * dot(p.xz, p.xz) - terrain(p.xz, 7) < 0.0) hi = m; else lo = m;
  }
  return 0.5 * (lo + hi);
}

float shadow(vec3 ro, vec3 rd) {
  float res = 1.0;
  float t = 0.0015;
  for (int i = 0; i < 56; i++) {
    vec3 p = ro + rd * t;
    float y = p.y + DROP * dot(p.xz, p.xz);
    if (y > HMAX) break;
    float h = y - terrain(p.xz, 6);
    res = min(res, 13.0 * h / t);
    if (res < 0.002) break;
    t += clamp(h * 0.55, 0.0012, 0.028);
  }
  return smoothstep(0.0, 1.0, clamp(res, 0.0, 1.0));
}

// The sky as the atmosphere shader draws it for someone standing on the
// ground, so fog and reflections agree with what is behind the mountains.
vec3 skyColor(vec3 rd) {
  float air = 0.075 / (max(rd.y, 0.0) + 0.075);
  float d = uSunDir.y;
  vec3 c = mix(vec3(1.0, 0.4, 0.15), uAtmColor, smoothstep(-0.1, 0.35, d));
  float hz = air * air;
  c = mix(c, c * 0.45 + vec3(0.3) * (c.r + c.g + c.b), hz);
  float fwd = pow(max(dot(rd, uSunDir), 0.0), 6.0);
  return c * hz * 0.9 * smoothstep(-0.3, 0.3, d) * uSky * (1.0 + 2.0 * fwd);
}

vec3 sunLight() {
  // sunlight reddens on its long path through air when the star is low
  vec3 c = mix(vec3(1.0, 0.96, 0.9), vec3(1.0, 0.8, 0.58), clamp(uAtm, 0.0, 1.0) * 0.85);
  return c * 2.9 * smoothstep(-0.02, 0.1, uSunDir.y);
}

vec3 haze(vec3 col, vec3 rd, float t, float alt) {
  float thin = 0.3 + 0.7 * exp(-max(alt, 0.0) * 16.0);
  float f = 1.0 - exp(-t * 1.15 * uAtm * thin);
  vec3 flat_ = normalize(vec3(rd.x, 0.0, rd.z) + vec3(0.0, 1e-4, 0.0));
  return mix(col, skyColor(flat_) * 0.8, f);
}

// Colour of a point on dry land, lit and shadowed.
vec3 shadeLand(vec3 pos, vec3 rd, float t) {
  vec2 p = pos.xz;
  float eps = max(1.2e-5, uPixel * t * 1.1);
  int oct = clamp(int(log2(1.0 / (eps * FREQ))) + 1, 7, 15);
  float h = terrain(p, oct);
  vec3 n = normalize(vec3(
    terrain(p - vec2(eps, 0.0), oct) - terrain(p + vec2(eps, 0.0), oct),
    2.0 * eps,
    terrain(p - vec2(0.0, eps), oct) - terrain(p + vec2(0.0, eps), oct)));
  // a broader normal decides what grows or settles here; the fine one lights it
  float e2 = eps * 6.0 + 0.0006;
  vec3 nb = normalize(vec3(
    terrain(p - vec2(e2, 0.0), 8) - terrain(p + vec2(e2, 0.0), 8),
    2.0 * e2,
    terrain(p - vec2(0.0, e2), 8) - terrain(p + vec2(0.0, e2), 8)));
  float slope = 1.0 - nb.y;

  vec2 sp = p + vec2(uSeed * 1.7, uSeed * 2.9);
  float tone = vfbm(sp * 26.0, 5) - 0.5;
  float patchy = vfbm(sp * 160.0, 4) - 0.5;
  float grain = vfbm(sp * min(0.22 / eps, 60000.0), 3) - 0.5;
  vec3 albedo;
  vec3 emissive = vec3(0.0);

#if PLANET_TYPE == 0
  float dry = smoothstep(-0.22, 0.3, tone + (h - 0.012) * 22.0);
  vec3 turf = mix(uColA * 1.9, uColB * 1.15, dry) * (0.78 + 0.95 * patchy + 0.7 * grain);
  // woodland in dark clumps on the gentler low ground
  float wood = smoothstep(0.03, 0.14, patchy + tone * 0.6) * (1.0 - smoothstep(0.02, 0.034, h)) * smoothstep(0.45, 0.2, slope);
  turf = mix(turf, uColA * (0.55 + 0.6 * grain), wood * 0.85);
  vec3 rock = uColC * (0.78 + 0.9 * grain + 0.4 * patchy);
  float rocky = max(smoothstep(0.2, 0.4, slope + grain * 0.16), smoothstep(0.03, 0.046, h + tone * 0.01));
  albedo = mix(turf, rock, rocky);
  float snow = smoothstep(0.052, 0.064, h + tone * 0.014 + patchy * 0.005) * smoothstep(0.66, 0.36, slope + grain * 0.1);
  albedo = mix(albedo, vec3(0.74, 0.79, 0.86) * (0.92 + 0.3 * grain), snow);
  // a pale strand where the land meets the water
  albedo = mix(vec3(0.52, 0.46, 0.34) * (0.85 + 0.5 * grain), albedo, smoothstep(LEVEL + 0.00008, LEVEL + 0.00075, h + patchy * 0.0003));
#endif

#if PLANET_TYPE == 2
  vec3 dust = mix(uColA, uColB, smoothstep(-0.25, 0.3, tone + patchy * 0.5)) * (0.84 + 0.55 * grain);
  // exposed rock shows its layers on steep faces
  float strata = 0.5 + 0.5 * sin(h * 1500.0 + tone * 9.0 + patchy * 4.0);
  vec3 rock = uColC * (0.7 + 0.9 * grain) * mix(1.0, 0.55 + 0.9 * strata, uParams.y * 0.8);
  albedo = mix(dust, rock, smoothstep(0.24, 0.5, slope + grain * 0.2));
  albedo = mix(albedo, uColC * 1.1, smoothstep(0.08, 0.3, tone) * 0.35);
#endif

#if PLANET_TYPE == 3
  vec3 basalt = mix(uColA, uColB, smoothstep(-0.25, 0.3, tone + patchy)) * (0.75 + 1.1 * grain);
  albedo = basalt * 1.6;
  // cooling crust still glows through its cracks near the lava
  float seam = abs(vfbm(sp * 95.0, 5) - 0.5);
  float crack = pow(clamp(1.0 - seam * 26.0, 0.0, 1.0), 2.0);
  float nearLava = exp(-max(h - LEVEL, 0.0) / 0.0032);
  float heat = crack * nearLava;
  emissive = mix(uColC, uColD, heat) * heat * 3.2;
  albedo *= 1.0 - 0.6 * heat;
#endif

  // rock is rough at every scale down to the pixel; soil and snow are smoother
  float rough = 0.16;
#if PLANET_TYPE == 0
  rough = mix(0.1, 0.5, rocky) * (1.0 - 0.75 * snow);
#endif
#if PLANET_TYPE == 2
  rough = mix(0.16, 0.5, smoothstep(0.24, 0.5, slope));
#endif
#if PLANET_TYPE == 3
  rough = 0.55;
#endif
  vec2 bump = vec2(0.0);
  float bf = 700.0;
  for (int i = 0; i < 7; i++) {
    if (bf * eps > 0.35) break;
    bump += noised(sp * bf + float(i) * 17.0).yz - 0.0;
    bf *= 2.7;
  }
  n = normalize(n + vec3(-bump.x, 0.0, -bump.y) * rough * 0.5);

  vec3 L = uSunDir;
  vec3 sun = sunLight();
  float ndl = max(dot(n, L), 0.0);
  float sh = ndl > 0.0 ? shadow(pos + vec3(0.0, eps * 2.0 + 2e-5, 0.0), L) : 0.0;
  // light from the whole sky, stronger on ground that faces up and is not boxed in
  float open = clamp(0.35 + 0.65 * nb.y, 0.0, 1.0);
  vec3 skyAmb = (uAtmColor * 0.6 + vec3(0.22)) * uSky * 0.2 * open + vec3(0.011, 0.012, 0.016);
  // sunlit ground across the valley throws a little warm light back into shadow
  vec3 bounce = sun * 0.07 * clamp(0.3 + 0.7 * dot(n, normalize(vec3(-L.x, 0.25, -L.z))), 0.0, 1.0);
  vec3 col = albedo * (sun * ndl * sh + skyAmb + bounce);
#if PLANET_TYPE == 0
  col += sun * sh * pow(max(dot(n, normalize(L - rd)), 0.0), 40.0) * 0.12 * smoothstep(0.052, 0.064, h);
#endif
#if PLANET_TYPE == 3
  // the lava lights the ground beside it from below
  col += albedo * uColC * 0.55 * exp(-max(h - LEVEL, 0.0) / 0.006);
#endif
  col += emissive;
  // roll off the brightest sunlit snow and rock instead of letting it flare
  col = mix(col, 1.35 * (1.0 - exp(-col / 1.35)), 0.85);
  return haze(col, rd, t, h);
}

void main() {
  vec4 v = uProjInv * vec4(vNdc, 1.0, 1.0);
  vec3 rd = normalize(uViewToLocal * normalize(v.xyz / v.w));
  vec3 ro = uCamPos;

  // nothing on this world stands this high above eye level
  if (rd.y > 0.34) { gl_FragColor = vec4(0.0); return; }

  bool hit;
  float t = trace(ro, rd, 230, hit);
  if (!hit) { gl_FragColor = vec4(0.0); return; }

  vec3 pos = ro + rd * t;
  vec3 col;

#if PLANET_TYPE == 0 || PLANET_TYPE == 3
  float bed = terrain(pos.xz, 9);
  if (bed < LEVEL) {
    float depth = clamp((LEVEL - bed) / 0.0022, 0.0, 1.0);
    vec2 wp = pos.xz + vec2(uSeed);
    float calm = 1.0 / (1.0 + t * 30.0);
#if PLANET_TYPE == 0
    // open water: mostly mirror at this angle, with the bed showing near shore
    vec3 r1 = noised(wp * 2600.0);
    vec3 r2 = noised(M2 * wp * 6100.0);
    vec3 wn = normalize(vec3((r1.y + r2.y * 0.6) * 0.035 * calm, 1.0, (r1.z + r2.z * 0.6) * 0.035 * calm));
    vec3 rr = reflect(rd, wn);
    rr.y = abs(rr.y) + 0.004;
    rr = normalize(rr);
    bool rhit;
    float rt = traceMirror(pos, rr, rhit);
    // small waves tip the mirror, so the water shows sky from above the horizon
    vec3 up = normalize(vec3(rr.x, rr.y + 0.14, rr.z));
    vec3 mirror = rhit ? shadeLand(pos + rr * rt, rr, rt) : skyColor(up) + vec3(0.004, 0.006, 0.012);
    float fres = 0.03 + 0.75 * pow(1.0 - max(dot(-rd, wn), 0.0), 5.0);
    vec3 sun = sunLight();
    vec3 body = mix(uColD * 0.6, uColD * vec3(0.12, 0.3, 0.5), depth) * (sun * (0.12 + 0.5 * uSunDir.y) + (uAtmColor * 0.6 + vec3(0.22)) * uSky * 0.2);
    col = mix(body, mirror, fres);
    float lit = shadow(pos + vec3(0.0, 3e-5, 0.0), uSunDir);
    col += sun * lit * pow(max(dot(rr, uSunDir), 0.0), 520.0) * 5.0;
    col = haze(col, rd, t, LEVEL);
#else
    // lava: bright where it flows, dark where a skin has formed
    float flow = vfbm(wp * 150.0 + vfbm(wp * 40.0, 3) * 3.0, 5);
    float skin = smoothstep(0.42, 0.6, flow) * (0.35 + 0.65 * depth);
    float heat = clamp(1.05 - skin * 1.1 + (0.5 - flow) * 0.5, 0.0, 1.0);
    vec3 hot = mix(uColC * 0.5, mix(uColC, uColD, heat), heat) * (0.25 + 3.6 * heat * heat);
    col = mix(vec3(0.02, 0.012, 0.01), hot, smoothstep(0.02, 0.3, heat));
    col = haze(col, rd, t, LEVEL);
#endif
    gl_FragColor = vec4(col, 1.0);
    return;
  }
#endif

  col = shadeLand(pos, rd, t);
  gl_FragColor = vec4(col, 1.0);
}
`;
