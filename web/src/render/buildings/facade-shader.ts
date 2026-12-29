import { GROUND_FRAGMENT } from './ground-shader';
import { ROOF_FRAGMENT, ROOF_VERTEX_DECL } from './roof-shader';
// No `flat` varyings: on Windows (ANGLE → D3D11) they force every indexed draw to be rewritten,
// which cost 2× frame time on the UHD 630. All vertices of a wall share the same values anyway.
// LOD1 facade shader (M2b part 2): windows, ground floors and relief drawn on the massing walls
// from each building's facade record (tile section 2) and its wall's edge record (section 3).
// Every number comes from the record: floors, storey heights, bay width, ground-floor type, ornament,
// window shape, colours. The shader only turns them into pixels. Far away the detail fades into
// the average wall/glass colour, so the window grid never shimmers.
//
// Record texels (RGBA8, TEXELS_PER_BUILDING per building): 0 = hashed wall rgb + flags, 1 = roof rgb +
// lens value, 2..9 = the 32-byte facade record (docs/schemas.md).

/** Window shape ids (pipeline era/codes.py WINDOW_SHAPES order + 1). */
export const WINDOW = {
  rect: 1,
  segmental: 2,
  arched: 3,
  lancet: 4,
  square: 5,
  ribbon: 6,
  panel: 7,
  curtain: 8,
  multipane: 9,
  tower: 10,
  none: 11,
  gates: 12,
  door: 13,
};

export const FACADE_VERTEX_DECL = /* glsl */ `
attribute vec4 aEdge;
attribute float aEdgeLen;
varying vec4 vFac0; // floors, ground-floor height, storey height, plinth (m)
varying vec4 vFac1; // era, ornament, window shape, typology
varying vec4 vFac2; // bay width (m), ground-floor type, flags, seed
varying vec3 vTrim;
varying vec4 vEdge; // role | corner << 3, bays, ground-floor type, entrance bay + 1
varying float vEdgeLen;
varying float vKind;
varying vec2 vUV;
uniform vec4 uOutage[MAX_OUTAGES]; // power outages: x, z, radius, how dark
varying float vPower; // 1 the power is on, 0 out
varying vec3 vGlass; // colour of the sky the windows mirror (render/air.ts)
varying float vFresnel; // 1 - |cos| of the view angle: glass reflects the sky at grazing angles
${ROOF_VERTEX_DECL}
`;

/** Runs after `bi`, `kind` and the base colour are known; may replace `base` with record colours. */
export const FACADE_VERTEX_MAIN = (tpb: number) => /* glsl */ `
// 4 fetches for every vertex (era, colours, plinth, window shape); 4 more only for windowed walls
vec4 r2 = texelFetch(uRecords, recordTexel(${tpb} * bi + 2), 0) * 255.0;
vec4 r6 = texelFetch(uRecords, recordTexel(${tpb} * bi + 6), 0) * 255.0;
vec4 r7 = texelFetch(uRecords, recordTexel(${tpb} * bi + 7), 0) * 255.0;
vec4 r8 = texelFetch(uRecords, recordTexel(${tpb} * bi + 8), 0) * 255.0;
vFac0 = vec4(1.0, 3.0, 3.0, r8.y * 0.1);
vFac1 = vec4(r2.x, 0.0, mod(r8.z, 16.0), r2.z);
vFac2 = vec4(3.0, 0.0, 0.0, 0.0);
vTrim = vec3(0.0);
if (kind == 0 && aEdge.y > 0.5 && uLens < 0.5) {
  vec4 r3 = texelFetch(uRecords, recordTexel(${tpb} * bi + 3), 0) * 255.0;
  vec4 r4 = texelFetch(uRecords, recordTexel(${tpb} * bi + 4), 0) * 255.0;
  vec4 r5 = texelFetch(uRecords, recordTexel(${tpb} * bi + 5), 0) * 255.0;
  vec4 r9 = texelFetch(uRecords, recordTexel(${tpb} * bi + 9), 0) * 255.0;
  vFac0.xyz = vec3(r3.w, r4.x * 0.1, r4.y * 0.1);
  vFac1.y = r5.y;
  vFac2 = vec4(r4.z * 0.1, r4.w, r3.y, r9.x + r9.y * 256.0);
  vTrim = srgb2lin(vec3(r6.w, r7.x, r7.y) / 255.0);
}
vEdge = aEdge;
vEdgeLen = aEdgeLen;
vKind = float(kind);
vUV = aFacade;
vec3 facWp = (modelMatrix * vec4(transformed, 1.0)).xyz;
vRoofP = facWp;
vGlass = airGlassTint(facWp, normalize(objectNormal));
vFresnel = 1.0 - abs(dot(normalize(objectNormal), normalize(cameraPosition - facWp)));
vPower = 1.0;
for (int i = 0; i < MAX_OUTAGES; i++)
  vPower *= 1.0 - uOutage[i].w * (1.0 - smoothstep(uOutage[i].z - 12.0, uOutage[i].z + 12.0, distance(facWp.xz, uOutage[i].xy)));
bool hasFacade = r2.x > 0.5 && (r6.x + r6.y + r6.z) > 0.5;
if (hasFacade) base = (kind == 1 || kind == 3) ? vec3(r7.z, r7.w, r8.x) / 255.0 : r6.xyz / 255.0;
`;

/** LOD0 kit surface kinds (worker/kits): colours come from the same record as the walls. */
export const KIT_KIND = { trim: 4, wall: 5, metal: 6, roof: 7, glass: 8, copper: 9, sign: 10 } as const;

/** Shop sign colour (sRGB) from the building seed: shared by the shader's sign band and the kit fascia. */
export const SIGN_COLOR = /* glsl */ `
vec3 facSign(float seed) {
  float k = fract(sin(seed * 0.0137 + 3.1) * 43758.5453);
  if (k < 0.2) return vec3(0.16, 0.30, 0.22); // dark green
  if (k < 0.38) return vec3(0.42, 0.13, 0.14); // burgundy
  if (k < 0.54) return vec3(0.14, 0.18, 0.32); // navy
  if (k < 0.72) return vec3(0.16, 0.16, 0.17); // charcoal
  if (k < 0.86) return vec3(0.86, 0.80, 0.64); // cream
  return vec3(0.70, 0.52, 0.22); // ochre
}
`;

/** Runs after FACADE_VERTEX_MAIN: kit pieces take the trim, wall or roof colour of their building. */
export const KIT_VERTEX_MAIN = /* glsl */ `
if (kind >= 4) {
  vec3 kTrim = vec3(r6.w, r7.x, r7.y) / 255.0;
  vec3 kRoof = vec3(r7.z, r7.w, r8.x) / 255.0;
  if (!hasFacade) { kTrim = wallRec.rgb * 1.1; kRoof = roofRec.rgb; }
  if (kind == 4) base = kTrim;
  else if (kind == 6) base = vec3(0.36, 0.37, 0.38); // sRGB: stays grey, not black, after srgb2lin
  else if (kind == 7) base = kRoof;
  else if (kind == 8) base = vec3(0.30, 0.34, 0.38); // dormer glass: sky-grey, not a black hole
  else if (kind == 9) base = vec3(0.36, 0.55, 0.47);
  else if (kind == 10) {
    vec4 rs = texelFetch(uRecords, recordTexel(10 * bi + 9), 0) * 255.0;
    base = facSign(rs.x + rs.y * 256.0);
  }
}
`;

export const FACADE_FRAGMENT_DECL = /* glsl */ `
uniform float uNight;
uniform float uLens;
uniform float uDetail;
uniform float uFacade;
varying vec4 vFac0;
varying vec4 vFac1;
varying vec4 vFac2;
varying vec3 vTrim;
varying vec4 vEdge;
varying float vEdgeLen;
varying float vKind;
varying vec2 vUV;
varying float vPower;
varying float vFresnel;

// The numbers above are the same at every corner of a wall, but not at every pixel: interpolation returns
// them with a rounding error that changes with the camera. The hash of a house seed (up to 65535) turned
// that error into another random number, so windows were lit, curtained and tinted anew in each frame.
// So every pixel first takes back the exact number: integers, tenths of a metre.
// (\`flat\` varyings would do it too, at twice the frame time on Windows, see above.)
vec4 fFac0;
vec4 fFac1;
vec4 fFac2;
vec4 fEdge;
float fEdgeLen;
float fKind;
void facSnap() {
  fFac0 = vec4(floor(vFac0.x + 0.5), floor(vFac0.yzw * 10.0 + 0.5) * 0.1);
  fFac1 = floor(vFac1 + 0.5);
  fFac2 = vec4(floor(vFac2.x * 10.0 + 0.5) * 0.1, floor(vFac2.yzw + 0.5));
  fEdge = floor(vEdge + 0.5);
  fEdgeLen = floor(vEdgeLen * 128.0 + 0.5) / 128.0;
  fKind = floor(vKind + 0.5);
}

// window glass: dark interior plus a sky reflection that grows towards grazing view angles
vec3 facReflect(vec3 glass, float strength) {
  vec3 sky = vGlass * 0.47 * (1.0 - 0.85 * uNight);
  float f = vFresnel * vFresnel * vFresnel;
  return mix(glass, sky, clamp((0.1 + 0.6 * f) * strength, 0.0, 0.85));
}

float facGlass(int shape) {
  if (shape == 8) return 0.75;
  if (shape == 6) return 0.38;
  if (shape == 9) return 0.42;
  if (shape == 5) return 0.18;
  return 0.26;
}

float facHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }

// anti-aliased rectangle coverage of p in [lo, hi]
float facBox(vec2 p, vec2 lo, vec2 hi, vec2 fw) {
  vec2 a = smoothstep(lo - fw, lo + fw, p) * (1.0 - smoothstep(hi - fw, hi + fw, p));
  return a.x * a.y;
}

// far-away tone of a street ground floor of type gf (the near path in facGround fades to it)
vec3 facGroundAvg(vec3 wall, int gf) {
  vec3 base = wall * 0.72 + vec3(0.05, 0.046, 0.04);
  if (gf == 2 || gf == 7) return mix(base, vec3(0.24, 0.21, 0.17), 0.6);
  if (gf == 5) return mix(base, vec3(0.34, 0.35, 0.36), 0.5);
  if (gf == 4) return mix(base, vec3(0.07, 0.065, 0.06), 0.45);
  return mix(base, vec3(0.08, 0.08, 0.08), 0.12);
}
${GROUND_FRAGMENT}
${ROOF_FRAGMENT}
// towers (bell, gate, lookout) and slender volumes above the eave: small arched openings in a
// column every ~6 m, one row every 7.5 m, none in the lowest 4 m; never a storey grid
vec3 facTower(vec3 wall, float y, vec2 fw, float pix, float pixMax, out vec3 glow) {
  vec3 dark = facReflect(vec3(0.07, 0.08, 0.09), 0.6);
  vec3 avg = mix(wall, dark, 0.05);
  glow = vec3(1.0, 0.76, 0.42) * (0.02 * (uNight * vPower));
  float detail = (1.0 - smoothstep(0.35, 1.1, pix)) * (1.0 - smoothstep(1.6, 2.5, pixMax));
  if (detail <= 0.0) return avg;
  float cols = max(1.0, floor(fEdgeLen / 6.0 + 0.5));
  float cw = fEdgeLen / cols;
  vec2 p = vec2(mod(vUV.x, cw) - 0.5 * cw, mod(y, 7.5));
  float win = y < 4.0 ? 0.0 : facBox(p, vec2(-0.45, 2.4), vec2(0.45, 4.3), fw);
  if (p.y > 3.85) win *= 1.0 - smoothstep(-fw.y, fw.y, length(p - vec2(0.0, 3.85)) - 0.45);
  return mix(avg, mix(wall * (0.92 + 0.08 * facHash(vec3(floor(vUV * 0.4), fFac2.w))), dark, win), detail);
}

// what is no house (pipeline facade/plain.py). Halls: wide sheets, a gate in some bays, a strip of windows
// high up; garages, sheds and transformer houses: a door on the street side or on one or two others
vec3 facPlain(vec3 wall, float y, vec2 fw, float pix, float pixMax, bool hall, int role, float bays, inout vec3 glow) {
  float bw = fEdgeLen / bays;
  float bi = floor(vUV.x / bw);
  float lx = vUV.x - bi * bw - 0.5 * bw;
  float detail = (1.0 - smoothstep(0.5, 1.6, pix)) * (1.0 - smoothstep(1.6, 3.0, pixMax));
  float fine = 1.0 - smoothstep(0.05, 0.2, pixMax);
  float seed = facHash(vec3(fFac2.w, floor(fEdgeLen * 4.0), 5.0));
  vec3 col = wall * (0.93 + 0.05 * facHash(vec3(floor(vUV * 0.5), fFac2.w)));
  vec3 leaf = mix(vec3(0.30, 0.32, 0.34), facHash(vec3(fFac2.w, 2.0, 9.0)) < 0.5 ? vec3(0.13, 0.2, 0.16) : vec3(0.2, 0.13, 0.09), hall ? 0.0 : 0.7);
  leaf *= 1.0 - 0.16 * fine * step(0.5, fract(hall ? y / 0.4 : vUV.x / 0.14));
  if (hall) {
    float h = max(fFac0.y, 3.0);
    col *= 1.0 - 0.1 * fine * (1.0 - smoothstep(0.02, 0.02 + fw.x, abs(fract(vUV.x) - 0.5)));
    float gate = facHash(vec3(seed, bi, 3.0)) < 0.24 ? 1.0 : 0.0;
    float d = gate * facBox(vec2(lx, y), vec2(-min(1.9, 0.42 * bw), 0.0), vec2(min(1.9, 0.42 * bw), min(4.2, 0.68 * h)), fw);
    float s0 = 0.74 * h;
    float strip = h > 5.0 ? facBox(vec2(lx, y), vec2(-0.45 * bw, s0), vec2(0.45 * bw, s0 + min(1.1, 0.14 * h)), fw) : 0.0;
    glow = strip * step(facHash(vec3(seed, bi, 8.0)), 0.25) * (uNight * vPower) * vec3(0.9, 0.92, 0.85) * 0.35 * detail;
    col = mix(col, facReflect(vec3(0.10, 0.12, 0.13), 0.7), strip * detail * 0.9);
    return mix(col, leaf, d * detail);
  }
  if (bi > 0.5 || (role != 1 && seed > 0.45)) return col;
  float hw = bw > 2.5 ? 1.12 : 0.45;
  return mix(col, leaf, detail * facBox(vec2(lx, y), vec2(-hw, 0.0), vec2(hw, min(2.15, 0.85 * max(fFac0.y, 2.2))), fw));
}

vec3 facadeShade(vec3 wall, out vec3 glow) {
  facSnap();
  glow = vec3(0.0);
  int kind = int(fKind + 0.5);
  if (kind >= 4) { // LOD0 kit pieces: flat colour; dormer glass lights up at night
    if (kind == 8 && uLens < 0.5) glow = vec3(1.0, 0.76, 0.42) * (0.5 * (uNight * vPower) * step(0.6, facHash(floor(vUV.xyx * 0.7))));
    return wall;
  }
  if (uFacade < 0.5 || uLens > 0.5) return wall;
  if (kind == 1 || kind == 3) return roofShade(wall, vUp);
  if (fFac1.x < 0.5) return wall;
  vec2 fw = max(fwidth(vUV), vec2(1e-4));
  // vertical metres per pixel decide how much detail shows; at grazing angles only the horizontal
  // footprint grows, so windows blur sideways into floor bands instead of vanishing
  float pix = fw.y;
  float pixMax = max(fw.x, fw.y);
  float y = vUV.y - fFac0.w;
  if (y < 0.0) return wall * 0.72; // plinth below the ground floor level
  int role = int(fEdge.x + 0.5) - (int(fEdge.x + 0.5) / 8) * 8;
  float bays = fEdge.y;
  if (kind == 2 || role == 4 || role == 0 || bays < 0.5) {
    // gables, party and fire walls: blank plaster with faint weathering
    return wall * (0.9 + 0.05 * facHash(vec3(floor(vUV * 0.5), fFac2.w)));
  }
  int shape = int(fFac1.z + 0.5);
  int gf = int(fEdge.z + 0.5);
  bool streetGround = role == 1 && y < fFac0.y && !(fFac0.x < 1.5 && fFac0.y > 6.0) && shape < 10;
  vec3 groundAvg = facGroundAvg(wall, gf);
  if (shape == 11) return wall * (0.9 + 0.05 * facHash(vec3(floor(vUV * 0.5), fFac2.w))); // masts, tanks
  if (shape >= 12) return facPlain(wall, y, fw, pix, pixMax, shape == 12, role, bays, glow);
  if (role == 7 || shape == 10) return facTower(wall, y, fw, pix, pixMax, glow);
  if (pix > 1.1 || pixMax > 2.5) { // far, or so oblique that floor bands would be sub-pixel anyway
    // far away: average wall and glass colour only (the detailed path fades to the same value)
    float g = facGlass(shape);
    glow = vec3(1.0, 0.76, 0.42) * (0.25 * g * (uNight * vPower));
    if (streetGround) return groundAvg;
    airFlare(0.45 * g, 0.3);
    return mix(wall, facReflect(shape == 8 ? vec3(0.2, 0.25, 0.3) : vec3(0.08, 0.10, 0.12), shape == 8 ? 1.4 : 1.0), g * 0.85);
  }
  float floors = max(fFac0.x, 1.0);
  float gfH = max(fFac0.y, 2.2);
  float stH = max(fFac0.z, 2.2);
  float top = gfH + (floors - 1.0) * stH;
  // attic or roof wall above the last storey; upper facades (role 6: stepped volumes and facades
  // modelled as roof faces) keep the storey grid, their volumes rise above the recorded eave
  if (y > top + 0.05 && role != 6) return wall;
  int era = int(fFac1.x + 0.5);
  float orn = role == 2 ? 0.0 : fFac1.y; // courtyard sides stay plain
  // windows stay legible to ~1 m per pixel; at grazing angles they fade before the far path takes
  // over at pixMax 2.5, so the switch never shows
  float detail = (1.0 - smoothstep(0.35, 1.1, pix)) * (1.0 - smoothstep(1.6, 2.5, pixMax));
  float fine = 1.0 - smoothstep(0.08, 0.28, pixMax); // surrounds, joints, rustication fade first

  // a single tall storey (churches, halls) is one window row, not a ground floor
  bool hall = floors < 1.5 && gfH > 6.0;
  bool ground = y < gfH && !hall;
  float fi = (ground || hall) ? 0.0 : 1.0 + floor((y - gfH) / stH);
  float fy = (ground || hall) ? y : mod(y - gfH, stH);
  float fh = (ground || hall) ? gfH : stH;
  float bw = fEdgeLen / bays;
  float bx = vUV.x / bw;
  float bi = floor(bx);
  float lx = (bx - bi) * bw;
  if (streetGround) {
    bool door = fEdge.w > 0.5 && abs(bi - (fEdge.w - 1.0)) < 0.5;
    float gs;
    vec3 gGlow;
    vec3 gcol = facGround(wall, y, gfH, bw, bi, lx, fw, fine, gf, era, orn, door, fFac2.w, gGlow, gs);
    glow = gGlow * detail;
    return mix(groundAvg, gcol, detail);
  }

  float ww;
  float wh;
  float sill;
  if (shape == 6) { ww = bw * 0.94; wh = fh * 0.42; sill = fh * 0.32; }
  else if (shape == 8) { ww = bw - 0.10; wh = fh - 0.30; sill = 0.15; }
  else if (shape == 7) { ww = bw * 0.50; wh = fh * 0.48; sill = fh * 0.32; }
  else if (shape == 9) { ww = bw * 0.72; wh = fh * 0.62; sill = fh * 0.22; }
  else if (shape == 4) { ww = bw * 0.42; wh = fh * 0.70; sill = fh * 0.18; }
  else if (shape == 5) { ww = bw * 0.45; wh = ww; sill = fh * 0.40; }
  else { ww = min(bw * 0.5, 1.35); wh = fh * 0.56; sill = fh * 0.30; }
  if (ground) { sill = max(sill, 0.9); wh = min(wh, gfH - sill - 0.5); } // courtyard ground floors

  vec2 p = vec2(lx - bw * 0.5, fy);
  vec2 lo = vec2(-ww * 0.5, sill);
  vec2 hi = vec2(ww * 0.5, sill + wh);
  // horizontal coverage blends to the bay's glass share once a pixel spans a good part of a bay
  float sx = smoothstep(0.25, 0.8, fw.x / bw);
  float wx = smoothstep(lo.x - fw.x, lo.x + fw.x, p.x) * (1.0 - smoothstep(hi.x - fw.x, hi.x + fw.x, p.x));
  float wy = smoothstep(lo.y - fw.y, lo.y + fw.y, p.y) * (1.0 - smoothstep(hi.y - fw.y, hi.y + fw.y, p.y));
  float win = mix(wx, ww / bw, sx) * wy;
  if (shape == 3 || shape == 4 || shape == 2) {
    float r = shape == 2 ? ww : ww * 0.5;
    vec2 c = vec2(0.0, sill + wh - r * (shape == 2 ? 0.25 : 1.0));
    if (p.y > c.y) win *= 1.0 - (1.0 - sx) * smoothstep(-fw.y, fw.y, length(p - c) - r);
  }

  vec3 col = wall;
  if (era == 7 && !ground) {
    // cubist prisms seen from afar: a faceted triangle above and below each window, one face lit and
    // one in shade (the LOD0 kit adds the real geometry near the camera)
    float hw = ww * 0.5 + 0.3;
    float ty = p.y - hi.y - 0.05;
    float by = lo.y - 0.05 - p.y;
    float tri = 0.0;
    if (ty > 0.0 && ty < 0.6) tri = step(abs(p.x), hw * (1.0 - ty / 0.6));
    if (by > 0.0 && by < 0.45) tri = max(tri, step(abs(p.x), hw * (1.0 - by / 0.45)));
    col *= mix(1.0, p.x < 0.0 ? 1.18 : 0.76, tri * detail * (1.0 - sx));
  }
  if (uDetail > 0.5 && fine > 0.01) {
    if (era == 11 || era == 12) { // panel joints
      float j = min(min(lx, bw - lx), min(fy, fh - fy));
      col *= 1.0 - 0.28 * fine * (1.0 - smoothstep(0.02, 0.02 + 1.5 * pix, j));
    }
    if (orn >= 2.0 && !ground && abs(y - gfH - 0.12) < 0.12) col = mix(col, vTrim, 0.8 * fine); // string course
    float sur = orn >= 2.0 ? 0.08 + 0.025 * orn : 0.0;
    if (sur > 0.0) {
      vec2 hi2 = hi + vec2(sur, sur * (orn >= 5.0 ? 2.4 : 1.0));
      float frame = clamp(facBox(p, lo - vec2(sur, sur * 0.6), hi2, fw) - win, 0.0, 1.0);
      col = mix(col, vTrim, frame * fine);
      // ornate fronts: a pediment over the windows of the first upper floor (and the second on the
      // richest), triangular or segmental by house, with its shadow below
      if (orn >= 4.0 && (era == 5 || era == 6) && fi > 0.5 && fi < (orn >= 5.0 ? 2.5 : 1.5)) {
        float hw = ww * 0.5 + 0.22;
        float ty = p.y - hi2.y;
        float rise = facHash(vec3(fFac2.w, 4.0, 4.0)) < 0.5 ? 1.0 - abs(p.x) / hw : sqrt(max(1.0 - p.x * p.x / (hw * hw), 0.0));
        float ped = smoothstep(-fw.y, fw.y, ty) * (1.0 - smoothstep(-fw.y, fw.y, ty - 0.12 - 0.32 * rise)) * step(abs(p.x), hw);
        col = mix(col, vTrim * 1.06, ped * fine);
        col *= 1.0 - 0.3 * fine * step(abs(p.x), hw) * step(-0.07, ty) * step(ty, 0.0);
      }
    }
  }
  // cornice: a band of trim colour under the eave with a strong shadow below it (bolder on ornate eras)
  float cw = orn >= 3.0 ? 0.9 : 0.6;
  if (y > top - cw) col = mix(col, vTrim, orn > 0.5 ? 0.9 : 0.45);
  else if (y > top - cw - 0.25) col *= 0.62;

  // (seen along the wall a pixel holds most of a bay: the mean of many windows, not one window's number)
  float h = mix(facHash(vec3(fFac2.w, bi, fi)), 0.5, sx);
  float hLit = facHash(vec3(fFac2.w, bi, fi));
  vec3 glass = mix(vec3(0.055, 0.062, 0.068), vec3(0.17, 0.18, 0.19), h * 0.8);
  if (shape == 8) glass = mix(vec3(0.16, 0.21, 0.26), vec3(0.24, 0.29, 0.33), h); // curtain walls: tinted, not black
  glass = facReflect(glass, shape == 8 ? 1.4 : 1.0);
  if (shape != 8 && uDetail > 0.5 && fine > 0.01) {
    // the window itself: painted frame, mullion and transom, and curtains in part of the windows
    float close = 1.0 - smoothstep(0.03, 0.1, pixMax);
    float half_ = 0.045 + 0.4 * pixMax;
    vec2 q = p - lo;
    float edge = min(min(q.x, hi.x - p.x), min(q.y, hi.y - p.y));
    float bars = 1.0 - smoothstep(half_, half_ + fw.x, edge);
    float pane = shape == 6 || shape == 7 || shape == 9 ? 1.1 : ww * 0.5;
    bars = max(bars, 1.0 - smoothstep(half_ * 0.7, half_ * 0.7 + fw.x, abs(mod(q.x + 0.5 * pane, pane) - 0.5 * pane)));
    if (era <= 10 && shape != 6) bars = max(bars, 1.0 - smoothstep(half_ * 0.7, half_ * 0.7 + fw.y, abs(q.y - wh * 0.68)));
    vec3 paint = facHash(vec3(fFac2.w, 3.0, 8.0)) < 0.62 ? vec3(0.66, 0.64, 0.59) : vec3(0.20, 0.13, 0.08);
    if (h > 0.55) glass = mix(glass, vec3(0.42, 0.40, 0.36), 0.5 * fine * step(ww * (0.55 - 0.35 * h), abs(p.x))); // curtains
    glass = mix(glass, paint, bars * mix(0.45 * fine, 1.0, close));
  }
  col = mix(col, glass, win);

  // in an outage a candle or a torch behind a window here and there
  // at dusk the windows light up one by one
  float share = mix(0.012, 0.36, vPower) * uNight;
  float lit = mix(smoothstep(hLit - 0.004, hLit + 0.004, share), share, sx) * min(1.0, 3.0 * uNight) * mix(0.1, 1.0, vPower);
  glow = win * lit * vec3(1.0, 0.76, 0.42) * 0.7;
  float gr = facGlass(shape);
  vec3 avg = mix(wall, facReflect(shape == 8 ? vec3(0.2, 0.25, 0.3) : vec3(0.08, 0.10, 0.12), shape == 8 ? 1.4 : 1.0), gr * 0.85);
  glow = mix(vec3(1.0, 0.76, 0.42) * (0.25 * gr * (uNight * vPower)), glow, detail);
  airFlare(mix(0.45 * gr, win, detail), h);
  return mix(avg, col, detail);
}
`;
