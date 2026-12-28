// Four looks into every pixel keep thin far lines calm while the camera moves, with nothing kept from the picture before
// (user 2026-12-28). A graphics card of its own does it in about a millisecond; the graphics inside a laptop's processor
// would need a third more time for every picture, so there it stays off.

const POWER = { powerPreference: 'high-performance' } as const;

/** What the browser says it draws with ('' if it does not tell). */
export function gpuName(): string {
  const gl = document.createElement('canvas').getContext('webgl2', POWER) as WebGL2RenderingContext | null;
  if (!gl) return '';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/** A graphics card with memory of its own, or one of Apple's own chips; anything unknown counts as weak. */
export function strongGpu(name: string): boolean {
  if (/swiftshader|llvmpipe|basic render|software/i.test(name)) return false;
  return /GeForce (RTX|GTX (1[06]|9)\d\d)|NVIDIA (RTX|T\d{3,})|Quadro RTX|Radeon (RX|PRO W)|Intel.* Arc.* [AB]\d{3}|Apple M\d/i.test(
    name,
  );
}
