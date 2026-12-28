// How the sun's shadows are looked up (patches of three's shader text; the maps: shadows.ts): soft edges, two
// cascades, and two maps per cascade that go over into each other as the sun turns.
import * as THREE from 'three';
import { AIR_DECL } from './air';
import { SOFT_SHADOW } from './light-config';

/**
 * Shadows fade out towards the edge of the shadow map (directional lights only), so neither the
 * square of the shadow frustum nor shadows of casters entering it pop in when the camera moves.
 * Patched once into three's shared chunk, so terrain, roads and buildings all get it.
 */
function patchShadowEdges(): void {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes('shadowEdgeFade')) return;
  const cut = chunk.indexOf('getPointShadow');
  const head = cut > 0 ? chunk.slice(0, cut) : chunk;
  const tail = cut > 0 ? chunk.slice(cut) : '';
  const fade =
    'float shadowEdgeFade( vec4 c ) { vec2 e = min( c.xy, 1.0 - c.xy ); return smoothstep( 0.0, 0.15, min( e.x, e.y ) ); }\n';
  const patched = head.replaceAll(
    'return mix( 1.0, shadow, shadowIntensity );',
    'return mix( 1.0, shadow, shadowIntensity * shadowEdgeFade( shadowCoord ) );',
  );
  if (patched === head) return; // three changed the chunk: keep its behaviour rather than break shaders
  THREE.ShaderChunk.shadowmap_pars_fragment = fade + patched + tail;
}
patchShadowEdges();

const NEAR_R = SOFT_SHADOW.near.toFixed(2);
/** Five taps on three's Vogel disk, turned per pixel by one rotation (a, b) instead of five. */
const disk = (n: number): string =>
  Array.from({ length: n }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / n);
    const th = i * 2.399963229728653;
    const [u, v] = [(r * Math.cos(th)).toFixed(4), (r * Math.sin(th)).toFixed(4)];
    return `textureLod( map, vec3( c.xy + a * ${u} + b * ${v}, c.z ), 0.0 )`;
  }).join(' + ');
const FAR_R = SOFT_SHADOW.far.toFixed(2);
/**
 * The sun's own map: five taps as three does it. At a low sun (uAir[1].w) a second look with a wider disk
 * sees only casters farther than SOFT_SHADOW.from metres up the ray (uAir[3].w, in depth units) and
 * softens the edges of their shadows: a kerb stays crisp, the shadow of a roof across the square does not.
 * textureLod, not texture: with gradients inside, D3D would run the branch for every pixel all day (5 ms).
 */
const SUN_SHADOW_GLSL = /* glsl */ `
${AIR_DECL}
float sunShadow( sampler2DShadow map, vec2 size, float bias, vec4 coord, float fade ) {
  vec3 c = coord.xyz / coord.w;
  #ifdef USE_REVERSED_DEPTH_BUFFER
  const float toSun = 1.0;
  #else
  const float toSun = -1.0;
  #endif
  c.z -= toSun * bias;
  if ( c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0 ) return 1.0;
  vec2 t = 1.0 / size;
  float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2 + uAir[6].w;
  vec2 a = vec2( cos( phi ), sin( phi ) ) * t * ${NEAR_R};
  vec2 b = vec2( a.y, -a.x ) * size.yx * t; // the same a quarter turn on
  // (where pictures are laid over each other, render/steady.ts, one of them, elsewhere in each picture, makes the same edge)
  float s = uAir[6].w > 0.0 ? textureLod( map, vec3( c.xy + a * uAir[11].w, c.z ), 0.0 ) : ( ${disk(5)} ) * 0.2;
  float soft = uAir[1].w;
  if ( soft > 0.0 ) {
    vec3 e = vec3( t * ${FAR_R}, c.z + toSun * uAir[3].w );
    // four fixed taps whose filtered footprints touch: smooth, where a noisy disk drew dots on walls
    float far = 0.25 * ( textureLod( map, vec3( c.xy + e.xy, e.z ), 0.0 ) + textureLod( map, vec3( c.xy - e.xy, e.z ), 0.0 ) +
      textureLod( map, vec3( c.x + e.x, c.y - e.y, e.z ), 0.0 ) + textureLod( map, vec3( c.x - e.x, c.y + e.y, e.z ), 0.0 ) );
    s = mix( s, far, soft * smoothstep( 0.0, 0.35, 4.0 * far * ( 1.0 - far ) ) );
  }
  return mix( 1.0, s, fade );
}`;

/**
 * The place of a point in a cascade's second map follows from its place in the first (both are straight-on views of
 * the same area): `directionalShadowMatrix` of lights 2 and 3 then goes from the one to the other (shadows.ts), and
 * the vertices carry no more than with one map each. Off when three's shader text is not as expected.
 */
export const shadowPairs = { on: false };
function pairShadowCoords(): void {
  const C = THREE.ShaderChunk;
  const coord = 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];';
  const place = 'vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;';
  if (![C.shadowmap_pars_vertex, C.shadowmap_pars_fragment].every((c) => c.includes(coord))) return;
  if (!C.shadowmap_vertex.includes(place)) return;
  const two = `#if NUM_DIR_LIGHT_SHADOWS > 3 && defined( SHADOWMAP_TYPE_PCF )
varying vec4 vDirectionalShadowCoord[ 2 ];
#else
${coord}
#endif`;
  C.shadowmap_pars_vertex = C.shadowmap_pars_vertex.replace(coord, two);
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(
    coord,
    `${two}
#if NUM_DIR_LIGHT_SHADOWS > 3 && defined( SHADOWMAP_TYPE_PCF )
uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
#endif`,
  );
  C.shadowmap_vertex = C.shadowmap_vertex.replace(
    place,
    `#if ! ( NUM_DIR_LIGHT_SHADOWS > 3 && defined( SHADOWMAP_TYPE_PCF ) ) || UNROLLED_LOOP_INDEX < 2
${place}
#endif`,
  );
  shadowPairs.on = true;
}

/**
 * Two shadow cascades (render/shadows.ts): the sun's own map near the view target and a wider,
 * coarser one carried by a dark copy of the sun (directional light 1, which adds no light). Lights 2 and 3
 * carry the second map of each: the shadows glide from one to the other as the sun turns. The sun's loop
 * iteration samples them all and blends exactly: inside the near map its shadow, over the near map's
 * edge fade the far one, beyond it the far one (which fades out at its own edge). The dark lights'
 * iterations skip shadow sampling. Single-map setups keep three's line.
 */
function patchShadowCascades(): void {
  pairShadowCoords();
  const second = (i: number): string =>
    shadowPairs.on
      ? `directionalShadowMatrix[ ${i} ] * vDirectionalShadowCoord[ ${i - 2} ]`
      : `vDirectionalShadowCoord[ ${i} ]`;
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (chunk.includes('praha cascades')) return;
  const line =
    'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
  if (!chunk.includes(line) || !THREE.ShaderChunk.shadowmap_pars_fragment.includes('shadowEdgeFade')) return;
  const cascade = `// praha cascades
#if NUM_DIR_LIGHT_SHADOWS > 3 && defined( SHADOWMAP_TYPE_PCF )
#if UNROLLED_LOOP_INDEX == 0
// (nothing to look up after sunset or on walls turned away from the sun: no sunlight reaches them anyway)
if ( directLight.color.g <= 0.0 || dot( geometryNormal, directLight.direction ) <= 0.0 ) {
#ifdef PRAHA_AIR
  airSunLit = 0.0;
#endif
} else if ( directLight.visible && receiveShadow ) {
  // (shadowIntensity: how much of the picture each of a cascade's two maps is, one going over into the other)
  float a0 = directionalLightShadows[ 0 ].shadowIntensity, a1 = directionalLightShadows[ 2 ].shadowIntensity;
  float w0 = a0 > 0.0 ? shadowEdgeFade( vDirectionalShadowCoord[ 0 ] ) : 0.0;
  vec4 near2 = ${second(2)};
  float w1 = a1 > 0.0 ? shadowEdgeFade( near2 ) : 0.0;
  float sunLit = 1.0;
  if ( w0 > 0.0 ) sunLit -= a0 * ( 1.0 - sunShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowBias, vDirectionalShadowCoord[ 0 ], w0 ) );
  if ( w1 > 0.0 ) sunLit -= a1 * ( 1.0 - sunShadow( directionalShadowMap[ 2 ], directionalLightShadows[ 2 ].shadowMapSize, directionalLightShadows[ 2 ].shadowBias, near2, w1 ) );
  float beyond = 1.0 - a0 * w0 - a1 * w1;
  if ( beyond > 0.001 ) {
    float b0 = directionalLightShadows[ 1 ].shadowIntensity, b1 = directionalLightShadows[ 3 ].shadowIntensity;
    if ( b0 > 0.0 ) sunLit -= beyond * ( 1.0 - farShadow( directionalShadowMap[ 1 ], b0, directionalLightShadows[ 1 ].shadowBias, vDirectionalShadowCoord[ 1 ] ) );
    if ( b1 > 0.0 ) sunLit -= beyond * ( 1.0 - farShadow( directionalShadowMap[ 3 ], b1, directionalLightShadows[ 3 ].shadowBias, ${second(3)} ) );
  }
  directLight.color *= sunLit;
#ifdef PRAHA_AIR
  airSunLit = sunLit;
#endif
}
#endif
#else
${line}
#endif`;
  // the dark lights add nothing: their share of the light is not worked out either (2 ms a frame on a UHD 630)
  const at = chunk.indexOf(line);
  const direct = /RE_Direct\([^;]*\);/.exec(chunk.slice(at));
  let rest = chunk.slice(at + line.length);
  if (direct)
    rest = rest.replace(
      direct[0],
      `#if ! ( NUM_DIR_LIGHT_SHADOWS > 3 && defined( USE_SHADOWMAP ) ) || UNROLLED_LOOP_INDEX == 0 || UNROLLED_LOOP_INDEX > 3
${direct[0]}
#endif`,
    );
  THREE.ShaderChunk.lights_fragment_begin = chunk.slice(0, at) + cascade + rest;
  // the far cascade: one hardware-filtered tap (2 × 2 PCF) instead of five, it is seen from afar
  THREE.ShaderChunk.shadowmap_pars_fragment += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 3 && defined( SHADOWMAP_TYPE_PCF )
${SUN_SHADOW_GLSL}
float farShadow( sampler2DShadow shadowMap, float shadowIntensity, float shadowBias, vec4 shadowCoord ) {
  shadowCoord.xyz /= shadowCoord.w;
  #ifdef USE_REVERSED_DEPTH_BUFFER
  shadowCoord.z -= shadowBias;
  #else
  shadowCoord.z += shadowBias;
  #endif
  if ( shadowCoord.x < 0.0 || shadowCoord.x > 1.0 || shadowCoord.y < 0.0 || shadowCoord.y > 1.0 || shadowCoord.z > 1.0 ) return 1.0;
  return mix( 1.0, textureLod( shadowMap, shadowCoord.xyz, 0.0 ), shadowIntensity * shadowEdgeFade( shadowCoord ) );
}
#endif
`;
}
patchShadowCascades();
