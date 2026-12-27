// The way of a race as the drawing reads it (crowd-layer.ts).

/** A path of the course, a point every few metres (sim/events/course.ts). */
export interface Path {
  n: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  half: Float32Array;
}
