// Page of the limb check (tests/e2e/people.spec.ts, user 2026-12-28: a leg stretched like rubber on the stairs): runs the very
// shader code that poses every person (render/agents/person-pose.ts) and reads back where hips, knees, ankles, shoulders,
// elbows, hands and what is held come out, for every pose, moment and style.
import { GRIP } from '../../../../src/core/acting/held';
import { POSE_FUNCTIONS, POSE_VERTEX } from '../../../../src/render/agents/person-pose';

/** What is asked for: [part, x, y, z] of the body at rest (m). */
const MARKS: [number, number, number, number][] = [
  [1, 0, 0.84, -0.1], [1, 0, 0.46, -0.1], [1, 0, 0.0801, -0.1],
  [2, 0, 0.84, 0.1], [2, 0, 0.46, 0.1], [2, 0, 0.0801, 0.1],
  [3, 0, 1.4, -0.225], [3, 0, 1.1, -0.225], [3, 0, 0.83, -0.225],
  [4, 0, 1.4, 0.225], [4, 0, 1.1, 0.225], [4, 0, 0.83, 0.225],
  [6, ...GRIP], [1, 0, 0.8401, -0.1], [2, 0, 0.8401, 0.1],
  [4, 0, GRIP[1], 0.225], [7, ...GRIP], [3, 0, GRIP[1], -0.225], [9, GRIP[0], GRIP[1], -GRIP[2]],
]; // prettier-ignore

const VERT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec4 aMark;
in vec4 aPose;
uniform float uTime;
uniform sampler2D uRig;
out vec3 vAt;
const vec3 SKIN_OF[16] = vec3[16](${Array(16).fill('vec3(0.0)').join(',')});
const vec3 HAIR_OF[16] = SKIN_OF;
${POSE_FUNCTIONS}
void main() {
  float aPart = aMark.x; float aMask = 0.0; int opt = 0;
  vec4 aFixed = vec4(0.0); vec4 vFixed = vec4(0.0); vec3 color = vec3(1.0); vec3 vCol2; vec3 aCol2 = vec3(0.0);
  mat3 instanceColorM; vec3 instanceColor = vec3(0.0);
  vec3 transformed = vec3(aMark.y / 0.45, aMark.z / 1.72, aMark.w / 0.5);
  ${POSE_VERTEX}
  vAt = transformed * vec3(0.45, 1.72, 0.5);
  gl_Position = vec4(0.0);
}`;
const FRAG = '#version 300 es\nprecision highp float;\nout vec4 c;\nvoid main() { c = vec4(0.0); }';

export interface Limb {
  what: string;
  /** How far off its length, or from the hand (m), at the worst; and when. */
  off: number;
  pose: number;
  style: number;
  phase: number;
  time: number;
}

(window as unknown as { limbs: () => Limb[] }).limbs = () => {
  const gl = document.createElement('canvas').getContext('webgl2')!;
  const p = gl.createProgram();
  for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(kind)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(p, s);
  } // prettier-ignore
  gl.transformFeedbackVaryings(p, ['vAt'], gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  gl.useProgram(p);
  // every pose with its styles, in 24 phases
  const cases: [number, number, number, number][] = [];
  const poses = [0, 0.3, 0.6, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9.5, 10, 11, 12, 13, 14, 15, 16, 18];
  for (const pose of poses)
    for (const style of pose === 6 || pose > 13 ? [0, 0.25, 0.5, 0.75, 1] : [0, 1, 2, 3, 4])
      for (let k = 0; k < 24; k++) cases.push([pose, (k / 24) * Math.PI * 2, style, pose === 6 ? 8 : 3.1]);
  const M = MARKS.length;
  const mark = new Float32Array(cases.length * M * 4);
  const pose = new Float32Array(cases.length * M * 4);
  cases.forEach((c, i) =>
    MARKS.forEach((m, j) => {
      mark.set(m, (i * M + j) * 4);
      pose.set(c, (i * M + j) * 4);
    }),
  );
  for (const [name, data] of [['aMark', mark], ['aPose', pose]] as const) {
    const at = gl.getAttribLocation(p, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 0, 0);
  } // prettier-ignore
  const n = cases.length * M;
  const out = gl.createBuffer();
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, out);
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, n * 12, gl.DYNAMIC_READ);
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
  gl.enable(gl.RASTERIZER_DISCARD);
  const got = new Float32Array(n * 3);
  const worst = new Map<string, Limb>();
  for (let time = 0; time < 30; time += 0.77) {
    gl.uniform1f(gl.getUniformLocation(p, 'uTime'), time);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.endTransformFeedback();
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, got);
    cases.forEach(([ps, phase, style], i) => {
      const far = (a: number, b: number): number => {
        const [q, r] = [(i * M + a) * 3, (i * M + b) * 3];
        return Math.hypot(got[q]! - got[r]!, got[q + 1]! - got[r + 1]!, got[q + 2]! - got[r + 2]!);
      };
      for (const [what, off] of [
        ['thigh', Math.max(far(0, 1), far(3, 4)) - 0.38],
        ['shin', Math.max(far(1, 2), far(4, 5)) - 0.38],
        ['upper arm', Math.max(far(6, 7), far(9, 10)) - 0.28],
        ['forearm', Math.max(far(7, 8), far(10, 11)) - 0.28],
        // (each thing's own place for the fist, against the fist)
        ['held right', far(15, 12)],
        ['hangs right', far(15, 16)],
        ['hangs left', far(17, 18)],
        ['hip', Math.max(far(0, 13), far(3, 14))],
      ] as const) {
        const k = `${what} ${ps}`;
        if (!(off <= (worst.get(k)?.off ?? 0.001))) worst.set(k, { what, off, pose: ps, style, phase, time });
      }
    });
  }
  return [...worst.values()].sort((a, b) => b.off - a.off);
};
