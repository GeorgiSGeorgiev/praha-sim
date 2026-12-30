// Which corner of a triangle gives its `flat` values. WebGL says the last, Direct3D the first: on Windows the browser
// makes up for that with an extra shader step for every triangle, and the trees (trees/tree-look.ts) took 25 ms of a
// frame for it on a laptop (2026-12-30). All corners of ours carry the same flat values, so the first one may rule.

/** The part of WEBGL_provoking_vertex used here (not in the DOM types yet). */
interface ProvokingVertex {
  readonly FIRST_VERTEX_CONVENTION_WEBGL: number;
  provokingVertexWEBGL(mode: number): void;
}

/** Let the first corner rule where the browser can. Returns whether it does. */
export function firstCornerRules(gl: { getExtension(name: string): unknown }): boolean {
  const e = gl.getExtension('WEBGL_provoking_vertex') as ProvokingVertex | null;
  e?.provokingVertexWEBGL(e.FIRST_VERTEX_CONVENTION_WEBGL);
  return !!e;
}
