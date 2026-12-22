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
  vec3 col = wall * 0.55 + vec3(0.06, 0.055, 0.05); // the base reads as its own, heavier tone
  if (orn >= 4.0 && (era == 5 || era == 6 || era == 10)) { // rusticated ground floor
    float g = abs(fract(y / 0.45) - 0.5) * 0.45;
    col *= 1.0 - 0.14 * fine * (1.0 - smoothstep(0.015, 0.015 + fw.y, g));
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
    float glass = facBox(p, vec2(pw, dr ? 0.02 : g0), vec2(bw - pw, g1), fw);
    float tr = g0 + 0.8 * (g1 - g0);
    float frame = 1.0 - smoothstep(0.035, 0.035 + fw.y, abs(y - tr)); // transom
    if (lobby) frame = max(frame, 1.0 - smoothstep(0.03, 0.03 + fw.x, abs(mod(lx - pw, 1.5) - 0.75)));
    else if (bw > 2.4) frame = max(frame, 1.0 - smoothstep(0.03, 0.03 + fw.x, abs(lx - 0.5 * bw)));
    if (dr) frame = max(frame, 1.0 - smoothstep(0.03, 0.03 + fw.x, abs(abs(lx - 0.5 * bw) - 0.55)));
    vec3 frameC = lobby ? vec3(0.13, 0.14, 0.15) : hb < 0.5 ? vec3(0.09, 0.08, 0.07) : vec3(0.17, 0.21, 0.18);
    vec3 shop = mix(vec3(0.12, 0.11, 0.09), vec3(0.21, 0.18, 0.14), facHash(vec3(seed, bi, 3.0)));
    vec3 gl = facReflect(shop * mix(0.25, 1.0, vPower), 0.6); // (no light inside in an outage)
    col = mix(col, gl, glass);
    col = mix(col, frameC, glass * frame * fine);
    float open = hb < 0.85 ? 1.0 : 0.15; // a few shops are closed at night
    glow = glass * (1.0 - frame) * (uNight * vPower) * open * vec3(1.0, 0.82, 0.55) * 1.15;
    glassShare = 0.72;
    if (!lobby && y > gfH - 0.5 && y < gfH - 0.14) col = srgb2lin(facSign(seed)); // sign band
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
    return mix(col, vec3(0.07, 0.065, 0.06), o);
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
  float ww = min(bw * 0.45, 1.2);
  float sill = max(1.35, gfH * 0.36);
  float wh = min(gfH - sill - 0.45, 1.7);
  if (wh < 0.5) return col;
  float w = facBox(p, vec2(0.5 * bw - 0.5 * ww, sill), vec2(0.5 * bw + 0.5 * ww, sill + wh), fw);
  vec3 g = facReflect(mix(vec3(0.05, 0.065, 0.08), vec3(0.14, 0.17, 0.2), hb * 0.7), 1.0);
  if (era <= 7) { // iron bars on historic ground-floor windows
    float bar = 1.0 - smoothstep(0.012, 0.012 + fw.x, abs(fract((lx - 0.5 * bw) / 0.16) - 0.5) * 0.16);
    g = mix(g, vec3(0.06), bar * fine * 0.8);
  }
  glow = w * step(hb, 0.3) * (uNight * vPower) * vec3(1.0, 0.76, 0.42) * 0.6;
  glassShare = 0.2;
  return mix(col, g, w);
}
`;
