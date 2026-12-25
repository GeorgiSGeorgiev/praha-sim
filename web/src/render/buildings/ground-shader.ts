// Ground floors of street fronts (M2b ground-floor round), drawn by the LOD1 facade shader. Every
// value comes from the facade record: ground-floor type (GROUND_FLOORS + 1: 1 plain, 2 shopfront,
// 3 portal, 4 arcade, 5 garage, 6 residential, 7 lobby), height, bay width, entrance bay, era and
// ornament. The LOD0 kit adds piers, door frames and portal arches in the same places
// (worker/kits/walls.ts groundFloor), so nothing jumps when it fades in.
//
// Needs facBox, facHash, facReflect, facSign, srgb2lin and the vTrim varying (facade-shader.ts).
export const GROUND_FRAGMENT = /* glsl */ `
// shop pier half width at each bay boundary (kit: same formula)
float facPier(float bw) { return min(0.32, bw * 0.16); }

vec3 facGround(vec3 wall, float y, float gfH, float bw, float bi, float lx, vec2 fw, float fine,
               int gf, int era, float orn, bool door, float seed, out vec3 glow, out float glassShare) {
  glow = vec3(0.0);
  glassShare = 0.0;
  vec3 col = wall * 0.72 + vec3(0.05, 0.046, 0.04); // the base reads as its own, heavier tone
  if (orn >= 2.0 && (era <= 6 || era == 10)) { // rusticated ground floor
    float g = abs(fract(y / 0.45) - 0.5) * 0.45;
    col *= 1.0 - 0.2 * fine * (1.0 - smoothstep(0.015, 0.015 + fw.y, g));
  }
  vec3 socle = mix(wall * 0.6, vec3(0.42, 0.40, 0.37), 0.5);
  col = mix(col, socle, 1.0 - smoothstep(0.42 - fw.y, 0.42 + fw.y, y)); // stone socle
  float hb = facHash(vec3(seed, bi, 7.0));
  vec2 p = vec2(lx, y);

  if (gf == 2 || gf == 7) { // shopfronts and glazed lobbies: piers, stall riser, frames, doors
    bool lobby = gf == 7;
    float pw = facPier(bw);
    float g0 = lobby ? 0.08 : 0.5;
    float g1 = gfH - (lobby ? 0.3 : 0.62);
    bool dr = door || (!lobby && hb < 0.22); // the entrance, and a shop door in about one bay in five
    float sx = smoothstep(0.25, 0.8, fw.x / bw); // seen along the wall: the mean of the bays, not one bay
    float g0s = mix(dr ? 0.02 : g0, g0, sx);
    float glass = facBox(p, vec2(pw, g0s), vec2(bw - pw, g1), fw);
    glass = mix(glass, (1.0 - 2.0 * pw / bw) * smoothstep(g0s - fw.y, g0s + fw.y, y) * (1.0 - smoothstep(g1 - fw.y, g1 + fw.y, y)), sx);
    float tr = g0 + 0.8 * (g1 - g0);
    float frame = 1.0 - smoothstep(0.035, 0.035 + fw.y, abs(y - tr)); // transom
    if (lobby) frame = max(frame, 1.0 - smoothstep(0.03, 0.03 + fw.x, abs(mod(lx - pw, 1.5) - 0.75)));
    else if (bw > 2.4) frame = max(frame, 1.0 - smoothstep(0.03, 0.03 + fw.x, abs(lx - 0.5 * bw)));
    if (dr) frame = max(frame, 1.0 - smoothstep(0.03, 0.03 + fw.x, abs(abs(lx - 0.5 * bw) - 0.55)));
    vec3 frameC = lobby ? vec3(0.13, 0.14, 0.15) : hb < 0.5 ? vec3(0.09, 0.08, 0.07) : vec3(0.17, 0.21, 0.18);
    vec3 shop = mix(vec3(0.19, 0.165, 0.13), vec3(0.42, 0.35, 0.26), mix(facHash(vec3(seed, bi, 3.0)), 0.5, sx));
    // the lit display: brighter behind the glass at eye level, dark at the back above it
    shop *= mix(1.25, 0.6, smoothstep(0.4 * gfH, 0.8 * gfH, y)) * (0.85 + 0.3 * facHash(vec3(floor(p * vec2(1.6, 1.2)), seed + bi)) * fine);
    vec3 gl = facReflect(shop * mix(0.25, 1.0, vPower), 0.6); // (no light inside in an outage)
    col = mix(col, gl, glass);
    col = mix(col, frameC, glass * frame * fine);
    frame *= 1.0 - sx;
    float open = mix(hb < 0.85 ? 1.0 : 0.15, 0.87, sx); // a few shops are closed at night
    glow = glass * (1.0 - frame) * (uNight * vPower) * open * vec3(1.0, 0.82, 0.55) * 1.15;
    glassShare = 0.72;
    if (!lobby && y > gfH - 0.5 && y < gfH - 0.14) col = srgb2lin(facSign(seed)); // sign band
    // about a third of the shop houses have awnings out over the windows, in the sign's colour
    if (!lobby && facHash(vec3(seed, 5.0, 11.0)) < 0.34) {
      float aw = facBox(p, vec2(pw - 0.1, gfH - 1.35), vec2(bw - pw + 0.1, gfH - 0.5), fw);
      float stripe = mix(0.5, step(0.5, fract(lx / 0.5)), fine) * step(facHash(vec3(seed, 9.0, 2.0)), 0.5);
      vec3 cloth = mix(srgb2lin(facSign(seed)) * 1.25 + 0.02, vec3(0.72, 0.68, 0.6), stripe);
      col = mix(col, cloth * mix(0.78, 1.1, clamp((y - gfH + 1.35) / 0.85, 0.0, 1.0)), aw);
      glow *= 1.0 - 0.75 * aw;
    }
    return col;
  }
  if (gf == 5) { // garage doors: ribbed grey shutters
    float d = facBox(p, vec2(0.35, 0.0), vec2(bw - 0.35, min(2.4, gfH - 0.4)), fw);
    vec3 sh = vec3(0.34, 0.35, 0.36) * (1.0 - 0.14 * fine * step(0.5, fract(y / 0.11)));
    glassShare = 0.15;
    return mix(col, sh, d);
  }
  if (gf == 4) { // arcade: deep shadowed arches
    float ww = bw * 0.78;
    float top = gfH - 0.35;
    float r = ww * 0.5;
    float o = facBox(p, vec2(0.5 * bw - r, 0.0), vec2(0.5 * bw + r, top), fw);
    if (y > top - r) o *= 1.0 - smoothstep(-fw.y, fw.y, length(p - vec2(0.5 * bw, top - r)) - r);
    glassShare = 0.5;
    return mix(col, mix(vec3(0.13, 0.12, 0.105), wall * 0.3, 0.5), o); // the vault's back wall, in shade
  }
  // plain, residential and portal ground floors: high-silled windows and one street door
  if (door) {
    if (gf == 3 && era <= 7) { // carriage portal: tall arched wooden gate
      float ww = min(bw * 0.8, 2.8);
      float top = gfH - 0.35;
      float r = ww * 0.5;
      float o = facBox(p, vec2(0.5 * bw - r, 0.0), vec2(0.5 * bw + r, top), fw);
      if (y > top - r) o *= 1.0 - smoothstep(-fw.y, fw.y, length(p - vec2(0.5 * bw, top - r)) - r);
      float plank = 1.0 - 0.18 * fine * (1.0 - smoothstep(0.02, 0.02 + fw.x, abs(fract(lx / 0.35) - 0.5) * 0.35));
      glassShare = 0.3;
      return mix(col, vec3(0.13, 0.085, 0.06) * plank, o);
    }
    float dh = min(2.8, gfH - 0.45);
    float tw = gfH > 3.6 ? 0.5 : 0.0; // fanlight over the door in tall ground floors
    float d = facBox(p, vec2(0.5 * bw - 0.65, 0.0), vec2(0.5 * bw + 0.65, dh), fw);
    float fan = tw > 0.0 ? facBox(p, vec2(0.5 * bw - 0.6, dh + 0.08), vec2(0.5 * bw + 0.6, dh + 0.08 + tw), fw) : 0.0;
    vec3 wood = era <= 7 ? vec3(0.16, 0.10, 0.065) * (0.8 + 0.4 * hb) : vec3(0.12, 0.12, 0.13);
    float sur = orn >= 2.0 ? facBox(p, vec2(0.5 * bw - 0.85, 0.0), vec2(0.5 * bw + 0.85, dh + 0.25 + tw), fw) : 0.0;
    col = mix(col, vTrim, 0.85 * sur * fine); // stone door surround on ornate fronts
    col = mix(col, wood, d);
    col = mix(col, facReflect(vec3(0.08, 0.09, 0.1), 0.8), fan);
    glow = fan * (uNight * vPower) * vec3(1.0, 0.8, 0.5) * 0.6;
    glassShare = 0.3;
    return col;
  }
  bool flat_ = facHash(vec3(seed, 21.0, 2.0)) < 0.45; // homes and offices: high sills, often barred
  float ww = min(bw * (flat_ ? 0.45 : 0.52), flat_ ? 1.2 : 1.5);
  float sill = flat_ ? max(1.35, gfH * 0.36) : max(0.85, gfH * 0.24);
  float wh = min(gfH - sill - 0.45, flat_ ? 1.7 : 2.3);
  if (wh < 0.5) return col;
  float w = facBox(p, vec2(0.5 * bw - 0.5 * ww, sill), vec2(0.5 * bw + 0.5 * ww, sill + wh), fw);
  vec3 g = facReflect(mix(vec3(0.05, 0.065, 0.08), vec3(0.14, 0.17, 0.2), hb * 0.7), 1.0);
  float edge = min(min(p.x - 0.5 * (bw - ww), 0.5 * (bw + ww) - p.x), min(y - sill, sill + wh - y));
  float bars = 1.0 - smoothstep(0.05, 0.05 + fw.x, min(edge, abs(lx - 0.5 * bw)));
  g = mix(g, facHash(vec3(seed, 3.0, 8.0)) < 0.62 ? vec3(0.66, 0.64, 0.59) : vec3(0.2, 0.13, 0.08), bars * fine);
  // a plain surround, so the windows sit in the wall rather than being cut out of it
  float sur = facBox(p, vec2(0.5 * (bw - ww) - 0.12, sill - 0.14), vec2(0.5 * (bw + ww) + 0.12, sill + wh + 0.12), fw);
  col = mix(col, vTrim, 0.8 * sur * fine * step(1.0, orn));
  if (era <= 7 && flat_) { // iron bars on historic ground-floor windows
    float bar = 1.0 - smoothstep(0.012, 0.012 + fw.x, abs(fract((lx - 0.5 * bw) / 0.16) - 0.5) * 0.16);
    g = mix(g, vec3(0.06), bar * fine * 0.8);
  }
  glow = w * step(hb, 0.3) * (uNight * vPower) * vec3(1.0, 0.76, 0.42) * 0.6;
  glassShare = 0.2;
  return mix(col, g, w);
}
`;
